# Push notices and links

How the app gets notices and opens links, and what release (Task R2) must add.

## Without Firebase config

The app builds and runs with no Firebase files. `FirebasePushPlatform.start()`
(`lib/core/push/push_platform.dart`) catches the failed `Firebase.initializeApp()`,
logs one line (`Push notifications are off in this build ...`) and push is off:
no permission question, no registration, no banners. Everything else works,
including Settings > Notifications (it shows the "set up after you allow them" note)
and sign-out.

## Firebase config files (release)

Both apps are registered in Firebase project `lisa-councilgpt`, and both files are
in place (Task R2). The APNs key upload is a user step in `os-mobile/RELEASE.md`.
For reference, where they go:

| File | Where it goes | What else |
| --- | --- | --- |
| `google-services.json` | `os-mobile/android/app/google-services.json` | Nothing. `android/app/build.gradle.kts` applies the Google services plugin (declared in `android/settings.gradle.kts`) only when this file exists. |
| `GoogleService-Info.plist` | `os-mobile/ios/Runner/GoogleService-Info.plist` | Add it to the **Runner** target in Xcode (drag into the Runner group, "Copy items if needed" off, target Runner ticked) so it lands in Copy Bundle Resources. A file on disk that is not in the target is not read. |

No `firebase_options.dart` is used; `Firebase.initializeApp()` reads these files.

## iOS capabilities

`ios/Runner/Runner.entitlements` (set as `CODE_SIGN_ENTITLEMENTS` for Debug, Release
and Profile) holds:

- `aps-environment` = `development`. Xcode's App Store export rewrites it to
  `production` from the distribution profile.
- Associated domains `applinks:app.us.councilgpt.com` and `applinks:app.in.councilgpt.com`.

The App ID `com.councilgpt.os` needs Push Notifications and Associated Domains
turned on in the Apple developer account (automatic signing does this when the team
is chosen in Xcode). The sites serve `/.well-known/apple-app-site-association` once
`IOS_TEAM_ID` is set in their env; it covers `/m/*` and excludes `/m/drive-picker*`.

## Android links

`AndroidManifest.xml` has an `autoVerify` filter for `https://app.us.councilgpt.com`
and `https://app.in.councilgpt.com`, with one path prefix per place in the app
(`/m/today`, `/m/matters`, ... `/m/invite/`), so `/m/drive-picker` never opens the
app. The sites serve `/.well-known/assetlinks.json` once `ANDROID_CERT_SHA256`
lists the upload key and Play app-signing key fingerprints. `councilgptos://` has
its own filter.

## In the app

- **Asking**: after sign-in (never on the very first launch), a sheet with one line
  asks to turn notifications on; only "Turn on notifications" shows the system
  question. "Not now" holds for 14 days.
- **Registering**: `POST /api/os/devices` at app start, on sign-in and when the token
  changes, once per change, after any delete a sign-out could not finish
  (`DeviceCleanup.retry`). The row id is kept per site in secure storage and put back
  in `currentDeviceIdProvider` on every launch. Sign-out deletes the row
  (`AuthController.signOut`); push also throws the old token away.
- **Custom server**: no push (the Firebase project sends only for the regional sites).
- **On screen**: a notice shows as a banner at the top (6 s, tap to open), except a
  reply from Lisa in the thread being read.
- **Tapped**: `data.link` (`/m/<route>`) goes through `DeepLinks.resolve`, the same
  `appLocationFor` the router uses for universal links and `councilgptos://`; a link
  the app does not know falls back to the record named by `kind`, then Today.
