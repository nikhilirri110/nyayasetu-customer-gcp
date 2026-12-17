// One browser: a matter's (or a lawyer's own, for work outside a matter). Each
// has a persistent Chrome profile on the profiles volume, so its saved session
// (sign-ins to court and agency portals, cookies, history) stays with that
// matter across tasks, restarts and deploys. Plus the page Lisa is on, who is
// driving (Lisa or a lawyer) and the people watching it live.
//
// Privacy: nothing typed, shown or read is logged. Log lines carry the user id,
// the action name and timings only.
import { chromium, type BrowserContext, type CDPSession, type Page } from 'playwright';
import type WebSocket from 'ws';
import { mkdirSync, rmSync } from 'node:fs';
import { blockedAfterLookup, normalizeUrl } from './guard.js';
import { snapshotInPage, type PageElement, type Snapshot } from './snapshot.js';
import { ID, profileDir } from './profiles.js';
import { mimeFor, pickFileInput } from './upload.js';

export type Control = 'agent' | 'human';
export const VIEWPORT = { width: 1280, height: 800 };

export const config = {
  port: Number(process.env.BROWSER_PORT || 8795),
  key: process.env.BROWSER_KEY || '',
  profiles: process.env.BROWSER_PROFILES || './profiles',
  max: Math.max(1, Number(process.env.BROWSER_MAX || 6)),
  idleMs: Number(process.env.BROWSER_IDLE_MIN || 20) * 60_000,
  allowedOrigins: (process.env.BROWSER_ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  // Chrome's own sandbox (needs deploy/browser-seccomp.json on the container).
  // BROWSER_SANDBOX=0 turns it off: only for a host where it cannot start.
  sandbox: process.env.BROWSER_SANDBOX !== '0',
};

/** Chrome gets the environment minus this service's secrets. */
function chromeEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/KEY|SECRET|TOKEN|PASSWORD/i.test(k)) env[k] = v;
  return env;
}

type Viewer = WebSocket;

export class BrowserSession {
  context: BrowserContext | null = null;
  page: Page | null = null;
  control: Control = 'agent';
  /** Shown to watchers: what Lisa is doing or why she stopped. */
  note = '';
  task = '';
  lastUsed = Date.now();
  private viewers = new Set<Viewer>();
  private cdp: CDPSession | null = null;
  private casting = false;
  private opening: Promise<void> | null = null;
  /** The firm this browser belongs to, once known (sets the profile directory). */
  firm: string | undefined;

  constructor(readonly user: string, private log: (s: string) => void = console.log) {}

  get dir() { return profileDir(config.profiles, this.user, this.firm); }

  get open() { return !!this.context; }
  get watched() { return this.viewers.size > 0; }

  async ensure() {
    if (this.context) return;
    if (!this.opening) this.opening = this.launch().finally(() => { this.opening = null; });
    await this.opening;
  }

  private async launch() {
    const dir = this.dir;
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    // Headed Chrome on the virtual display: the same browser a person runs, not a disguised one.
    const ctx = await chromium.launchPersistentContext(dir, {
      headless: process.env.BROWSER_HEADLESS === '1',
      chromiumSandbox: config.sandbox,
      env: chromeEnv(),
      viewport: VIEWPORT,
      locale: 'en-US',
      acceptDownloads: false,
      args: ['--no-first-run', '--no-default-browser-check', '--disable-dev-shm-usage', '--window-position=0,0', `--window-size=${VIEWPORT.width},${VIEWPORT.height + 90}`],
    });
    // Every request, from any tab or frame, goes through the address guard.
    // The check resolves the name: an address that points inside is refused.
    await ctx.route('**/*', async (route) => {
      const why = await blockedAfterLookup(route.request().url());
      return why ? route.abort('blockedbyclient') : route.continue();
    });
    // WebSockets do not pass through route(): check them here.
    await ctx.routeWebSocket(() => true, async (ws) => {
      const why = await blockedAfterLookup(ws.url().replace(/^ws/i, 'http'));
      if (why) { await ws.close({ code: 1008, reason: 'blocked' }).catch(() => {}); return; }
      ws.connectToServer();
    });
    ctx.on('page', (p) => { void this.setPage(p); });
    ctx.on('close', () => { this.context = null; this.page = null; this.cdp = null; this.casting = false; this.broadcast({ type: 'closed' }); });
    this.context = ctx;
    await this.setPage(ctx.pages()[0] || (await ctx.newPage()));
    this.log(`[browser] opened user=${this.user}`);
  }

  /** The newest tab is the one shown and driven. */
  private async setPage(p: Page) {
    this.page = p;
    p.on('close', () => {
      if (this.page !== p || !this.context) return;
      const rest = this.context.pages().filter((x) => !x.isClosed());
      if (rest.length) void this.setPage(rest[rest.length - 1]);
    });
    p.on('framenavigated', (f) => { if (f === p.mainFrame()) this.broadcastState(); });
    await this.restartCast();
    this.broadcastState();
  }

