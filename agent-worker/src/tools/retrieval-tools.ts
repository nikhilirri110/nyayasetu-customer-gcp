/**
 * Deep vault retrieval, exposed to the agent.
 *
 * `search_case_files` (pocketbase-tools.ts) matches a substring against document
 * NAMES and summaries, then the agent reads whole files. That works for a
 * ten-document matter and collapses past about thirty: the agent either reads
 * everything and burns the context window, or guesses from filenames.
 *
 * These tools search the CONTENTS at passage level and return the passage plus
 * its address — "Master Services Agreement, §5.3(b), p.12" — so the answer is
 * verifiable rather than merely plausible. That is the difference between a
 * demo and something a partner will sign.
 *
 * Two tools, deliberately separate:
 *
 *   deep_search_case_files   passages inside THIS matter
 *   search_firm_precedent    approved precedent across the whole FIRM
 *
 * Keeping them apart matters ethically as much as technically: cross-matter
 * retrieval is a different permission and a different risk, and it must never
 * happen as a silent side effect of asking about the case in hand.
 */
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import type PocketBase from 'pocketbase';
import { textResult, type ToolsContext } from './tool-result.js';
import { assertCaseReadable } from '../retrieval/access.js';
import { searchCase, indexCoverage, type SearchHit } from '../retrieval/search.js';
import { searchPrecedent, searchClauses } from '../retrieval/firm-knowledge.js';
import { citeChunk } from '../retrieval/chunker.js';

export const RETRIEVAL_TOOL_NAMES = [
  'mcp__retrieval__deep_search_case_files',
  'mcp__retrieval__vault_index_status',
];

export const FIRM_KNOWLEDGE_TOOL_NAMES = [
  'mcp__retrieval__search_firm_precedent',
  'mcp__retrieval__search_clause_library',
];

function renderHits(hits: SearchHit[], query: string): string {
  if (!hits.length) return `No passages matched "${query}".`;
  const lines = hits.map((hit, i) => {
    const cite = citeChunk(hit.documentName, {
      heading: hit.heading,
      pageFrom: hit.pageFrom,
      pageTo: hit.pageTo,
    });
    const how = hit.matchedBy.join('+');
    // The document id is included so the agent can escalate to fetch_file_content
    // on the full document when a passage is not enough.
    return [
      `## ${i + 1}. ${cite}`,
      `_match: ${how} · documentId: ${hit.documentId}_`,
      '',
      hit.text,
    ].join('\n');
  });
  return lines.join('\n\n---\n\n');
}

export interface RetrievalToolsContext extends ToolsContext {
  /** Superuser client. document_chunks has no API rules; access is proved separately. */
  admin: PocketBase | null;
  /** The caller's firm, when they belong to one. Gates cross-matter tools. */
  orgId?: string;
  /** False when the firm-knowledge capability is off for this tenant. */
  firmKnowledgeEnabled?: boolean;
}

