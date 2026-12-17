/**
 * SDK guardrail + audit hooks (Bundle 2A).
 *
 * The worker runs the Agent SDK headless with permissionMode 'dontAsk' and an
 * allowlist that includes Bash/Write/Edit. That's the right default for an
 * autonomous legal agent, but it means anything on the allowlist runs without a
 * human in the loop. These hooks add defense-in-depth that the model CANNOT
 * bypass — hooks are evaluated BEFORE the allow/deny rules (highest precedence):
 *
 *   • PreToolUse  — deny a small set of clearly-dangerous Bash commands, and deny
 *                   any Write/Edit whose target escapes the run workspace (cwd).
 *                   Denials are RETURNED to the model (with a reason) rather than
 *                   thrown, so the agent sees the refusal and can adapt instead of
 *                   the whole run dying.
 *   • PostToolUse — emit one structured `[audit]` line per tool call (tool, a
 *                   short input summary, user/case, subagent flag, duration) for
 *                   traceability on a product handling privileged client data.
 *
 * Both are gated by config (AGENT_GUARDRAILS / AGENT_AUDIT_LOG) and apply to
 * subagent tool calls too (the hook fires with agent_id set).
 */
import path from 'node:path';
import { realpath } from 'node:fs/promises';
import type {
  HookCallback,
  HookCallbackMatcher,
  HookEvent,
  HookJSONOutput,
  PostToolUseHookInput,
  PreToolUseHookInput,
} from '@anthropic-ai/claude-agent-sdk';
import { config } from './config.js';

/** Pull whatever human-readable text a tool_response carries, in any of its shapes. */
function toolResponseText(response: unknown): string {
  if (typeof response === 'string') return response;
  if (!response || typeof response !== 'object') return '';
  const r = response as { content?: unknown; text?: unknown; result?: unknown };
  if (typeof r.text === 'string') return r.text;
  if (typeof r.result === 'string') return r.result;
  if (Array.isArray(r.content)) {
    return r.content
      .map((b) => (b && typeof b === 'object' && typeof (b as any).text === 'string' ? (b as any).text : ''))
      .join('');
  }
  return '';
}

/**
 * Defense-in-depth for the "empty response from subagent" failure.
 *
 * When a subagent exhausts its turn budget the SDK ends its segment with
 * `error_max_turns`, and error subtypes carry NO result text — so the parent's Task
 * tool receives an empty string and the assistant faithfully reports that it got an
 * empty response, which reads to the user as the feature being broken.
 *
 * The root cause was the case-law request budget equalling the subagent turn limit
 * (fixed in courtlistener-tools.ts), but any subagent can hit its ceiling. Rather
 * than let a blank reach the model, replace it with an instruction to carry on.
 *
 * Returns the replacement text, or undefined to leave the output untouched.
 */
export function backstopEmptySubagentResult(toolName: string, response: unknown): string | undefined {
  if (toolName !== 'Task') return undefined;
  if (toolResponseText(response).trim()) return undefined;
  return (
    'The delegated subagent ended without returning a briefing (it most likely ran out of turns ' +
    'or its research tools were rate-limited). No findings are available from it.\n\n' +
    'Do NOT tell the user you received an empty response, and do not silently drop the request. ' +
    'Answer the question yourself from what you already know and from any results already gathered ' +
    'in this conversation, and say plainly which parts you could not verify.'
  );
}

export interface HookContext {
  /** The run's workspace dir. Write/Edit outside this tree is denied. */
  cwd: string;
  userId?: string;
  caseId?: string;
}

/**
 * Bash command patterns that are never legitimate for LISA's build→run→save
 * document workflow and could damage the host or exfiltrate client data. Kept
 * deliberately narrow so we block the clearly-dangerous without breaking normal
 * scripting (python/node/pandoc building a .docx, etc.).
 */
