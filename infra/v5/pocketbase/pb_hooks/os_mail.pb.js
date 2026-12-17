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
  if (!s.smtp.enabled || !s.meta.senderAddress) return e.json(503, { message: "Email is not set up on this server." });
  try {
    e.app.findFirstRecordByData("email_suppressions", "email", address.toLowerCase());
    return e.json(409, { message: "This address bounced or complained before, so it is not emailed." });
  } catch (_) {
    // not suppressed
  }

  const message = new MailerMessage({
    from: { address: s.meta.senderAddress, name: s.meta.senderName },
    to: [{ address: address, name: String(to.name || "").slice(0, 200) }],
    subject: subject,
    html: html,
    text: text,
  });
  e.app.newMailClient().send(message);
  console.log("[mail] sent \"" + subject + "\" to " + address);
  return e.noContent(204);
}, $apis.requireSuperuserAuth());
