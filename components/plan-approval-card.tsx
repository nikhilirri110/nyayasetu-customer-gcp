'use client';

/**
 * Plan approval card — the Legora-style "here's my plan, approve to proceed" UI.
 *
 * The agent proposes a plan for a complex task by calling the worker's
 * `present_plan` tool. That tool's structured output streams to the chat as a
 * normal tool part (exactly like save_to_vault's document card), and the chat
 * renders THIS card from it. Clicking "Approve Plan" dispatches a follow-up run
 * that executes the plan, ticking off each todo live via TodoWrite — rendered by
 * <PlanProgress>.
 */
import { useState } from 'react';
import { CheckCircle2, Circle, Loader2, ListChecks, ChevronDown, Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

export interface PlanTodo {
  title: string;
  detail?: string;
}

export interface PlanData {
  title: string;
  summary: string;
  todos: PlanTodo[];
}

/** A todo's runtime status during execution (from the SDK's TodoWrite tool). */
export type TodoStatus = 'pending' | 'in_progress' | 'completed';

const PREVIEW_COUNT = 4;

interface PlanApprovalCardProps {
  plan: PlanData;
  /** True when this is the latest turn and approval hasn't been requested yet. */
  actionable: boolean;
  /** True once the user has approved this plan (locally or on reload). */
  approved: boolean;
  onApprove: () => void;
  className?: string;
}

export function PlanApprovalCard({ plan, actionable, approved, onApprove, className }: PlanApprovalCardProps) {
  const [expanded, setExpanded] = useState(false);
  const todos = Array.isArray(plan.todos) ? plan.todos : [];
  const shown = expanded ? todos : todos.slice(0, PREVIEW_COUNT);
  const hiddenCount = todos.length - shown.length;

  return (
    <div className={cn('my-3 w-full max-w-xl rounded-xl border bg-card p-4 shadow-sm', className)}>
      <div className="mb-1 flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground/70">
          <ListChecks className="size-3.5" />
          Plan
        </div>
        <span className="text-xs text-muted-foreground/60">
          {todos.length} {todos.length === 1 ? 'step' : 'steps'}
        </span>
      </div>

      <h3 className="text-[15px] font-semibold leading-snug">{plan.title}</h3>
      {plan.summary && (
        <p className={cn('mt-1 text-sm text-muted-foreground', !expanded && 'line-clamp-3')}>{plan.summary}</p>
      )}

      <ul className="mt-3 space-y-1.5">
        {shown.map((t, i) => (
          <li key={i} className="flex items-start gap-2 text-sm">
            <Circle className="mt-[5px] size-2.5 shrink-0 text-muted-foreground/40" />
            <span className="leading-snug">
              <span className="text-foreground/90">{t.title}</span>
              {t.detail && <span className="text-muted-foreground"> — {t.detail}</span>}
            </span>
          </li>
        ))}
      </ul>
      {hiddenCount > 0 && (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="mt-1.5 text-xs text-muted-foreground/70 hover:text-foreground"
        >
          +{hiddenCount} more {hiddenCount === 1 ? 'step' : 'steps'}
        </button>
      )}

      <div className="mt-4 flex items-center gap-2">
        {todos.length > PREVIEW_COUNT && (
          <Button
            variant="outline"
            size="sm"
            className="h-8 gap-1.5"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? 'Hide steps' : 'View plan'}
            <ChevronDown className={cn('size-3.5 transition-transform', expanded && 'rotate-180')} />
          </Button>
        )}
        {approved ? (
          <span className="inline-flex items-center gap-1.5 text-sm font-medium text-green-600 dark:text-green-500">
            <Check className="size-4" />
            Approved
          </span>
        ) : (
          <Button
            size="sm"
            className="h-8 flex-1 sm:flex-none"
            onClick={onApprove}
            disabled={!actionable}
          >
            Approve Plan
          </Button>
        )}
      </div>
    </div>
  );
}

/** A loading placeholder shown while the agent is still writing the plan. */
export function PlanWritingCard({ className }: { className?: string }) {
  return (
    <div className={cn('my-3 w-full max-w-xl rounded-xl border bg-card p-4 shadow-sm', className)}>
      <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground/70">
        <ListChecks className="size-3.5" />
        Plan
      </div>
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        Writing plan…
      </div>
    </div>
  );
}

interface PlanProgressProps {
  /** Title for the progress card (the approved plan's title, when known). */
  title?: string;
  todos: Array<{ title: string; status: TodoStatus }>;
  className?: string;
}

/** Live execution checklist, driven by the SDK's TodoWrite state. */
export function PlanProgress({ title, todos, className }: PlanProgressProps) {
  const done = todos.filter((t) => t.status === 'completed').length;
  const allDone = todos.length > 0 && done === todos.length;
  return (
    <div className={cn('my-3 w-full max-w-xl rounded-xl border bg-card p-4 shadow-sm', className)}>
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground/70">
          <ListChecks className="size-3.5" />
          {title || 'Plan progress'}
        </div>
        <span className="text-xs text-muted-foreground/60">
          {done}/{todos.length}
        </span>
      </div>
      <ul className="space-y-1.5">
        {todos.map((t, i) => (
          <li key={i} className="flex items-start gap-2 text-sm">
            {t.status === 'completed' ? (
              <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-green-500" />
            ) : t.status === 'in_progress' ? (
              <Loader2 className="mt-0.5 size-3.5 shrink-0 animate-spin text-primary" />
            ) : (
              <Circle className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/40" />
            )}
            <span
              className={cn(
                'leading-snug',
                t.status === 'completed' && 'text-muted-foreground line-through decoration-muted-foreground/30',
                t.status === 'in_progress' && 'font-medium text-foreground',
                t.status === 'pending' && 'text-muted-foreground/70',
              )}
            >
              {t.title}
            </span>
          </li>
        ))}
      </ul>
      {allDone && (
        <div className="mt-2 flex items-center gap-1.5 text-xs font-medium text-green-600 dark:text-green-500">
          <Check className="size-3.5" />
          All steps complete
        </div>
      )}
    </div>
  );
}