  // ── live view ────────────────────────────────────────────────────────────
  addViewer(ws: Viewer) {
    this.viewers.add(ws);
    this.lastUsed = Date.now();
    ws.on('close', () => { this.viewers.delete(ws); if (!this.viewers.size) void this.stopCast(); });
    this.send(ws, this.state());
    void this.ensure().then(() => this.restartCast()).catch((e) => this.send(ws, { type: 'error', message: String(e?.message || e).slice(0, 200) }));
  }

  private async restartCast() {
    await this.stopCast();
    if (!this.viewers.size || !this.page || !this.context) return;
    try {
      const cdp = await this.context.newCDPSession(this.page);
      this.cdp = cdp;
      cdp.on('Page.screencastFrame', (f: any) => {
        void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
        this.broadcast({ type: 'frame', data: f.data, w: f.metadata?.deviceWidth || VIEWPORT.width, h: f.metadata?.deviceHeight || VIEWPORT.height });
      });
      await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 62, maxWidth: VIEWPORT.width, maxHeight: VIEWPORT.height, everyNthFrame: 1 });
      this.casting = true;
    } catch (e: any) {
      this.log(`[browser] screencast failed user=${this.user}: ${String(e?.message || e).slice(0, 120)}`);
    }
  }

  private async stopCast() {
    const cdp = this.cdp;
    this.cdp = null;
    if (cdp && this.casting) await cdp.send('Page.stopScreencast').catch(() => {});
    this.casting = false;
    await cdp?.detach().catch(() => {});
  }

  state() {
    return { type: 'state', control: this.control, note: this.note, task: this.task, url: this.page?.url() || '', open: this.open };
  }

  broadcastState() { this.broadcast(this.state()); }

  private broadcast(m: unknown) {
    const s = JSON.stringify(m);
    for (const v of this.viewers) if (v.readyState === 1) v.send(s);
  }

  private send(ws: Viewer, m: unknown) { if (ws.readyState === 1) ws.send(JSON.stringify(m)); }

  setControl(c: Control, note?: string) {
    this.control = c;
    if (note !== undefined) this.note = note;
    this.lastUsed = Date.now();
    this.log(`[browser] control=${c} user=${this.user}`);
    this.broadcastState();
  }

  /** Input from the lawyer's screen. Only while they hold control. */
  async human(m: any) {
    if (this.control !== 'human' || !this.page) return;
    this.lastUsed = Date.now();
    const p = this.page;
    const x = Number(m.x), y = Number(m.y);
    const at = Number.isFinite(x) && Number.isFinite(y);
    const button = (['left', 'right', 'middle'].includes(m.button) ? m.button : 'left') as 'left' | 'right' | 'middle';
    switch (m.type) {
      case 'move': if (at) await p.mouse.move(x, y); break;
      case 'down': if (at) { await p.mouse.move(x, y); await p.mouse.down({ button }); } break;
      case 'up': if (at) { await p.mouse.move(x, y); await p.mouse.up({ button }); } break;
      case 'wheel': await p.mouse.wheel(Number(m.dx) || 0, Number(m.dy) || 0); break;
      case 'keydown': if (typeof m.key === 'string' && m.key.length < 40) await p.keyboard.down(m.key).catch(() => {}); break;
      case 'keyup': if (typeof m.key === 'string' && m.key.length < 40) await p.keyboard.up(m.key).catch(() => {}); break;
      case 'text': if (typeof m.text === 'string') await p.keyboard.insertText(m.text.slice(0, 5000)); break;
      case 'goto': if (typeof m.url === 'string') await this.goto(m.url).catch(() => {}); break;
      case 'back': await p.goBack({ timeout: 15_000 }).catch(() => {}); break;
    }
  }

  // ── agent actions ────────────────────────────────────────────────────────
  private async ready(): Promise<Page> {
    await this.ensure();
    this.lastUsed = Date.now();
    if (!this.page || this.page.isClosed()) await this.setPage(await this.context!.newPage());
    return this.page!;
  }

  async goto(raw: string) {
    const url = normalizeUrl(raw);
    const why = await blockedAfterLookup(url);
    if (why) throw new Error(`Cannot open that address: ${why}.`);
    const p = await this.ready();
    await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await this.settle(p);
  }

  async snapshot(): Promise<Snapshot> {
    const p = await this.ready();
    // Sent as source: tsx wraps named functions in a __name() helper the page does not have.
    const s = await p.evaluate(`(() => { const __name = (f) => f; return (${snapshotInPage.toString()})(${JSON.stringify({ elements: 250, text: 9000 })}); })()`) as Omit<Snapshot, 'url' | 'title'>;
    return { url: p.url(), title: await p.title().catch(() => ''), ...s };
  }

  async describe(ref: string): Promise<PageElement | null> {
    const s = await this.snapshot();
    return s.elements.find((e) => e.ref === ref) || null;
  }

  private loc(p: Page, ref: string) {
    if (!/^e\d{1,6}$/.test(ref)) throw new Error('Unknown element. Read the page again for current refs.');
    return p.locator(`[data-lisa-ref="${ref}"]`).first();
  }

  async click(ref: string) {
    const p = await this.ready();
    await this.loc(p, ref).click({ timeout: 10_000 });
    await this.settle(p);
  }

  async type(ref: string, text: string, enter = false) {
    const p = await this.ready();
    const l = this.loc(p, ref);
    await l.fill(text, { timeout: 10_000 });
    if (enter) { await l.press('Enter'); await this.settle(p); }
  }

  async select(ref: string, option: string) {
    const p = await this.ready();
    const l = this.loc(p, ref);
    await l.selectOption({ label: option }, { timeout: 10_000 }).catch(() => l.selectOption(option, { timeout: 10_000 }));
    await this.settle(p);
  }

  async check(ref: string, on: boolean) {
    const p = await this.ready();
    await this.loc(p, ref).setChecked(on, { timeout: 10_000 });
  }

  async press(key: string) {
    const p = await this.ready();
    await p.keyboard.press(key);
    await this.settle(p);
  }

  async scroll(down: boolean) {
    const p = await this.ready();
    await p.mouse.wheel(0, down ? 650 : -650);
    await p.waitForTimeout(400);
  }

  async back() {
    const p = await this.ready();
    await p.goBack({ timeout: 20_000 }).catch(() => {});
    await this.settle(p);
  }

  /** Set a file on a file input (upload.ts picks which). Refused on a page the guard refuses. */
  async upload(name: string, buffer: Buffer, ref: string | null): Promise<{ name: string; size: number }> {
    const p = await this.ready();
    const why = await blockedAfterLookup(p.url());
    if (why && !/^about:/.test(p.url())) throw Object.assign(new Error(`Cannot upload to that page: ${why}.`), { status: 400 });
    const FILE = 'input[type=file]';
    const pick = await pickFileInput(ref, {
      byRef: async (r) => (await this.loc(p, r).evaluate((el) => el instanceof HTMLInputElement && el.type === 'file').catch(() => false)),
      focused: async () => p.evaluate(() => { const a = document.activeElement; return a instanceof HTMLInputElement && a.type === 'file'; }),
      count: async () => p.locator(FILE).count(),
    });
    const target = pick.by === 'ref' ? this.loc(p, pick.ref) : pick.by === 'focused' ? p.locator(`${FILE}:focus`).first() : p.locator(FILE).first();
    await target.setInputFiles({ name, mimeType: mimeFor(name), buffer }, { timeout: 15_000 });
    await this.settle(p);
    return { name, size: buffer.length };
  }

  async screenshot(): Promise<string> {
    const p = await this.ready();
    return (await p.screenshot({ type: 'jpeg', quality: 70 })).toString('base64');
  }

  private async settle(p: Page) {
    await p.waitForLoadState('domcontentloaded', { timeout: 15_000 }).catch(() => {});
    await p.waitForLoadState('networkidle', { timeout: 4_000 }).catch(() => {});
  }

  async close() {
    await this.stopCast();
    const ctx = this.context;
    this.context = null;
    this.page = null;
    await ctx?.close().catch(() => {});
    this.control = 'agent';
    this.note = '';
    this.task = '';
    this.broadcast({ type: 'closed' });
    this.log(`[browser] closed user=${this.user}`);
  }

  /** "Forget my browser": sign out of every site by removing the profile. */
  async forget() {
    await this.close();
    rmSync(this.dir, { recursive: true, force: true });
    this.log(`[browser] profile removed user=${this.user}`);
  }
}