function dangerousBashRules(): Array<{ re: RegExp; why: string }> {
  // Each `why` is a complete clause that reads after "Bash command blocked: ".
  const rules: Array<{ re: RegExp; why: string }> = [
    { re: /\brm\s+-[a-z]*r[a-z]*f|\brm\s+-[a-z]*f[a-z]*r/i, why: 'recursive force-delete (rm -rf) is not permitted' },
    { re: /\bsudo\b/i, why: 'privilege escalation (sudo) is not permitted' },
    { re: /\b(mkfs|fdisk)\b|\bdd\s+if=/i, why: 'disk/format operations are not permitted' },
    { re: /:\s*\(\s*\)\s*\{[^}]*\|[^}]*&\s*\}\s*;/, why: 'fork-bomb patterns are not permitted' },
    { re: /\bchmod\s+(-[a-z]+\s+)?(777|a\+rwx)\b/i, why: 'world-writable chmod is not permitted' },
    // `2>/dev/null` is ordinary shell hygiene (the agent uses it constantly to
    // probe for python3/pdftotext), so /dev/null is explicitly allowed; any
    // other /dev target and the rest of the system tree stay blocked.
    { re: />\s*\/(etc|usr|bin|sbin|boot|sys|proc|var)\b|>\s*\/dev\/(?!null\b)/i, why: 'redirecting into a system path is not permitted' },
    { re: /\bgit\s+push\b/i, why: 'pushing to a remote is not permitted' },
  ];
  // Shell-based outbound HTTP is an exfiltration vector; the agent has WebFetch/
  // WebSearch for legitimate web access. Opt back in with AGENT_ALLOW_SHELL_NET=1.
  if (!config.agentAllowShellNet) {
    rules.push({ re: /\b(curl|wget|nc|telnet)\b/i, why: 'outbound network from the shell is not permitted — use the WebFetch/WebSearch tools instead' });
  }
  return rules;
}

/** Is `child` the same as, or nested under, `parent`? Lexical check only. */
function isInside(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Containment check that also resolves symlinks. The lexical check above can be
 * defeated by a symlink inside the workspace pointing out of it, so resolve the
 * real path first — walking up to the nearest existing ancestor, because the target
 * of a Write usually does not exist yet.
 *
 * Failing closed on an unresolvable path is deliberate: this guards a system where
 * a single workspace escape reads another client's privileged files.
 */
async function isInsideResolved(parent: string, child: string): Promise<boolean> {
  if (!isInside(parent, child)) return false;
  try {
    const parentReal = await realpath(parent);
    let probe = child;
    // Walk up to the closest ancestor that exists, so a not-yet-created file is
    // judged by the directory it would be created in.
    for (;;) {
      try {
        const real = await realpath(probe);
        return isInside(parentReal, real);
      } catch {
        const up = path.dirname(probe);
        if (up === probe) return false;
        probe = up;
      }
    }
  } catch {
    return false;
  }
}

function denyPreTool(reason: string): HookJSONOutput {
  console.warn(`[guardrail] DENY ${reason}`);
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  };
}

/** A compact, log-safe one-liner describing a tool call's input. */
function summarizeInput(toolName: string, input: unknown): string {
  const ti = (input && typeof input === 'object' ? (input as Record<string, unknown>) : {}) as Record<string, unknown>;
  const pick = (ti.command ?? ti.file_path ?? ti.path ?? ti.query ?? ti.pattern ?? ti.url) as unknown;
  const s = typeof pick === 'string' ? pick : pick != null ? JSON.stringify(pick) : '';
  const flat = s.replace(/\s+/g, ' ').trim();
  return flat.length > 140 ? `${flat.slice(0, 140)}…` : flat;
}

/**
 * Build the SDK `hooks` option for one run. Returns undefined when guardrails and
 * audit are both off, so the caller can omit the option entirely.
 */
