/// <reference path="../pb_data/types.d.ts" />
// Outgoing email from the environment (production: Amazon SES SMTP in the
// deployment's region). Account emails (invitations, reset links) are sent by
// the app through /api/os/mail (os_mail.pb.js). With SMTP_HOST unset, mail
// settings are left as they are.
//
// The app name and public URL (APP_URL, https://<DOMAIN>) are set too, so any
// email PocketBase writes itself (new sign-in alerts) names Nyaya Setu and
// links to this site, never to localhost.
onBootstrap((e) => {
  e.next();
  const s = e.app.settings();
  const appName = $os.getenv("SMTP_SENDER_NAME") || "Nyaya Setu";
  const appURL = ($os.getenv("APP_URL") || "").replace(/\/+$/, "");
  if (appURL && (s.meta.appName !== appName || s.meta.appURL !== appURL)) {
    s.meta.appName = appName;
    s.meta.appURL = appURL;
    e.app.save(s);
    console.log("[mail] app name " + appName + ", public URL " + appURL);
  }
  // The superuser is the app's service account (PB_ADMIN_EMAIL, no real
  // mailbox) and signs in from container addresses that change on redeploy:
  // no "new sign-in" alerts for it. People in firms keep theirs.
  const su = e.app.findCollectionByNameOrId("_superusers");
  if (su.authAlert.enabled) {
    su.authAlert.enabled = false;
    e.app.save(su);
    console.log("[mail] sign-in alerts off for the PocketBase superuser");
  }
  const host = $os.getenv("SMTP_HOST");
  if (!host) return;
  const want = {
    host: host,
    port: parseInt($os.getenv("SMTP_PORT") || "587", 10) || 587,
    username: $os.getenv("SMTP_USERNAME") || "",
    password: $os.getenv("SMTP_PASSWORD") || "",
    // Gmail 587 negotiates STARTTLS, 465 uses implicit TLS.
    tls: host.toLowerCase() === "smtp.gmail.com"
      ? $os.getenv("SMTP_PORT") === "465" : $os.getenv("SMTP_TLS") === "true",
    senderAddress: $os.getenv("SMTP_SENDER_ADDRESS") || "",
    senderName: $os.getenv("SMTP_SENDER_NAME") || "Nyaya Setu",
  };
  const same = s.smtp.enabled && s.smtp.host === want.host && s.smtp.port === want.port &&
    s.smtp.username === want.username && s.smtp.password === want.password && s.smtp.tls === want.tls &&
    s.meta.senderAddress === want.senderAddress && s.meta.senderName === want.senderName;
  if (same) return;
  s.smtp.enabled = true;
  s.smtp.host = want.host;
  s.smtp.port = want.port;
  s.smtp.username = want.username;
  s.smtp.password = want.password;
  s.smtp.tls = want.tls;
  s.smtp.authMethod = "PLAIN";
  s.meta.senderAddress = want.senderAddress;
  s.meta.senderName = want.senderName;
  e.app.save(s);
  console.log("[mail] sending as " + want.senderAddress + " through " + want.host + ":" + want.port);
});

// People never reset passwords, verify or change email through PocketBase's own
// email flows: accounts are managed in the app (invitations and reset links
// from the firm admin or Nyaya Setu). Those flows would email links to
// PocketBase pages that are not served here, so they are closed for users.
const closedFlow = (e) => {
  if (e.collection && e.collection.name === "users") {
    throw new BadRequestError("Ask your firm administrator for a password reset link.");
  }
  e.next();
};
onRecordRequestPasswordResetRequest(closedFlow);
onRecordRequestVerificationRequest(closedFlow);
onRecordRequestEmailChangeRequest(closedFlow);
