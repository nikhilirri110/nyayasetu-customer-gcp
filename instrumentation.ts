// Runs once when the Next.js server starts (Next's instrumentation hook).
// Makes sure the platform owner's account exists: PLATFORM_ADMIN_EMAIL and
// PLATFORM_ADMIN_PASSWORD come from the server's environment (.env.prod, never
// the repository). An existing account keeps its password unless
// PLATFORM_ADMIN_RESET_PASSWORD=1, so a password changed in the app sticks.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  // Phone line: dial due call backs and settle finished calls every 15 s (off unless Plivo is configured).
  void import('./lib/os/phone/server').then((m) => m.startPhoneSweep()).catch((err) => console.error('[phone] sweep not started:', err?.message || err));
  // Nyaya Setu console: usage every 10 minutes, auto-upgrades at 02:00 IST.
  if (process.env.NS_ROLE === 'console') void import('./lib/os/console-flow').then((m) => m.startConsoleScheduler()).catch((err) => console.error('[console] scheduler not started:', err?.message || err));
  const email = (process.env.PLATFORM_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.PLATFORM_ADMIN_PASSWORD || '';
  if (!email) return;
  // PocketBase may still be starting; keep trying in the background.
  void (async () => {
    for (let attempt = 1; attempt <= 30; attempt++) {
      try {
        const { ensurePlatformAdmin } = await import('./lib/os/platform-bootstrap');
        const r = await ensurePlatformAdmin(email, password, process.env.PLATFORM_ADMIN_RESET_PASSWORD === '1');
        console.log(`[platform] super admin ${r}`);
        return;
      } catch (err: any) {
        if (attempt === 30) console.error('[platform] could not set up the super admin:', err?.message || err);
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
  })();
}
