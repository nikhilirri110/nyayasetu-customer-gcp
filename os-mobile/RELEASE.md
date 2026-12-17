# CouncilGPT OS: release checklist

Store name **CouncilGPT OS**, home-screen name **CouncilGPT**, bundle and
application ID `com.councilgpt.app` (share extension `com.councilgpt.app.ShareExtension`, App Group
`group.com.councilgpt.app`),
version `1.0.0+1` (`pubspec.yaml` `version:`; raise the `+N` build number for every
upload). Firebase project `lisa-councilgpt`. Apple team `NX95VBS9WK`.

First testers are on the **US site** (`https://app.us.councilgpt.com`) and the
**India site** (`https://app.in.councilgpt.com`): iOS through external TestFlight,
Android through the Play internal testing track.

**Kept apart from the live LISA app.** The older app with live customers is
`LISA`, bundle and application ID `com.councilgpt.mobile`, source in `../mobile`.
This app is a different store listing in both stores: its own App Store Connect
record (SKU `councilgpt-os-ios`), its own Play Console app, its own signing key,
its own Firebase apps and its own App Group. Nothing here changes, replaces or
updates the LISA listing, and LISA users are not moved to it.

## TestFlight (iOS): how a build ships now

Set up on 2026-10-20, no Xcode sign-in needed:
- App Store Connect app **CouncilGPT OS** (id 6824790397, SKU `councilgpt-app-ios`), bundle `com.councilgpt.app`.
- Apple Distribution certificate (created through the App Store Connect API; private key and p12 in
  `~/councilgpt-os-release/signing`, owner-only) and two App Store profiles, "CouncilGPT App Store" and
  "CouncilGPT Share App Store" (valid to 2027-10-20). Release builds sign manually with them
  (`ios/Runner.xcodeproj`), Debug stays automatic.
- Push: the team APNs key 93BUVUAY5N is uploaded (production) for the Firebase iOS app `com.councilgpt.app`.
- Internal TestFlight group "Internal testers" (all builds).

To ship a new build: raise the `+N` build number in `pubspec.yaml`, then
```bash
flutter build ipa --release --export-options-plist=ios/ExportOptions-AppStore.plist
xcrun altool --upload-app --type ios -f build/ios/ipa/CouncilGPT.ipa --apiKey <key id> --apiIssuer <issuer id>
```
(the API key is the team key in `~/.appstoreconnect`; altool finds `private_keys/AuthKey_<id>.p8` itself).

## Done in the repo

- App icon: the CouncilGPT mark on ink `#1A1815` (iOS, Android legacy, Android
  adaptive with a monochrome layer for themed icons). Launch screen: the mark on
  paper `#FBFAF7` in light mode and on ink `#131311` in dark mode, Android 12+
  included. Source images in `assets/launcher/`, rendered by
  `tool/brand-images.sh` from `assets/brand/councilgpt-*.svg`; the native files come
  from `dart run flutter_launcher_icons` and `dart run flutter_native_splash:create`.
