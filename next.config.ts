import type { NextConfig } from "next";

// Security headers (launch review: security H7). Fixed at build time.
//
// The CSP lists what the app actually loads: everything same-origin (the app,
// PocketBase at /pb, voice at /voice/ws, Lisa's browser at /browser/ws), the
// Google Drive picker, office.js on the add-in pages, blob: for previews,
// downloads and audio worklets. No nonces yet, so scripts keep
// 'unsafe-inline' (Next's hydration scripts); connect-src still stops a stray
// script from sending data to another host. Moving to nonces (a proxy.ts per
// node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md)
// would make every page dynamic; decide that separately.
const isDev = process.env.NODE_ENV !== "production";
const pbUrl = process.env.NEXT_PUBLIC_OS_PB_URL || "";
// Production builds point at https://<site>/pb; local and demo builds use /pb or localhost.
const siteOrigin = /^https:\/\//.test(pbUrl) ? new URL(pbUrl).origin : "";
// A relative /pb (one image for any host) allows only the site itself in production.
const local = isDev || /^http:\/\//.test(pbUrl);

const GOOGLE_PICKER = {
  script: ["https://apis.google.com", "https://www.gstatic.com"],
  frame: ["https://docs.google.com", "https://drive.google.com", "https://accounts.google.com", "https://content.googleapis.com"],
  connect: ["https://www.googleapis.com", "https://content.googleapis.com", "https://apis.google.com"],
};
// Office hosts that frame the Word and Outlook add-ins (Office on the web);
// desktop Office uses a webview and is not affected by frame-ancestors.
const OFFICE_HOSTS = [
  "https://*.office.com", "https://*.office365.com", "https://*.officeapps.live.com", "https://outlook.live.com",
  "https://*.microsoft365.com", "https://*.cloud.microsoft", "https://*.sharepoint.com", "https://*.microsoft.com",
];

function csp(opts: { addin?: boolean } = {}): string {
  const connect = ["'self'", ...GOOGLE_PICKER.connect];
  if (siteOrigin) connect.push(siteOrigin, siteOrigin.replace(/^https:/, "wss:"));
  if (local) connect.push("http://localhost:*", "http://127.0.0.1:*", "ws://localhost:*", "ws://127.0.0.1:*");
  const script = ["'self'", "'unsafe-inline'", "blob:", ...GOOGLE_PICKER.script];
  if (isDev) script.push("'unsafe-eval'");
  if (opts.addin) { script.push("https://appsforoffice.microsoft.com", ...OFFICE_HOSTS); connect.push(...OFFICE_HOSTS); }
  const rules: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": script,
    "style-src": ["'self'", "'unsafe-inline'", ...GOOGLE_PICKER.script],
    "img-src": ["'self'", "data:", "blob:", "https:"],
    "font-src": ["'self'", "data:"],
    "media-src": ["'self'", "blob:", "data:"],
    "connect-src": connect,
    "frame-src": ["'self'", "blob:", ...GOOGLE_PICKER.frame, ...(opts.addin ? OFFICE_HOSTS : [])],
    "worker-src": ["'self'", "blob:"],
    // Chrome's PDF viewer inside a blob: iframe counts as a plugin.
    "object-src": ["'self'", "blob:"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": opts.addin ? ["'self'", ...OFFICE_HOSTS] : ["'self'"],
  };
  return Object.entries(rules).map(([k, v]) => `${k} ${v.join(" ")}`).join("; ");
}

const BASE_HEADERS = [
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];

