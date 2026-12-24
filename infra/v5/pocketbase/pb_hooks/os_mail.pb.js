/// <reference path="../pb_data/types.d.ts" />
// POST /api/os/mail {to: {address, name}, subject, html, text}
// Superuser only: the app (lib/os/mailer.ts) sends its own account emails
// (invitations, reset links) through the deployment's SMTP settings.
//   503 mail is not set up (SMTP_HOST unset), 409 the address is suppressed
//   (hard bounce or complaint), 204 sent.

routerAdd("POST", "/api/os/mail", (e) => {
  const body = e.requestInfo().body || {};
  const to = body.to || {};
  const address = String(to.address || "").trim();
  const subject = String(body.subject || "").trim();
  if (!address || address.indexOf("@") < 1 || address.length > 320) throw new BadRequestError("Invalid recipient.");
  if (!subject || subject.length > 300) throw new BadRequestError("Invalid subject.");
  const html = String(body.html || "");
  const text = String(body.text || "");
  if (!html || html.length > 200000 || text.length > 50000) throw new BadRequestError("Invalid body.");

  const s = e.app.settings();
  if (e.app.findRecordsByFilter("email_suppressions", "email = {:email}", "", 1, 0,
      {email:address.toLowerCase()}).length) return e.noContent(409);
  if ($os.getenv("NS_MAIL_URL")) {
    const link = text.match(/^(?:Accept invitation|Set a new password): (https:\/\/[a-z0-9.-]+)\/invite\/([A-Za-z0-9_-]{32})$/m);
    if (link && link[1] === $os.getenv("APP_URL")) {
      const status = require(__hooks + "/aws_mail.js")("account", address, link[2]);
      return e.noContent(status === 204 || status === 409 ? status : 502);
    }
  }
  if (!s.smtp.enabled || !s.meta.senderAddress) return e.json(503, { message: "Email is not set up on this server." });
  const message = new MailerMessage({
    from: { address: s.meta.senderAddress, name: s.meta.senderName },
    to: [{ address: address, name: String(to.name || "").slice(0, 200) }],
    subject: subject,
    html: html,
    text: text,
  });
  e.app.newMailClient().send(message);
  console.log("[mail] sent");
  return e.noContent(204);
}, $apis.requireSuperuserAuth());
