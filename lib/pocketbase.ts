import PocketBase from 'pocketbase';
import { syncAuthCookie } from '@/lib/auth-cookie';
import { isAuthRejection } from '@/lib/auth-errors';

const pocketbaseUrl = (process.env.NEXT_PUBLIC_POCKETBASE_URL || 'https://us.councilgpt.com');

export const pb = new PocketBase(pocketbaseUrl);

// Enable auto cancellation for pending requests
pb.autoCancellation(false);

// Mirror the auth store into the `pb_auth` cookie that server components read.
// The SDK persists auth to localStorage, which the server cannot see, so
// without this every server-side read is anonymous — and PocketBase reports a
// rule miss as 404, which surfaced as "chat not found" for intact chats.
// onChange covers login, OAuth, token refresh and logout in one place.
if (typeof window !== 'undefined') {
  const sync = () =>
    syncAuthCookie(pb.authStore, {
      write: (cookie) => {
        document.cookie = cookie;
      },
      secure: window.location.protocol === 'https:',
    });

  sync(); // sessions that were already signed in before this shipped
  pb.authStore.onChange(sync);
}

type OAuthLoginResult = {
  success: boolean;
  user?: any;
  meta?: any;
  cancelled?: boolean;
  blocked?: boolean;
  error?: any;
};

async function loginWithOAuthProvider(
  provider: 'google' | 'microsoft',
  displayName: 'Google' | 'Microsoft',
): Promise<OAuthLoginResult> {
  if (typeof window === 'undefined') {
    return { success: false, error: new Error(`${displayName} sign-in must run in the browser`) };
  }

  // Open the popup SYNCHRONOUSLY, while the click's user activation is still
  // fresh. authWithOAuth2 only invokes urlCallback after two network round
  // trips (list-auth-methods + realtime subscribe); opening the window from
  // that callback can fall outside the browser's activation window on a cold
  // connection and get blocked. So we open about:blank now and only point it
  // at the provider once the SDK hands us the URL.
  const popupName = `pb_oauth_${provider}`;
  let popup = window.open(
    'about:blank',
    popupName,
    'width=500,height=650,menubar=no,toolbar=no,location=no,status=no'
  );
  if (!popup) {
    return { success: false, blocked: true, error: new Error('popup_blocked') };
  }
  try {
    popup.document.write(
      `<title>Signing in…</title><body style="font:14px system-ui;display:grid;place-items:center;height:100vh;margin:0">Connecting to ${displayName}…</body>`
    );
  } catch { /* ignore — the popup may already have navigated */ }

  const closePopup = () => { try { popup?.close(); } catch { /* ignore */ } };
  // A token we can compare against later to tell "this call authenticated us"
  // apart from "a session was already present before this call".
  const tokenBefore = pb.authStore.token;

  let settled = false;
  let closedSince: number | null = null;

  try {
    const authPromise = pb.collection('users').authWithOAuth2({
      provider,
      urlCallback: (url: string) => {
        // Force the account chooser every time. Without this, Google/Microsoft
        // can silently reuse an already-consented browser session and skip the
        // picker entirely — so picking the wrong account once would "stick" on
        // every retry, with no way to switch accounts from this button.
        let finalUrl = url;
        try {
          const withPrompt = new URL(url);
          withPrompt.searchParams.set('prompt', 'select_account');
          finalUrl = withPrompt.toString();
        } catch { /* malformed url — fall back to the original */ }
        if (popup && !popup.closed) popup.location.href = finalUrl;
        else popup = window.open(finalUrl, popupName);
      },
    });

    // Reject if the user closes the popup — but not immediately. PocketBase's
    // /api/oauth2-redirect page closes the popup as soon as it has handed the
    // code back over realtime, which is typically a few hundred ms BEFORE the
    // code-for-token exchange finishes. Rejecting on the first closed-poll
    // therefore reports a perfectly good login as "cancelled" whenever the
    // exchange runs long. Only a popup that stays closed for the whole grace
    // period counts as a cancel.
    const CLOSE_GRACE_MS = 4000;
    const watchPromise = new Promise<never>((_, reject) => {
      const timer = setInterval(() => {
        if (settled) {
          clearInterval(timer);
          return;
        }
        if (!popup || popup.closed) {
          if (closedSince === null) closedSince = Date.now();
          else if (Date.now() - closedSince >= CLOSE_GRACE_MS) {
            clearInterval(timer);
            reject(new Error('popup_closed'));
          }
        } else {
          closedSince = null;
        }
      }, 300);
    });

    const authData = (await Promise.race([authPromise, watchPromise])) as Awaited<typeof authPromise>;
    settled = true;
    closePopup();
    return { success: true, user: authData.record, meta: authData.meta };
  } catch (error: any) {
    settled = true;
    closePopup();

    // Last line of defence: the auth may have completed server-side even
    // though we bailed out (popup closed / realtime connection interrupted
    // while the exchange was still in flight). If this call left us with a
    // brand-new valid session, the login DID succeed — never surface an error
    // for it, or the user is told to retry something that already worked.
    if (pb.authStore.isValid && pb.authStore.record && pb.authStore.token !== tokenBefore) {
      return { success: true, user: pb.authStore.record };
    }

    const cancelled = error?.message === 'popup_closed';
    const blocked = error?.message === 'popup_blocked';
    // The access-gate hook rejecting an unapproved/new account is an
    // intentional, handled outcome (the caller shows a "request access"
    // prompt for it) — not a bug, so it shouldn't be logged like one.
    const msg = String(error?.response?.message || error?.data?.message || error?.message || '');
    const notAuthorized = msg.includes('oauth2_not_authorized') || msg.includes('not approved');
    if (!cancelled && !blocked && !notAuthorized) console.error(`${displayName} login error:`, error);
    return { success: false, cancelled, blocked, error };
  }
}