const nextConfig: NextConfig = {
  async headers() {
    // Later entries override earlier ones for the same key: the add-in pages
    // (framed by Office on the web) get their own frame-ancestors.
    return [
      { source: "/:path*", headers: [...BASE_HEADERS, { key: "Content-Security-Policy", value: csp() }] },
      { source: "/addin/:path*", headers: [{ key: "Content-Security-Policy", value: csp({ addin: true }) }] },
      { source: "/addins/:path*", headers: [{ key: "Content-Security-Policy", value: csp({ addin: true }) }] },
    ];
  },
  // The dev badge sits over the sidebar user menu; the product has its own status UI.
  devIndicators: false,
  /* config options here */
  // Dev-only: allow opening the dev server via 127.0.0.1 (e.g. browser
  // automation — some Chrome setups fail to resolve localhost) without
  // Next blocking its own /_next dev resources as cross-origin. 10.0.2.2 is
  // this machine as seen from the Android emulator (os-mobile/tool/dev-backend.sh).
  allowedDevOrigins: ['127.0.0.1', 'demo.councilgpt.com', '10.0.2.2'],
  // Keep these Node packages external (resolved from node_modules at runtime)
  // instead of bundling them. google-gax (used by @google-cloud/tasks and
  // @google-cloud/discoveryengine) does dynamic require()s of proto files that
  // Turbopack can't statically resolve — bundling them breaks the assistant
  // route with "Cannot find module as expression is too dynamic", so the
  // Cloud Tasks enqueue throws and runs hang on "Resuming…".
  serverExternalPackages: [
    '@google-cloud/tasks',
    '@google-cloud/discoveryengine',
    'google-gax',
  ],
  // The standalone output traces files via static analysis, so the proto JSON
  // that @google-cloud/tasks / google-gax load by dynamic path are NOT copied
  // into .next/standalone — the runtime then fails with "Cannot find module
  // .../build/protos/protos.json". Force-include those data files for the
  // route that enqueues Cloud Tasks.
  outputFileTracingIncludes: {
    '/api/assistant': [
      './node_modules/@google-cloud/tasks/build/protos/**/*',
      './node_modules/google-gax/build/protos/**/*',
    ],
  },
  experimental: {
    // Next 16.1+ turns Turbopack's persistent dev cache on by default. On this
    // app it grows without bound (~1 GB per browsing session; we found an 8.3 GB
    // .next/dev/cache/turbopack in the wild). Once it is large — or torn, because
    // the OS SIGKILLed the dev server mid-write — the next cold compile spins on
    // every core and climbs past 2.7 GB RSS without ever finishing. On a 16 GB
    // Mac that triggers memory pressure and jetsam kills whatever is biggest,
    // which is usually VS Code. The kill tears the cache again, so the next
    // `next dev` is dead on arrival: crash, corrupt, crash.
    // Cold compile from an empty cache is ~20s for the first route and well
    // under a second thereafter, so the cache buys little here and costs a lot.
    turbopackFileSystemCacheForDev: false,
    // TypeScript 7 dropped the internal compiler API Next links against, so the
    // build fails with "does not provide the compiler API required by Next.js"
    // unless it shells out to `tsc` instead. Same checks, separate process.
    useTypeScriptCli: true,
  },
  // Lisa voice: the browser opens wss://<this site>/voice/ws and Next proxies the
  // WebSocket upgrade to the voice gateway. One origin, so it works on localhost,
  // behind a Cloudflare tunnel (demo.councilgpt.com) and behind Caddy alike, with
  // no mixed content and no second public hostname. Baked in at build time.
  async rewrites() {
    const upstream = process.env.VOICE_UPSTREAM || 'http://127.0.0.1:8790';
    // /voice/phone: Plivo's audio stream for the phone line (production routes it at Traefik).
    // /browser/ws: the live view of Lisa's browser (production routes it at Traefik).
    const browser = process.env.BROWSER_UPSTREAM || 'http://127.0.0.1:8795';
    return [{ source: '/voice/ws', destination: `${upstream}/voice/ws` }, { source: '/voice/phone', destination: `${upstream}/voice/phone` }, { source: '/browser/ws', destination: `${browser}/browser/ws` }];
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.councilgpt.com',
      }
    ],
  },
};

export default nextConfig;