- Firebase client config: `android/app/google-services.json` and
  `ios/Runner/GoogleService-Info.plist` (in the Runner target's resources). These
  are client identifiers, not secrets.
- iOS signing: automatic, team `NX95VBS9WK`, on Runner and ShareExtension.
  Entitlements: App Group `group.com.councilgpt.os` (both targets), Push
  (`aps-environment`), Associated Domains `applinks:app.us.councilgpt.com` and
  `applinks:app.in.councilgpt.com`. Background mode `audio`.
- iOS privacy manifest (`ios/Runner/PrivacyInfo.xcprivacy`): no tracking; email,
  name, phone number, photos, other user content (files), audio and device ID
  (push token), all linked to the user, used only for app functionality.
- Android release signing from `android/key.properties` (gitignored). Without that
  file a release build is signed with the debug key and Gradle prints a warning;
  Play rejects such a bundle.

## Signing material on this Mac

| What | Where | Notes |
| --- | --- | --- |
| Android upload keystore | `~/councilgpt-os-release.jks` | PKCS12, alias `councilgpt-os`, RSA 2048, valid 10,000 days, `CN=CouncilGPT, O=CouncilGPT, C=US` |
| Its passwords | `os-mobile/android/key.properties` | gitignored; same value for store and key |

**Back both up now** (a password manager entry holding the `.jks` file and the
password). If the upload key is lost, Play Console can reset it only through a
support request, and no update can ship until then.

Upload certificate SHA-256 (public; goes in `ANDROID_CERT_SHA256`):

```
AB:01:CB:F0:51:20:0E:0D:4A:4E:03:D6:53:FC:06:C9:EB:53:B2:49:A6:1F:AB:61:3A:31:9F:2E:46:F3:3E:44
```

Check it any time with
`keytool -list -v -keystore ~/councilgpt-os-release.jks -alias councilgpt-os`.

Play App Signing re-signs what users install with **a different key**. After the
first upload, copy the "App signing key certificate" SHA-256 from Play Console >
the app > Test and release > Setup > App signing, and add it to
`ANDROID_CERT_SHA256` too (below). Without it, links to `/m/*` open the browser,
not the app, on phones that installed from Play.

## Building

```bash
cd os-mobile
flutter build appbundle --release   # build/app/outputs/bundle/release/app-release.aab
keytool -printcert -jarfile build/app/outputs/bundle/release/app-release.aab   # Owner: CN=CouncilGPT, ...
flutter build ipa --release         # build/ios/archive/Runner.xcarchive
```

`flutter build ipa --release` needs Xcode signed in to the team (step I1). Until
then it stops at signing: the only profile on this Mac is the team wildcard
profile, which cannot carry the App Group, Push or Associated Domains
entitlements, and Xcode with no account cannot create the app's own profiles.
`flutter build ipa --release --no-codesign` builds the same release archive
without signing, which shows the app compiles, but it cannot be uploaded. After
I1 and I2, run `flutter build ipa --release` again: Xcode creates the profiles and
writes a signed `build/ios/archive/Runner.xcarchive`, and Organizer signs it for
App Store distribution on upload (I5). If the `.ipa` export at the end of that
command fails for lack of an Apple Distribution certificate, the archive is still
fine; upload it from Organizer.

## Steps that need your accounts

### iOS

1. **I1. Sign in to Xcode.** Xcode > Settings > Accounts > + > Apple ID, with an
   account in team NX95VBS9WK (Admin or App Manager role). Select the team and
   click "Manage Certificates..." > + > "Apple Distribution" if none is listed.
2. **I2. Identifiers.** Open `ios/Runner.xcworkspace`, select the Runner target >
   Signing & Capabilities, confirm Team is NX95VBS9WK with "Automatically manage
   signing" on and no red errors; repeat for ShareExtension. Automatic signing
   registers both App IDs. If it does not, at
   developer.apple.com > Certificates, Identifiers & Profiles:
   - Identifiers > App Groups > + > `group.com.councilgpt.os`.
   - Identifiers > App IDs > + > `com.councilgpt.os` with **App Groups** (the group
     above), **Push Notifications** and **Associated Domains**.
   - Identifiers > App IDs > + > `com.councilgpt.os.ShareExtension` with
     **App Groups** (the same group).
3. **I3. APNs key for Firebase.** developer.apple.com > Keys > + > name
   "CouncilGPT OS push", tick **Apple Push Notifications service (APNs)**, choose
   "Sandbox & Production", Continue, Register, **Download** the `.p8` (only once)
   and note the Key ID. (An existing team APNs key also works; one key serves every
   app in the team.) Then Firebase console > project `lisa-councilgpt` > Project
   settings > Cloud Messaging > Apple app configuration > the iOS app
   `com.councilgpt.os` > APNs Authentication Key > Upload: the `.p8`, its Key ID and
   Team ID `NX95VBS9WK`.
4. **I4. App Store Connect record.** appstoreconnect.apple.com > Apps > + > New App:
   Platform iOS; Name `CouncilGPT OS`; Primary language English (U.S.); Bundle ID
   `com.councilgpt.os`; SKU `councilgpt-os-ios`; User access Full Access.
5. **I5. Upload.** Run `flutter build ipa --release` (signed, after I1 and I2),
   then Xcode > Window > Organizer > Archives > the CouncilGPT archive >
   Distribute App > App Store Connect > Upload > automatic signing > Upload.
   Answer "None of the algorithms mentioned above" for encryption if asked
   (`ITSAppUsesNonExemptEncryption` is already false).
6. **I6. Reviewer account.** On `https://app.us.councilgpt.com`, create a demo firm
   with a few sample matters and a reviewer user that signs in with email and
   password (no single sign-on, no second factor). Apple's beta review uses it.
7. **I7. External TestFlight.** App Store Connect > the app > TestFlight:
   - Test Information: feedback email, privacy policy URL
     `https://councilgpt.com/legal/privacy`, beta description (below).
   - Beta App Review Information: contact name, phone, email; Sign-in required on;
     the reviewer's email and password; review notes (below).
   - External Testing > + > group "First lawyers" > add the build > Submit for
     Review > add testers by email after approval.
8. **I8. App Privacy** (App Store Connect > the app > App Privacy), needed before
   a public release; answers below.

### Android

1. **A1. Play Console app.** play.google.com/console > Create app: name
   `CouncilGPT OS`, default language English (United States), App, Free; accept
   the declarations.
2. **A2. Internal testing.** Test and release > Testing > Internal testing >
   Create new release. Accept Play App Signing (Google-generated key). Upload
   `build/app/outputs/bundle/release/app-release.aab`, release name `1.0.0 (1)`,
   notes "First internal build." Save, Review, Start rollout. Testers tab: create a
   list with the testers' Google account emails and share the opt-in link.
3. **A3. App signing fingerprint.** Test and release > Setup > App signing: copy
   the app signing key SHA-256 into `ANDROID_CERT_SHA256` (below).
4. **A4. App content.** Policy > App content: privacy policy URL
   `https://councilgpt.com/legal/privacy`; Ads: no; App access: "All or some
   functionality is restricted" with the reviewer account from I6 and the site
   (US); Content rating questionnaire (category: Utility, productivity; no
   objectionable content); Target audience 18 and over; Data safety (below);
   Government app: no; Financial features: none; Health: none.
5. **A5. Store listing.** Grow > Store presence > Main store listing: text below,
   512x512 icon (`assets/launcher/icon.png` scaled), 1024x500 feature graphic,
   phone screenshots.

### Server env (both sites, `.env.prod`)

Set on each site (US and India) and restart the app and engine containers:

```bash
IOS_TEAM_ID=NX95VBS9WK
ANDROID_CERT_SHA256=AB:01:CB:F0:51:20:0E:0D:4A:4E:03:D6:53:FC:06:C9:EB:53:B2:49:A6:1F:AB:61:3A:31:9F:2E:46:F3:3E:44,<Play app signing SHA-256 from A3>
FCM_PROJECT_ID=lisa-councilgpt
FCM_SERVICE_ACCOUNT_JSON='{"type":"service_account","project_id":"lisa-councilgpt",...}'
```

- `ANDROID_CERT_SHA256` is a comma list; both fingerprints are needed.
- `FCM_SERVICE_ACCOUNT_JSON` is the whole service account key file on one line,
  **single-quoted** (never double quotes; see `deploy/env.schema`). Create it at
  Firebase console > Project settings > Service accounts > Generate new private
  key (it carries the Firebase Cloud Messaging send permission). Do not commit it.
- Check: `https://app.us.councilgpt.com/.well-known/apple-app-site-association`
  and `/.well-known/assetlinks.json` answer 200 with the team and both
  fingerprints.

## Store text

Plain language for lawyers. No em dashes.

**Name:** CouncilGPT OS
**Subtitle (iOS, 30 characters max):** Your firm's matters, in hand
**Short description (Play, 80 max):** Approve work, add documents and follow every matter from your phone.

**Full description:**

CouncilGPT OS is the phone app for firms that run their practice on CouncilGPT.
Sign in with your firm's site and your account, and the work Lisa and your team
are doing comes with you.

See what needs you today. Hearings, deadlines and the approvals waiting on your
judgment are on one screen. Read the plan and the evidence behind a piece of work
product, then approve it or send it back with a note.

Keep every matter current. Open a matter to see its objective, its documents, its
calendar and its history. Scan pages with the camera, add files from your phone or
share them in from email and other apps, and they land in the matter.

Work with Lisa. Ask Lisa about a matter by text or voice, and she answers from the
matter's own sources and tells you where each point comes from. Tell her about a
new case in your own words, and she fills in the whole matter and asks only for
what is missing.

Let Lisa listen. Tap Listen when a client walks in. Lisa follows the conversation
in English, Telugu or Hindi, tells who is the advocate and who is the client,
writes a summary, and either adds it to the right matter or fills in a new one
for you to open with one tap. The recording and transcript are kept on the
matter.

Get what is missing. Lisa lists the facts a matter still needs. With your
approval she can call the client from your firm's number, ask only those
questions, and put the answers on the matter.

Know where you are in court. On the India site, your matters listed on the
Telangana and Andhra Pradesh High Court cause lists appear on Today with court
hall, item number and bench, with a notice the evening before.

Notices that respect confidentiality. Push notices say only what kind of item is
waiting. They never show client, document or email text; a firm can choose to show
a matter's short reference.

Your firm's data stays on your firm's site. The app needs a CouncilGPT account from
your firm; it does not create accounts.

**Keywords (iOS, 100 max):** law firm,legal,matters,case management,lawyer,attorney,approvals,documents,hearings
**Category:** Business (secondary: Productivity)
**Privacy policy URL:** https://councilgpt.com/legal/privacy
**Support URL:** https://councilgpt.com
**Copyright:** 2026 CouncilGPT

**TestFlight beta description:** First build of the CouncilGPT OS phone app for
lawyers on the US site. Please try today's list, approvals, adding documents to a
matter and talking with Lisa, and report anything that reads oddly or breaks.

**Beta review notes:** CouncilGPT OS is the companion app for law firms that use
CouncilGPT. Accounts are issued by a firm; the app does not offer sign-up. On the
first screen choose "United States", then sign in with the reviewer email and
password above. The reviewer belongs to a demo firm with sample matters. The
microphone is used only when the user starts a conversation with Lisa, dictates a
note, records a call or taps Listen to record a client meeting; a bar with the
elapsed time shows while recording, and the user stops it. Background audio keeps
a conversation or recording running with the screen locked until the user ends it.
Recordings are stored on the user's firm site as part of the matter.

## Privacy answers

Same facts for both stores: no tracking, no ads, no data sold or shared with third
parties for their own use. Everything goes to the user's firm site over HTTPS and
is linked to the user's firm account. Used only for app functionality.

**App Store (App Privacy):**

| Data type | Collected | Linked to user | Tracking | Purpose |
| --- | --- | --- | --- | --- |
| Contact info: Name | Yes | Yes | No | App functionality |
| Contact info: Email address | Yes | Yes | No | App functionality |
| Contact info: Phone number | Yes | Yes | No | App functionality |
| User content: Photos or videos | Yes | Yes | No | App functionality |
| User content: Audio data | Yes | Yes | No | App functionality |
| User content: Other user content (documents, notes) | Yes | Yes | No | App functionality |
| Identifiers: Device ID (push token) | Yes | Yes | No | App functionality |

Everything else: not collected.

**Play (Data safety):** collects data: yes; shares data: no; encrypted in transit:
yes; users can ask for deletion: yes (through their firm, or by writing to the
address in the privacy policy).

| Category | Type | Collected | Optional | Purpose |
| --- | --- | --- | --- | --- |
| Personal info | Name, Email address, Phone number | Yes | Phone optional | App functionality, Account management |
| Photos and videos | Photos | Yes | Optional | App functionality |
| Audio | Voice or sound recordings | Yes | Optional | App functionality |
| Files and docs | Files and docs | Yes | Optional | App functionality |
| Device or other IDs | Device or other IDs (push token) | Yes | Optional | App functionality |

None is processed only on the device: each is sent to the firm's site. Recordings
from Listen and recorded calls are kept on the matter on the firm's site (pilot);
voice conversations with Lisa are used to answer and are not kept as recordings.

## Review risks to watch

- Apple guideline 5.1.1(v): apps that create accounts must offer deletion in the
  app. This app only signs in to accounts a firm issues; say so in the review
  notes (done above) if asked.
- Background audio (2.5.4): used only during a live conversation or recording the
  user started; stated in the review notes.
