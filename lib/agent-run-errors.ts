const SUPPORT_EMAIL = 'support@councilgpt.com';

export function buildRunSupportMailto(args: {
  runId: string;
  chatId?: string;
  occurredAt?: string;
}): string {
  const subject = `LISA run issue ${args.runId}`;
  const body = [
    'Hi Nyaya Setu Support,',
    '',
    'I need help with a LISA request that failed.',
    '',
    `Run ID: ${args.runId}`,
    args.chatId ? `Chat ID: ${args.chatId}` : '',
    args.occurredAt ? `Time: ${args.occurredAt}` : '',
    '',
    'Please help me troubleshoot this issue.',
  ]
    .filter(Boolean)
    .join('\n');

  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function safeRunErrorMessage(args: {
  runId: string;
  chatId?: string;
  occurredAt?: string;
}): string {
  const supportHref = buildRunSupportMailto(args);
  return `Sorry, there was an issue processing this request. Please try again. If the problem continues, [contact support](${supportHref}) and include reference ID ${args.runId}.`;
}
