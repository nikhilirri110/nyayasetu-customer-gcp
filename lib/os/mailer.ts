// (server-only module) Sends email through PocketBase's mailer, so every
// message uses the deployment's SMTP settings (Amazon SES in production) and
// skips suppressed addresses (pb_hooks/ses_feedback.pb.js). The PocketBase
// routes are POST /api/os/mail and /api/os/mail/setup-guide (superuser only).
import { adminPb } from './server';

export interface OutgoingEmail {
  to: { address: string; name?: string };
  subject: string;
  html: string;
  text: string;
  /** Optional generated Word setup document; no paths or remote URLs. */
  attachment?: { filename: string; bytes: number[] };
}

export type SendResult = { sent: true } | { sent: false; reason: 'not_configured' | 'suppressed' | 'failed' };

/** Never throws: callers still hold the link and can pass it on by hand. */
export async function sendEmail(msg: OutgoingEmail): Promise<SendResult> {
  try {
    const pb = await adminPb();
    // A separate endpoint makes a mixed-version rollout fail closed rather
    // than allowing an old mail hook to silently discard the attachment.
    await pb.send(msg.attachment ? '/api/os/mail/setup-guide' : '/api/os/mail', { method: 'POST', body: msg });
    return { sent: true };
  } catch (e: any) {
    const status = e?.status;
    if (status === 503) return { sent: false, reason: 'not_configured' };
    if (status === 409) return { sent: false, reason: 'suppressed' };
    console.error('[mail] send failed:', status || '', e?.message || e);
    return { sent: false, reason: 'failed' };
  }
}
