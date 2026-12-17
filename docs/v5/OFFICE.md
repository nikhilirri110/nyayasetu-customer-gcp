# CouncilGPT for Word and Outlook

Two Office add-ins (task panes) served by the CouncilGPT Next app. They sign in with a CouncilGPT pairing code. No Azure app registration is needed.

| | Manifest | Task pane |
|---|---|---|
| Word | `https://<your-domain>/addins/word/manifest.xml` | `/addin/word` |
| Outlook | `https://<your-domain>/addins/outlook/manifest.xml` | `/addin/outlook` |

Each manifest builds its URLs from the origin the request arrived on. It honours `x-forwarded-proto` and `x-forwarded-host` from Traefik, so the same build works on any domain. **Download the manifest from the domain the lawyers will use.** Icons are in `public/addins/icon-{16,32,64,80,128}.png`. The legacy v3 `public/word-addin/` folder has been removed.

## HTTPS requirement
Office loads task panes only over **HTTPS with a publicly trusted certificate**. `http://localhost` works only for Office on the same machine, and even then Word for the web refuses it.
- **Production / pilot:** the Traefik domain (Let's Encrypt) is enough.
- **Local development:** run `next dev --experimental-https` and download the manifest from `https://localhost:3100/addins/word/manifest.xml`, or expose the dev server through a tunnel (Cloudflare Tunnel, ngrok) and download the manifest through the tunnel URL.

## Installing

### Pilot firm: centralized deployment (recommended)
Only an M365 admin can do this. It installs the add-ins for chosen users with no action on their side.
1. Download both manifests from the production domain.
2. Go to the **Microsoft 365 admin center → Settings → Integrated apps → Upload custom apps**.
3. Choose **Office Add-in**, then **Upload manifest file (.xml) from device**. Upload `councilgpt-word.xml`.
4. Assign users or groups (for example, the deal team). Accept the permissions (Word: read/write document; Outlook: read/write item).
5. Repeat for `councilgpt-outlook.xml`.
6. Allow up to 24 hours to propagate (often under 1 hour). **CouncilGPT** then appears on Word's **Home** tab and on the Outlook message ribbon.

### An individual lawyer: manual sideload
- **Word on the web / Word for Windows or Mac (Microsoft 365):** go to **Home → Add-ins → More add-ins → My Add-ins → Upload My Add-in**, then pick `councilgpt-word.xml`. On older Word for Windows builds, use a shared-folder catalog instead: File → Options → Trust Center → Trusted Add-in Catalogs, add the share path, restart Word, then Insert → My Add-ins → Shared Folder.
- **Outlook on the web / new Outlook for Windows:** open `https://aka.ms/olksideload`, then **My add-ins → Custom add-ins → Add a custom add-in → Add from file**, and pick `councilgpt-outlook.xml`. Classic Outlook for Windows picks it up from the same mailbox.
- **Outlook for Mac:** go to **Get Add-ins → My add-ins → Add a custom add-in → Add from file**.

Tenants that block user sideloading need centralized deployment.

## Pairing (sign-in)
1. In CouncilGPT, open **Settings** and generate an add-in pairing code (`XXXX-XXXX`). It is single-use and expires after 10 minutes.
2. Open the CouncilGPT pane in Word or Outlook and enter the code.
3. The pane calls `POST /api/os/addin/exchange {code}`, which redeems the code and issues a **60-day** add-in token (`cgpt_…`, kind `addin`). The token is kept in the pane's `localStorage`, which Office persists per origin.

As a fallback, choose **Sign in with email & password**: the server checks the credentials against PocketBase and issues the same kind of token. The token resolves to the lawyer, so every call runs through the same matter team check, ethical walls, client AI and residency policy, and audit trail as the web app. **Sign out** in the account menu revokes the token. Tokens can also be revoked from Settings.

## Word pane
Its header holds the CouncilGPT mark, a **matter picker** ("No matter" means the document only), and the account menu. Lisa's calls take 5–60 s. The pane shows a specific progress line and a Stop button while she works.

| Tab | What it does |
|---|---|
| **Review** | Reviews the whole document or the selection against the matter's playbook, any firm playbook, or market standard, with an optional focus. It returns findings with severity, § locator, consent flags and a **verified-quote mark** (each quote is checked verbatim against the text). Click a finding to select its passage in the document. Search uses the first ~200 characters when a quote is longer than Word's 255-character search limit, then expands the range to the quote's end. **Add as comment** or **Comment all** inserts Word comments with the analysis, playbook position and recommendation. |
| **Redline** | Presets: Buyer-friendly, Seller-friendly, Apply playbook, Tighten definitions. You can add your own instruction on top. Returns proposed edits with a reason for each. **Apply** or **Apply all as tracked changes** turns on Track Changes (`trackAll`) and replaces each anchored passage. Edits Lisa could not anchor verbatim are marked "Couldn't locate — edit by hand". |
| **Ask** | Asks a question about this document, optionally together with the matter record. Answers carry citation chips. Chips for matter passages open the source in CouncilGPT (`/matters/:id?tab=documents&doc=:source`). |
| **Draft** | Turns an instruction (optionally with the selection as context) into an editable draft, then **Insert at cursor**. A **Clause library** search appears when the firm library (`clauses` collection) is installed, with **Insert** per clause. |
| **Save** | Uploads the open .docx (`getFileAsync(Compressed)`, sliced) to the chosen matter as a new source. Lisa reviews it and reports what changed. |

Requirements: WordApi 1.3 minimum (Word 2016+ / web). Comments and tracked-change mode need WordApi 1.4. On older builds the comment buttons are hidden.

## Outlook pane
**Read mode:** shows the sender and subject, and suggests a matter by matching the subject and body against the lawyer's matter names, numbers, client and deal parties (one click to use it). You can always pick a different one.
- **Summary** gives bullet points, what they ask, and deadlines. If the email contains instructions aimed at an AI, a prominent red warning appears. Lisa ignores such instructions.
- **Reply** takes instruction chips or free text and produces an editable reply. **Open reply** opens Outlook's own reply form (`displayReplyForm`). **Nothing is ever sent by CouncilGPT.**
- **File** uploads the email as an `.eml` (headers + body) plus its Word/PDF attachments (via `getAttachmentContentAsync`, Mailbox 1.8+) to the matter's `correspondence` folder. Lisa then runs "what changed".

**Compose mode:** **Improve** rewrites the draft (presets Tighter / More formal / Warmer / Firmer, or free text). **Replace my draft** writes it back into the message body.

## Preview mode (testing without Office)
Open `/addin/word?preview=1` or `/addin/outlook?preview=1` in any browser. Preview also starts automatically when Office.js reports no host within 1.5 s. The pane then works on the text of a real matter source (default: the Heska–Mindray Amended and Restated Supply Agreement). On wide screens a stand-in document or message sits to the left and shows selections, comments, tracked changes and the reply form. A **Preview** badge is shown in the header. Save and File are disabled in Preview so the live matter record is not duplicated.

## API
- `POST /api/os/addin/exchange` takes `{code, host}` or `{email, password, host}` and returns `{token, expires, user}`.
- `GET /api/os/addin/session` returns the user, token expiry, matters (team, not walled), playbooks and whether the clause library is installed. `DELETE` on the same route signs out and revokes the token.
- `POST /api/os/addin/:op` (`review | redline | ask | draft | email`) runs `requireUser`, plus `requireMatter` when `matter` is given, then `quick(op, user, {...body, surface})`. A 403 from matter policy (for example, an India single-region matter) returns "Blocked by this matter's policy …", and the pane shows it as a policy block.
- `GET /api/os/addin/sample?matter=&source=` returns source text for Preview only.
- `GET /api/os/addin/clauses?q=` searches the clause library.
- Uploads reuse `POST /api/os/matters/:id/sources` with the add-in bearer token.

CORS: none. The panes are same-origin. Any browser request with a foreign `Origin` gets a 403.
