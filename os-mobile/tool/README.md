# Local backend for phone app development

`dev-backend.sh` runs a local CouncilGPT OS (v5) backend on this Mac without Docker,
so the phone app can be built and tried against real data that never leaves the machine.

```bash
os-mobile/tool/dev-backend.sh start     # start everything; seeds the demo firm the first time
os-mobile/tool/dev-backend.sh status    # what is running, and an HTTP health check of each part
os-mobile/tool/dev-backend.sh stop      # stop everything
os-mobile/tool/dev-backend.sh restart
os-mobile/tool/dev-backend.sh seed      # run the demo seed again (safe: it skips what exists)
```

## What runs

| Part | Address | Started as |
|---|---|---|
| PocketBase | `http://127.0.0.1:8091` (admin UI at `/_/`) | the release pinned in `infra/v5/pocketbase/Dockerfile`, downloaded once and checked against the release's `checksums.txt`; migrations and hooks from `infra/v5/pocketbase/` |
| Lisa engine | `http://127.0.0.1:8787/healthz` | `engine/src/index.ts` |
| Web app and `/api/os/*` | `http://localhost:3100` | `next dev`, with the settings `docker-compose.v5.yml` gives the app container |

Point the phone app's custom server field (Advanced) at:

- iOS Simulator: `http://localhost:3100`
- Android emulator: `http://10.0.2.2:3100`

The app reads PocketBase through the web app at `/pb`, so only port 3100 matters to the phone.

## Demo firm

The first `start` runs the repo's own demo seeding: `engine/scripts/seed.ts` (Ashford Keane LLP, six
people, two matters built from public SEC EDGAR filings with their documents), then
`scripts/demo-features.mjs` (every firm feature on), then `seed-extras.mjs` here, which adds one
plan waiting for review (Project Helsinki) and one approval waiting for a partner (Project
Carnation). No model is called while seeding.

Every demo account uses the password `councilgpt-demo`:

| Email | Role |
|---|---|
| `j.smith@ashfordkeane.com` | partner (can decide the seeded approval) |
| `a.rao@ashfordkeane.com` | associate |
| `m.chen@ashfordkeane.com` | admin |
| `k.patel@ashfordkeane.com` | paralegal |
| `d.cho@ashfordkeane.com` | associate, walled off from both matters |
| `p.iyer@ashfordkeane.com` | partner, India practice |

Quick check that sign-in works:

```bash
curl -s -X POST localhost:3100/api/os/auth/login -H 'content-type: application/json' \
  -d '{"action":"password","email":"j.smith@ashfordkeane.com","password":"councilgpt-demo"}'
```

## Files

Everything the script writes is under `os-mobile/.dev/` (git-ignored):

- `backend.env`: ports and local passwords, created on first run. Edit it to change a port.
  `APP_HOST=0.0.0.0` lets a phone on the same network reach the web app (PocketBase stays on 127.0.0.1).
- `pocketbase-<version>/`: the binary. `pb_data/`: the database and uploaded files (local disk, no S3).
- `logs/`: `pocketbase.log`, `engine.log`, `app.log`, `seed.log`. `pids/`: one file per running part.

To start over with an empty database: `stop`, delete `os-mobile/.dev/pb_data` and `os-mobile/.dev/seeded`, then `start`.

## Limits

- **Lisa's work** (plans, reviews, answers) runs on this machine's Claude Code sign-in, as in `docs/V5.md`.
  Without it, Lisa runs fail; screens that only read and decide still work. Voice, Google Drive
  and push notifications need keys this runner does not set, so they report "not set up".
- **Other hosts and web pages:** `next dev` serves its own page scripts only to hosts listed in
  `allowedDevOrigins` in `next.config.ts` (`localhost`, `127.0.0.1`, and `10.0.2.2` for the Android
  emulator). Reaching it by any other address, such as a phone on the network with `APP_HOST=0.0.0.0`,
  leaves hosted pages like `/m/drive-picker` without working buttons; the API still works.
- **The repo's `.env`** is read by `next dev` too. The runner overrides the entries that point at hosted
  services (legacy PocketBase URL and admin token, workflow host, agent worker, OpenAI, Gemini, Cloud
  Tasks project), so this app talks only to the local stack. Google and Microsoft connector client ids are kept.
- Only one `next dev` can run per checkout. Stop any other `next dev` in this repo first.