// Helper to handle auth errors from PocketBase requests.
// Only a 401 ("not authenticated") ends the session. A 403 means the token is
// good but this particular record isn't ours, and an aborted/offline request
// means nothing at all — signing the user out for either logged people out of
// the whole app because one collection rule said no.
export function handleAuthError(error: any): boolean {
  if (isAuthRejection(error) && pb.authStore.isValid) {
    console.log('Auth token expired or invalid, clearing auth store');
    pb.authStore.clear();
    
    // Dispatch custom event for components to listen to
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('auth:expired'));
    }
    return true; // Indicates auth was cleared
  }
  return false; // Not an auth error
}

/** Shared in-flight auth-refresh, so concurrent validateAuth() callers on the
 *  same mount issue one request instead of racing several. */
let inFlightValidation: Promise<{ success: boolean; valid: boolean; transient?: boolean; error?: unknown }> | null = null;

// Authentication helpers
export const authHelpers = {
  // Check if email is authorized to login. Runs BEFORE authentication, so it
  // can't query the `users` collection directly — its list/view rule requires
  // an already-authenticated caller viewing their own record. Goes through
  // /api/auth/check-email instead, which uses the PocketBase superuser client.
  async checkEmail(email: string) {
    try {
      const normalizedEmail = email.toLowerCase().trim();
      const res = await fetch('/api/auth/check-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalizedEmail }),
      });
      const data = await res.json();
      if (!res.ok) return { success: false, error: data.error || 'Could not check email' };
      if (data.authorized) return { success: true };
      return { success: false, error: 'User is not authorized to login' };
    } catch (error) {
      console.error('Check email error:', error);
      return { success: false, error };
    }
  },

  // Login with email and password
  async loginWithEmail(email: string, password: string) {
    try {
      const normalizedEmail = email.toLowerCase().trim();
      const authData = await pb.collection('users').authWithPassword(normalizedEmail, password);
      return { success: true, user: authData.record };
    } catch (error) {
      console.error('Login error:', error);
      return { success: false, error: error };
    }
  },

  // Login with OTP
  async requestOTP(email: string) {
    try {
      const normalizedEmail = email.toLowerCase().trim();
      const req = await pb.collection('users').requestOTP(normalizedEmail);
      const otpId = (req as { otpId?: string } | null)?.otpId;
      return { success: true, otpId };
    } catch (error) {
      console.error('Request OTP error:', error);
      return { success: false, error };
    }
  },

  async verifyOTP(otpId: string, otp: string) {
    try {
      const authData = await pb.collection('users').authWithOTP(otpId, otp);
      return { success: true, user: authData.record };
    } catch (error) {
      console.error('Verify OTP error:', error);
      return { success: false, error };
    }
  },

  // Login with Google (PocketBase-native OAuth2; provider enabled in PB admin).
  // All-in-one flow: opens a popup, Google redirects to PocketBase's
  // /api/oauth2-redirect, and PB returns the auth record. PocketBase matches an
  // existing user by email or auto-creates one. The caller must still enforce the
  // `status` access gate (auto-created users have no status -> not authorized).
  //
  // We open the popup ourselves and watch it: PocketBase's built-in flow NEVER
  // rejects when the user closes the popup, so without this the promise hangs
  // forever — the button would stay disabled with no error.
  async loginWithGoogle(): Promise<OAuthLoginResult> {
    return loginWithOAuthProvider('google', 'Google');
  },

  // Login with Microsoft (PocketBase-native OAuth2; provider enabled in PB admin).
  async loginWithMicrosoft(): Promise<OAuthLoginResult> {
    return loginWithOAuthProvider('microsoft', 'Microsoft');
  },

  // Forgot password
  async forgotPassword(email: string) {
    try {
      const normalizedEmail = email.toLowerCase().trim();
      await pb.collection('users').requestPasswordReset(normalizedEmail);
      return { success: true };
    } catch (error) {
      console.error('Forgot password error:', error);
      return { success: false, error: error };
    }
  },

  // Logout
  logout() {
    pb.authStore.clear();
  },

  // Check if user is authenticated
  isAuthenticated() {
    return pb.authStore.isValid;
  },

  // Get current user
  getCurrentUser() {
    return pb.authStore.record;
  },

  // Validate auth token with server (actually checks if token is still valid).
  //
  // Every dashboard mount runs this from more than one place (the layout guard
  // and UserProvider), so the call is de-duplicated: concurrent callers share
  // one in-flight auth-refresh instead of racing two.
  //
  // Failures are NOT all equal. Only a 401 means the session is over. A refresh
  // aborted by the user reloading the page, an offline blip, a 429 or a 5xx all
  // used to clear the auth store — which is why reloading ~10 times in a row
  // reliably kicked you out to /login. Those now keep the session; if the token
  // really is dead the next request returns 401 and handleAuthError clears it.
  async validateAuth(): Promise<{ success: boolean; valid: boolean; transient?: boolean; error?: unknown }> {
    // If no token exists, auth is invalid
    if (!pb.authStore.isValid || !pb.authStore.token) {
      return { success: false, valid: false };
    }

    if (inFlightValidation) return inFlightValidation;

    inFlightValidation = (async () => {
      try {
        await pb.collection('users').authRefresh();
        return { success: true, valid: true };
      } catch (refreshError: unknown) {
        if (isAuthRejection(refreshError)) {
          console.log('Token rejected by server, clearing auth:', refreshError);
          pb.authStore.clear();
          return { success: false, valid: false, error: refreshError };
        }
        // Transient: keep the existing session rather than signing the user out.
        console.warn('Auth refresh could not complete, keeping session:', refreshError);
        return { success: true, valid: true, transient: true, error: refreshError };
      } finally {
        inFlightValidation = null;
      }
    })();

    return inFlightValidation;
  },

  // Refresh current user data from database
  async refreshCurrentUser() {
    try {
      // First validate the auth token
      const authCheck = await authHelpers.validateAuth();
      if (!authCheck.valid) {
        return { success: false, error: 'Authentication expired' };
      }

      const currentUser = pb.authStore.record;
      if (!currentUser) {
        return { success: false, error: 'No user authenticated' };
      }

      const updatedUser = await pb.collection('users').getOne(currentUser.id);
      
      // Update the auth store with fresh data
      if (pb.authStore.record) {
        Object.assign(pb.authStore.record, updatedUser);
      }
      
      return { success: true, user: updatedUser };
    } catch (error: any) {
      console.error('Error refreshing current user:', error);
      
      // Only a definitive 401 ends the session — see handleAuthError.
      if (isAuthRejection(error)) {
        pb.authStore.clear();
      }

      return { success: false, error };
    }
  },
};

