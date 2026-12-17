// A compact, readable summary of one approval, shared by the Approvals list
// and the Today dashboard. The whole row is a single link to `href`, labelled
// "Review": opening it never approves, sends or signs anything.
import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, CircleAlert, Lock, Mail, ShieldCheck, TriangleAlert } from 'lucide-react';
import type { ApprovalRecord } from '@/lib/os/types';
import {
  STATUS_META, actionLabel, approvalKind, approvalReadiness, canRoleApprove, plural, recipientState, requiredRoleLabel,
} from '@/lib/os/approval-display';
import { dedash, relTime } from '@/lib/os/format';
import { terms, lawyerWord } from '@/lib/os/country';
import { Dot, RiskBadge } from '@/components/os/ui';
import { cn } from '@/lib/utils';
import { MatterItemMenu } from '@/components/os/context-menus';

export interface ApprovalSummaryProps {
  approval: ApprovalRecord;
  /** Matter display name; falls back to "Matter". */
  matterName?: string;
  /** Signed-in user's role, used only to say "(not you)" when they cannot approve. */
  userRole?: string | null;
  /** Where "Review" goes, e.g. `/approvals?id=...`. */
  href: string;
  /** Dashboard card (Today): status and time, title, matter and risk, and only
   *  the facts that stand in the way of approving. The full facts stay in the
   *  default layout on the Approvals screen. */
  compact?: boolean;
  /** Marks the row as the one currently open (Approvals list). */
  active?: boolean;
  className?: string;
}

