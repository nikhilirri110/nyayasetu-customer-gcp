/// <reference path="../pb_data/types.d.ts" />
// POST /api/os/mail {to: {address, name}, subject, html, text, attachment?}
// Superuser only: the app (lib/os/mailer.ts) sends its own account emails
// (invitations, reset links) through the deployment's SMTP settings.
//   503 mail is not set up (SMTP_HOST unset), 409 the address is suppressed
//   (hard bounce or complaint), 204 sent.

const osMailHandler = (e) => {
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

  // A bounded, in-memory generated Word document only. Never read a caller's
  // path or URL and never change the existing behavior for ordinary emails.
  const attachment = body.attachment;
  if (e.request.url.path === "/api/os/mail/setup-guide" && !attachment) throw new BadRequestError("Setup document required.");
  let reader = null;
  try {
    const props = {
      from: { address: s.meta.senderAddress, name: s.meta.senderName },
      to: [{ address: address, name: String(to.name || "").slice(0, 200) }],
      subject: subject,
      html: html,
      text: text,
    };
    if (attachment !== undefined && attachment !== null) {
      const filename = attachment.filename;
      const bytes = attachment.bytes;
      if (typeof filename !== "string" || !/^nyayasetu-gcp-setup-[a-z][a-z0-9-]{1,30}[a-z0-9]\.docx$/.test(filename) ||
          !Array.isArray(bytes) || bytes.length < 4 || bytes.length > 262144 ||
          bytes[0] !== 80 || bytes[1] !== 75 || bytes[2] !== 3 || bytes[3] !== 4 ||
          bytes.some(b => !Number.isInteger(b) || b < 0 || b > 255)) {
        throw new BadRequestError("Invalid setup document.");
      }
      reader = $filesystem.fileFromBytes(bytes, filename).reader.open();
      props.attachments = { [filename]: reader };
    }
    e.app.newMailClient().send(new MailerMessage(props));
  } finally {
    if (reader) reader.close();
  }
  console.log("[mail] sent \"" + subject + "\" to " + address);
  return e.noContent(204);
};
routerAdd("POST", "/api/os/mail", osMailHandler, $apis.requireSuperuserAuth());
routerAdd("POST", "/api/os/mail/setup-guide", osMailHandler, $apis.requireSuperuserAuth());