type QueryParams = Record<string, string | number | boolean | undefined>



export const dataHelpers = {
  // Fetch data from a collection
  async fetchCollectionData<T = any>(collectionName: string, queryParams?: QueryParams) {
    try {
      const records = await pb.collection(collectionName).getList<T>(1, 50, queryParams);
      return { success: true, records: (records as { items: T[] }).items };
    } catch (error) {
      handleAuthError(error);
      console.error(`Error fetching data from ${collectionName}:`, error);
      return { success: false, error };
    }
  },
  
  async getRecordData(collectionName: string, recordId: string) {
    try {
      const record = await pb.collection(collectionName).getOne(recordId);
      return { success: true, record };
    } catch (error) {
      handleAuthError(error);
      console.error(`Error fetching data from ${collectionName}:`, error);
      return { success: false, error };
    }
  },

  async getUsers() {
    try{
      const users = await pb.collection('users').getFullList();
      return { success: true, users };
    } catch (error) {
      console.error('Error fetching users:', error);
      return { success: false, error };
    }
  },

  // Goes through /api/auth/request-access (PocketBase superuser client) since
  // the `users` collection's createRule requires an authenticated superuser —
  // same reason /api/auth/check-email exists for the login flow.
  async createRequest(request: {
    email: string;
    firstName: string;
    lastName: string;
    phone: string;
    country: string;
    company: string;
    jobTitle: string;
    orgType: string;
    whatsapp: boolean;
    legalTeamSize: number;
    hearAbout: string;
  }) {
    try {
      const res = await fetch('/api/auth/request-access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });
      const data = await res.json();
      if (!res.ok) return { success: false, error: data.error };
      return { success: true, request: data.request };
    } catch (error) {
      console.error('Error creating request:', error);
      return { success: false, error };
    }
  },

  async updateRecordData(collectionName: string, recordId: string, data: object) {
    try {
      const updatedRecord = await pb.collection(collectionName).update(recordId, data);
      return { success: true, record: updatedRecord };
    } catch (error) {
      handleAuthError(error);
      console.error('Error updating record data:', error);
      return { success: false, error };
    }
  },

  // Increment user requests counter using PocketBase atomic operators
  async incrementUserRequests(userId: string) {
    try {
      // Use PocketBase atomic increment operator
      const updatedUser = await pb.collection('users').update(userId, {
        "requests+": 1  // Atomic increment by 1
      });
      
      console.log(`📊 Atomically incremented requests for user ${userId}: ${updatedUser.requests}`);
      return { success: true, user: updatedUser };
    } catch (error) {
      console.error('Error incrementing user requests:', error);
      return { success: false, error };
    }
  }
};

// Audit log helper - Non-blocking, fire-and-forget pattern
export interface AuditLogData {
  action: string;
  actorType?: 'admin' | 'user' | 'system';
  actorId?: string;
  actorName?: string;
  actorEmail?: string;
  targetType?: string;
  targetId?: string;
  status?: 'success' | 'failure' | 'error';
  severity?: 'info' | 'warning' | 'error';
  message: string;
  ip?: string;
  userAgent?: string;
  metadata?: Record<string, any>;
}

export const auditLog = {
  /**
   * Log an audit event (non-blocking, fire-and-forget)
   * This function never throws errors and doesn't block the calling code
   */
  async log(data: AuditLogData): Promise<void> {
    // Fire-and-forget: don't await, don't block
    (async () => {
      try {
        // Get current user if authenticated
        const currentUser = pb.authStore.record;
        
        // Get user agent (works in browser)
        const userAgent = typeof navigator !== 'undefined' 
          ? navigator.userAgent 
          : data.userAgent || undefined;

        // Prepare audit log entry
        const logEntry: any = {
          action: data.action,
          actorType: data.actorType || (currentUser ? 'user' : 'system'),
          actorId: data.actorId || (currentUser?.id || undefined),
          actorName: data.actorName || (currentUser?.name || currentUser?.fullName || currentUser?.username || undefined),
          actorEmail: data.actorEmail || (currentUser?.email || undefined),
          targetType: data.targetType || undefined,
          targetId: data.targetId || undefined,
          status: data.status || 'success',
          severity: data.severity || 'info',
          message: data.message,
          ip: data.ip || undefined,
          userAgent: userAgent || undefined,
          metadata: data.metadata ? JSON.stringify(data.metadata) : undefined,
        };

        // Remove undefined fields to keep the log clean
        Object.keys(logEntry).forEach(key => {
          if (logEntry[key] === undefined) {
            delete logEntry[key];
          }
        });

        // Write through /api/audit/log (superuser-mediated) rather than the
        // browser's own client — the `logs` collection's createRule requires
        // an authenticated caller writing their own row, which pre-login
        // events (login attempts, OTP requests, failed logins) can never
        // satisfy from an anonymous client.
        const res = await fetch('/api/audit/log', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(logEntry),
        });
        if (!res.ok && process.env.NODE_ENV === 'development') {
          console.error('Audit log error (non-blocking):', await res.text().catch(() => res.statusText));
        }
      } catch (error) {
        // Silently fail - audit logging should never break the application
        // Only log to console in development
        if (process.env.NODE_ENV === 'development') {
          console.error('Audit log error (non-blocking):', error);
        }
      }
    })();
  },

  /**
   * Helper to extract IP and user agent from Next.js request
   * Use this in API routes
   */
  extractRequestInfo(req: { headers: Headers | Record<string, string | string[] | undefined> }): { ip?: string; userAgent?: string } {
    const headers = req.headers;
    const getHeader = (name: string): string | undefined => {
      const value = headers instanceof Headers 
        ? headers.get(name) 
        : headers[name];
      if (value === null) return undefined;
      return Array.isArray(value) ? value[0] : value;
    };

    // Extract IP from various headers (considering proxies)
    const forwardedFor = getHeader('x-forwarded-for');
    const realIp = getHeader('x-real-ip');
    const cfConnectingIp = getHeader('cf-connecting-ip'); // Cloudflare
    const ip = forwardedFor?.split(',')[0]?.trim() || realIp || cfConnectingIp || undefined;

    // Extract user agent
    const userAgent = getHeader('user-agent') || undefined;

    return { ip, userAgent };
  }
};

export default pb;
