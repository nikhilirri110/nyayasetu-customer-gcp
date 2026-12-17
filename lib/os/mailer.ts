// (server-only module) Sends email through PocketBase's mailer, so every
// message uses the deployment's SMTP settings (Amazon SES in production) and
// skips suppressed addresses (pb_hooks/ses_feedback.pb.js). The PocketBase
// route is POST /api/os/mail (pb_hooks/os_mail.pb.js), superuser only.
import { adminPb } from './server';

export interface OutgoingEmail {
  to: { address: string; name?: string };
  subject: string;
  html: string;
  text: string;
}

export type SendResult = { sent: true } | { sent: false; reason: 'not_configured' | 'suppressed' | 'failed' };

/** Never throws: callers still hold the link and can pass it on by hand. */
export async function sendEmail(msg: OutgoingEmail): Promise<SendResult> {
  try {
    const pb = await adminPb();
    await pb.send('/api/os/mail', { method: 'POST', body: msg });
    return { sent: true };
  } catch (e: any) {
    const status = e?.status;
    if (status === 503) return { sent: false, reason: 'not_configured' };
    if (status === 409) return { sent: false, reason: 'suppressed' };
    console.error('[mail] send failed:', status || '', e?.message || e);
    return { sent: false, reason: 'failed' };
  }
}
