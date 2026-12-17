/**
 * Verifies that an inbound request to /tasks/run actually came from Cloud Tasks
 * (or another caller bearing a valid Google-signed OIDC token for this service).
 *
 * Cloud Tasks is configured with an OIDC token whose audience is this service's
 * URL and whose `email` is our invoker service account. We verify both.
 */
import { OAuth2Client } from 'google-auth-library';
import { config } from './config.js';

const oauthClient = new OAuth2Client();

export class AuthError extends Error {
  status = 401;
}

/**
 * Returns the verified caller email, or throws AuthError.
 * In local dev (ALLOW_UNAUTHENTICATED=1) verification is skipped.
 */
export async function verifyTaskRequest(authHeader: string | undefined): Promise<string | null> {
  if (config.allowUnauthenticated) return 'local-dev';

  if (!authHeader?.startsWith('Bearer ')) {
    throw new AuthError('Missing Bearer token');
  }
  const token = authHeader.slice('Bearer '.length);

  let ticket;
  try {
    ticket = await oauthClient.verifyIdToken({
      idToken: token,
      audience: config.tasksOidcAudience,
    });
  } catch (err) {
    throw new AuthError(`Invalid OIDC token: ${(err as Error).message}`);
  }

  const payload = ticket.getPayload();
  const email = payload?.email;
  if (!email || payload?.email_verified !== true) {
    throw new AuthError('OIDC token missing verified email');
  }
  // If a specific invoker SA is configured, enforce it.
  if (config.tasksInvokerSa && email !== config.tasksInvokerSa) {
    throw new AuthError(`Caller ${email} is not the authorized invoker`);
  }
  return email;
}