export function buildRetrievalMcpServer(ctx: RetrievalToolsContext) {
  const deepSearch = tool(
    'deep_search_case_files',
    'Search INSIDE the case documents for the passages that answer a question, and get each one back with its exact address (document, section, page). ' +
      'This is the primary way to find anything in a case with more than a handful of documents — prefer it over reading whole files. ' +
      'It combines semantic search (finds "what happens if they walk away early" in a clause headed "Termination for Convenience") with exact keyword search ' +
      '(finds a party name, a defined term, "Schedule 4B", or a dollar figure), so phrase the query as the legal question OR the exact term — both work. ' +
      'Cite what you use with the address shown above each passage. If a passage is not enough, call fetch_file_content on its documentId to read the whole document.',
    {
      query: z.string().min(2).describe('The legal question, fact pattern, or exact term to find.'),
      limit: z.number().int().min(1).max(20).default(8).describe('How many passages to return.'),
      documentIds: z
        .array(z.string())
        .optional()
        .describe('Optional: restrict the search to these document ids (from list_vault / search_case_files).'),
    },
    async (args) => {
      if (!ctx.caseId) return textResult('No case selected — deep search is unavailable.', true);
      if (!ctx.admin) return textResult('Deep search is not configured on this server.', true);

      const access = await assertCaseReadable(ctx.pb, ctx.admin, ctx.caseId);
      if (!access.ok) return textResult(access.reason, true);

      try {
        const { hits, mode, indexedChunks } = await searchCase(ctx.admin, ctx.caseId, args.query, {
          limit: args.limit,
          documentIds: args.documentIds,
        });

        if (mode === 'empty') {
          const coverage = await indexCoverage(ctx.admin, ctx.caseId);
          return textResult(
            `This case's documents are not indexed yet (${coverage.documents} document(s), ${coverage.pending} awaiting indexing), ` +
              'so passage-level search has nothing to search. Fall back to search_case_files + fetch_file_content for this turn, ' +
              'and tell the user their vault is still being indexed.',
          );
        }

        const header =
          mode === 'keyword'
            ? `_Keyword-only search (semantic index unavailable) over ${indexedChunks} indexed passages._\n\n`
            : `_Hybrid semantic + keyword search over ${indexedChunks} indexed passages._\n\n`;
        return textResult(header + renderHits(hits, args.query));
      } catch (err) {
        return textResult(`Deep search failed: ${(err as Error).message}`, true);
      }
    },
  );

  const indexStatus = tool(
    'vault_index_status',
    'Report how much of this case vault is indexed for deep search. Use it when deep_search_case_files returns nothing, ' +
      'so you can tell the user whether the answer is genuinely absent or the document simply has not been indexed yet.',
    {},
    async () => {
      if (!ctx.caseId) return textResult('No case selected.', true);
      if (!ctx.admin) return textResult('Deep search is not configured on this server.', true);
      const access = await assertCaseReadable(ctx.pb, ctx.admin, ctx.caseId);
      if (!access.ok) return textResult(access.reason, true);
      const c = await indexCoverage(ctx.admin, ctx.caseId);
      return textResult(
        `Vault index: ${c.indexed} of ${c.documents} document(s) indexed into ${c.chunks} passages. ` +
          (c.pending ? `${c.pending} document(s) have never been indexed.` : 'Everything is indexed.'),
      );
    },
  );

  const firmPrecedent = tool(
    'search_firm_precedent',
    "Search the FIRM'S OWN approved precedent documents — past work product from other matters that a knowledge lawyer has explicitly approved for reuse. " +
      'Use this before drafting anything the firm is likely to have drafted before (an NDA, a shareholders agreement, a demand letter, a standard motion): ' +
      'drafting from the house precedent is faster, and it is what the client is paying the firm rather than a chatbot for. ' +
      'Returns the precedent document plus why it was approved; call fetch_file_content on the documentId to read it. ' +
      'This searches ACROSS matters — never quote client-identifying facts from a precedent into the current matter, only the drafting.',
    {
      query: z.string().min(2).describe('What you are drafting, or the clause/issue you want prior art for.'),
      docType: z.string().optional().describe('Optional filter, e.g. "NDA", "engagement letter", "motion to dismiss".'),
      jurisdiction: z.string().optional().describe('Optional jurisdiction filter, e.g. "Delaware", "England & Wales".'),
      limit: z.number().int().min(1).max(10).default(5),
    },
    async (args) => {
      if (!ctx.admin) return textResult('Firm knowledge is not configured on this server.', true);
      if (!ctx.orgId) {
        return textResult('You are not a member of a firm workspace, so there is no firm precedent library to search.', true);
      }
      if (ctx.firmKnowledgeEnabled === false) {
        return textResult('The firm knowledge library is switched off for this workspace.', true);
      }
      try {
        const results = await searchPrecedent(ctx.admin, ctx.orgId, args.query, {
          docType: args.docType,
          jurisdiction: args.jurisdiction,
          limit: args.limit,
        });
        if (!results.length) return textResult(`No approved firm precedent matched "${args.query}".`);
        return textResult(
          results
            .map(
              (p, i) =>
                `## ${i + 1}. ${p.title}\n` +
                `_${[p.docType, p.jurisdiction, p.practiceGroup].filter(Boolean).join(' · ')} · documentId: ${p.documentId}_\n\n` +
                (p.summary || '(no summary recorded)') +
                (p.excerpt ? `\n\n> ${p.excerpt.replace(/\n/g, '\n> ')}` : ''),
            )
            .join('\n\n---\n\n'),
        );
      } catch (err) {
        return textResult(`Firm precedent search failed: ${(err as Error).message}`, true);
      }
    },
  );

  const clauseLibrary = tool(
    'search_clause_library',
    "Search the firm's clause bank for approved wording on a specific point (indemnity, limitation of liability, governing law, termination…). " +
      'Each clause records which side it favours and, where the firm has one, the FALLBACK LADDER — the sequence of positions to concede through in a negotiation. ' +
      'Use it when drafting or redlining a specific clause, and prefer the firm\'s wording over inventing your own. ' +
      'Tell the user which position you used (favorable / balanced / concessive) so they can choose differently.',
    {
      query: z.string().min(2).describe('The clause subject or the point you need wording for.'),
      position: z
        .enum(['favorable', 'balanced', 'concessive', 'fallback'])
        .optional()
        .describe('Which negotiating posture you want wording for.'),
      jurisdiction: z.string().optional(),
      limit: z.number().int().min(1).max(10).default(5),
    },
    async (args) => {
      if (!ctx.admin) return textResult('Firm knowledge is not configured on this server.', true);
      if (ctx.firmKnowledgeEnabled === false) {
        return textResult('The firm knowledge library is switched off for this workspace.', true);
      }
      try {
        const clauses = await searchClauses(ctx.admin, ctx.orgId ?? null, args.query, {
          position: args.position,
          jurisdiction: args.jurisdiction,
          limit: args.limit,
        });
        if (!clauses.length) return textResult(`No clause in the library matched "${args.query}".`);
        return textResult(
          clauses
            .map((c, i) => {
              const meta = [c.category, c.jurisdiction, c.position].filter(Boolean).join(' · ');
              const ladder = c.fallbackTitles?.length
                ? `\n\n**Fallback ladder:** ${c.fallbackTitles.join(' → ')}`
                : '';
              const guidance = c.guidance ? `\n\n**When to use:** ${c.guidance}` : '';
              return `## ${i + 1}. ${c.title}\n_${meta}${c.orgOwned ? ' · firm-approved' : ' · platform default'}_\n\n${c.body}${guidance}${ladder}`;
            })
            .join('\n\n---\n\n'),
        );
      } catch (err) {
        return textResult(`Clause search failed: ${(err as Error).message}`, true);
      }
    },
  );

  return createSdkMcpServer({
    name: 'retrieval',
    version: '1.0.0',
    tools: [deepSearch, indexStatus, firmPrecedent, clauseLibrary],
  });
}