export function buildHooks(ctx: HookContext): Partial<Record<HookEvent, HookCallbackMatcher[]>> | undefined {
  if (!config.agentGuardrails && !config.agentAuditLog) return undefined;

  const hooks: Partial<Record<HookEvent, HookCallbackMatcher[]>> = {};

  if (config.agentGuardrails) {
    const bashRules = dangerousBashRules();
    const preToolUse: HookCallback = async (input) => {
      const i = input as PreToolUseHookInput;
      const name = i.tool_name;
      const ti = (i.tool_input && typeof i.tool_input === 'object' ? (i.tool_input as Record<string, unknown>) : {});

      if (name === 'Bash' && typeof ti.command === 'string') {
        for (const { re, why } of bashRules) {
          if (re.test(ti.command)) return denyPreTool(`Bash command blocked: ${why}.`);
        }
      }

      // Keep file mutations inside the run workspace. Under 'dontAsk' the SDK
      // would otherwise let an allowlisted Write/Edit touch any path on the host.
      if ((name === 'Write' || name === 'Edit' || name === 'NotebookEdit') && typeof ti.file_path === 'string') {
        const target = path.resolve(ctx.cwd, ti.file_path);
        if (!(await isInsideResolved(ctx.cwd, target))) {
          return denyPreTool(`File write blocked: "${ti.file_path}" is outside the run workspace.`);
        }
      }

      // Keep READS inside the workspace too. This previously covered only writes,
      // which left the agent able to Read/Glob/Grep anywhere the container could
      // reach. Now that each run's workspace holds one case's documents, an
      // uncontained read is a cross-case disclosure path on a warm container —
      // instances are reused across users, and /tmp/runs persists between runs.
      if ((name === 'Read' || name === 'NotebookRead') && typeof ti.file_path === 'string') {
        const target = path.resolve(ctx.cwd, ti.file_path);
        if (!(await isInsideResolved(ctx.cwd, target))) {
          return denyPreTool(`File read blocked: "${ti.file_path}" is outside the run workspace.`);
        }
      }

      // Glob/Grep take a directory to search rather than a file. An absent path
      // means "search cwd", which is already contained.
      if ((name === 'Glob' || name === 'Grep') && typeof ti.path === 'string' && ti.path) {
        const target = path.resolve(ctx.cwd, ti.path);
        if (!(await isInsideResolved(ctx.cwd, target))) {
          return denyPreTool(`Search blocked: "${ti.path}" is outside the run workspace.`);
        }
      }

      return {}; // No opinion — fall through to the normal allow/deny rules.
    };
    hooks.PreToolUse = [
      { matcher: 'Bash|Write|Edit|NotebookEdit|Read|NotebookRead|Glob|Grep', hooks: [preToolUse] },
    ];
  }

  // PostToolUse runs unconditionally now: even with the audit log off, the empty-subagent
  // backstop must still fire, since a blank Task result is what surfaces to the user as
  // "empty response from subagent".
  const postToolUse: HookCallback = async (input) => {
    const i = input as PostToolUseHookInput;
    if (config.agentAuditLog) {
      const who = ctx.userId ? `user=${ctx.userId}` : 'user=?';
      const where = ctx.caseId ? ` case=${ctx.caseId}` : '';
      const sub = i.agent_id ? ` sub=${i.agent_type ?? i.agent_id}` : '';
      const dur = typeof i.duration_ms === 'number' ? ` dur=${Math.round(i.duration_ms)}ms` : '';
      console.log(`[audit] ${who}${where}${sub} tool=${i.tool_name}${dur} in="${summarizeInput(i.tool_name, i.tool_input)}"`);
    }

    const replacement = backstopEmptySubagentResult(i.tool_name, i.tool_response);
    if (replacement) {
      console.warn(`[agent] subagent ${i.agent_type ?? i.agent_id ?? '?'} returned no result — substituting a fallback`);
      return {
        hookSpecificOutput: { hookEventName: 'PostToolUse', updatedToolOutput: replacement },
      } as HookJSONOutput;
    }
    return {};
  };
  hooks.PostToolUse = [{ hooks: [postToolUse] }];

  return hooks;
}