export class Sessions {
  private all = new Map<string, BrowserSession>();
  constructor(private log: (s: string) => void = console.log) {
    setInterval(() => { void this.sweep(); }, 60_000).unref();
  }

  get(user: string, firm?: string) {
    let s = this.all.get(user);
    if (!s) { s = new BrowserSession(user, this.log); this.all.set(user, s); }
    // The firm is fixed the first time it is known, and only before Chrome opens.
    if (firm && ID.test(firm) && !s.firm && !s.open) s.firm = firm;
    return s;
  }

  peek(user: string) { return this.all.get(user) || null; }

  /** Make room before opening another Chrome: close the longest idle one nobody is using. */
  async admit(user: string, firm?: string) {
    const s = this.get(user, firm);
    if (s.open) return s;
    const open = [...this.all.values()].filter((x) => x.open);
    if (open.length >= config.max) {
      const idle = open.filter((x) => !x.task && !x.watched).sort((a, b) => a.lastUsed - b.lastUsed)[0];
      if (!idle) throw Object.assign(new Error(`All ${config.max} browsers are busy. Try again in a few minutes.`), { status: 503 });
      await idle.close();
    }
    return s;
  }

  get active() { return [...this.all.values()].filter((x) => x.open).length; }

  /** Shutdown: close every open Chrome so its profile is written out. */
  async closeAll() {
    await Promise.all([...this.all.values()].filter((x) => x.open).map((x) => x.close().catch(() => {})));
  }

  private async sweep() {
    for (const s of this.all.values()) {
      if (s.open && !s.task && !s.watched && Date.now() - s.lastUsed > config.idleMs) await s.close();
    }
  }
}