export function ApprovalSummary({ approval: a, matterName, userRole, href, compact, active, className }: ApprovalSummaryProps) {
  const pending = a.status === 'pending';
  const isEmail = approvalKind(a.action) === 'external_send';
  const ready = approvalReadiness(a);
  const status = STATUS_META[a.status];
  const recipients = isEmail ? recipientState(a.payload?.to) : null;
  const mayApprove = canRoleApprove(a.required_role, userRole);
  const unresolved = a.unresolved_count || 0;
  const when = pending ? relTime(a.created) : `${status.label} ${relTime(a.decided_at || a.updated)}`;

  // Status line: incomplete work is named as such, never "ready to send".
  const stateLabel = pending ? ready.label : status.label;
  const stateTone = pending ? ready.tone : status.tone;
  const stateText = stateTone === 'blocked' ? 'text-blocked' : stateTone === 'judgment' ? 'text-judgment' : stateTone === 'ok' ? 'text-ok' : 'text-muted-foreground';

  const linkClass = cn(
    'group relative block text-left outline-none transition-colors duration-(--dur-1)',
    'focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
    active ? 'bg-accent-soft' : 'hover:bg-foreground/[0.03]',
  );

  if (compact) {
    // Only what stands in the way. A missing recipient is already the status
    // ("Needs a recipient"), so it is not repeated; the action is in the title.
    const problems: React.ReactNode[] = [];
    if (pending && unresolved > 0) problems.push(<Fact key="issues" icon={<CircleAlert />} className="font-medium text-judgment">{plural(unresolved, 'unresolved issue')}</Fact>);
    if (pending && !(a.basis_count > 0)) problems.push(<Fact key="basis" icon={<CircleAlert />} className="text-judgment">No verified sources</Fact>);
    if (pending && !mayApprove) problems.push(<Fact key="role" icon={<Lock />} className="text-judgment">Reviewer: {requiredRoleLabel(a.required_role, lawyerWord())} (not you)</Fact>);
    const review = (
      <span className="ml-auto inline-flex shrink-0 items-center gap-1 font-medium text-primary group-hover:underline">
        Review <ArrowRight className="size-3.5 transition-transform duration-(--dur-1) group-hover:translate-x-0.5" aria-hidden />
      </span>
    );
    return (
      <MatterItemMenu href={href} label={dedash(a.title)} matterId={a.matter} matterName={matterName}>
      <Link href={href} scroll={false} aria-current={active ? 'true' : undefined} className={cn(linkClass, 'px-5 py-4', className)}>
        {active && <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-primary" />}
        <span className="flex items-center gap-2 text-[12.5px]">
          <Dot tone={stateTone} pulse={false} />
          <span className={cn('min-w-0 truncate font-medium', stateText)}>{stateLabel}</span>
          <span className="ml-auto shrink-0 text-muted-foreground nums">{when}</span>
        </span>
        <span className="mt-1.5 line-clamp-2 text-[14px] font-medium leading-snug text-pretty text-foreground">{dedash(a.title)}</span>
        <span className="mt-2 flex min-w-0 items-center gap-2 text-[12.5px] text-muted-foreground">
          <span className="min-w-0 truncate">{matterName || terms().Matter}</span>
          <RiskBadge riskClass={a.risk_class} />
          {!problems.length && review}
        </span>
        {problems.length > 0 && (
          <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
            {problems}
            {review}
          </span>
        )}
      </Link>
      </MatterItemMenu>
    );
  }

  const facts = (
    <>
      {isEmail && recipients && (
        recipients.status === 'ok' ? (
          <Fact icon={<Mail />}>
            <span className="min-w-0 truncate">{recipients.valid[0]}{recipients.valid.length > 1 ? ` +${recipients.valid.length - 1}` : ''}</span>
          </Fact>
        ) : (
          <Fact icon={<TriangleAlert />} className="font-medium text-blocked">
            {!pending ? 'No valid recipient' : recipients.status === 'missing' ? 'Recipient required' : 'Fix recipients'}
          </Fact>
        )
      )}
      <Fact icon={<ShieldCheck />} className={a.basis_count > 0 ? undefined : 'text-judgment'}>
        {plural(a.basis_count || 0, 'verified source')}
      </Fact>
      <Fact icon={unresolved > 0 ? <CircleAlert /> : undefined} className={unresolved > 0 ? 'font-medium text-judgment' : undefined}>
        {unresolved > 0 ? plural(unresolved, 'unresolved issue') : 'No unresolved issues'}
      </Fact>
      {pending && (
        <Fact icon={!mayApprove ? <Lock /> : undefined} className={!mayApprove ? 'text-judgment' : undefined}>
          Reviewer: {requiredRoleLabel(a.required_role, lawyerWord())}{!mayApprove ? ' (not you)' : ''}
        </Fact>
      )}
    </>
  );

  return (
    <MatterItemMenu href={href} label={dedash(a.title)} matterId={a.matter} matterName={matterName}>
    <Link
      href={href}
      scroll={false}
      aria-current={active ? 'true' : undefined}
      className={cn(linkClass, 'px-4 py-3.5', className)}
    >
      {active && <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-primary" />}
      <span className="flex items-center gap-2 text-[13px]">
        <Dot tone={stateTone} pulse={false} />
        <span className={cn('shrink-0 whitespace-nowrap font-medium', stateText)}>
          {stateLabel}
        </span>
        <span aria-hidden className="text-muted-foreground/60">·</span>
        <span className="min-w-0 truncate text-muted-foreground">{actionLabel(a.action)}</span>
        <span className="ml-auto shrink-0 text-muted-foreground nums">{when}</span>
      </span>

      <span className={cn('mt-1 block font-medium leading-snug text-foreground', 'line-clamp-2 text-[15px]')}>
        {dedash(a.title)}
      </span>

      <span className="mt-1 flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground">
        <span className="min-w-0 truncate">{matterName || terms().Matter}</span>
        <RiskBadge riskClass={a.risk_class} />
      </span>

      <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
        {facts}
        <span className="ml-auto inline-flex items-center gap-1 font-medium text-primary group-hover:underline">
          Review <ArrowRight className="size-3.5" aria-hidden />
        </span>
      </span>
    </Link>
    </MatterItemMenu>
  );
}

function Fact({ icon, children, className }: { icon?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex min-w-0 max-w-full items-center gap-1 [&_svg]:size-3.5 [&_svg]:shrink-0', className)}>
      {icon && <span aria-hidden className="inline-flex">{icon}</span>}
      {children}
    </span>
  );
}
