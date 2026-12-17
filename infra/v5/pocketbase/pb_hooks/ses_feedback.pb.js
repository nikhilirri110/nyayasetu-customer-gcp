/// <reference path="../pb_data/types.d.ts" />
// Bounce and complaint handling for email sent through Amazon SES.
//
// SES publishes feedback for the sending domain to an SNS topic, and the topic
// posts it here over HTTPS:
//   POST /api/ses/feedback?token=<SES_FEEDBACK_TOKEN>
// (public URL https://<DOMAIN>/pb/api/ses/feedback?token=...). A hard bounce or
// a complaint adds the address to email_suppressions, and onMailerSend below
// drops suppressed recipients so PocketBase never emails them again. Transient
// bounces (mailbox full, greylisting) are only logged.
//
// Both SES_FEEDBACK_TOKEN and SES_FEEDBACK_TOPIC_ARN must be set, otherwise the
// route answers 404. Messages from any other topic are refused.

routerAdd("POST", "/api/ses/feedback", (e) => {
  const token = $os.getenv("SES_FEEDBACK_TOKEN");
  const topicArn = $os.getenv("SES_FEEDBACK_TOPIC_ARN");
  if (!token || !topicArn) throw new NotFoundError();
  if (!$security.equal(e.request.url.query().get("token"), token)) throw new ForbiddenError();

  let msg;
  try {
    msg = JSON.parse(readerToString(e.request.body, 256 * 1024));
  } catch (_) {
    throw new BadRequestError("Invalid body.");
  }
  if (!msg || msg.TopicArn !== topicArn) throw new ForbiddenError();

  if (msg.Type === "SubscriptionConfirmation") {
    // Confirm only through this topic's own regional SNS endpoint.
    const region = topicArn.split(":")[3];
    const url = String(msg.SubscribeURL || "");
    if (url.indexOf("https://sns." + region + ".amazonaws.com/") !== 0) throw new BadRequestError("Unexpected SubscribeURL.");
    const res = $http.send({ url: url, method: "GET", timeout: 15 });
    console.log("[ses] subscription confirmation for " + topicArn + ": HTTP " + res.statusCode);
    return e.noContent(204);
  }
  if (msg.Type !== "Notification") return e.noContent(204);

  let n;
  try {
    n = JSON.parse(msg.Message);
  } catch (_) {
    return e.noContent(204);
  }
  const type = n.notificationType || n.eventType;
  let reason = "";
  let recipients = [];
  let detail = "";
  if (type === "Bounce" && n.bounce) {
    recipients = n.bounce.bouncedRecipients || [];
    if (n.bounce.bounceType !== "Permanent") {
      console.log("[ses] transient bounce (" + n.bounce.bounceSubType + ") for " + recipients.length + " recipient(s), not suppressed");
      return e.noContent(204);
    }
    reason = "bounce";
    detail = n.bounce.bounceSubType || "";
  } else if (type === "Complaint" && n.complaint) {
    recipients = n.complaint.complainedRecipients || [];
    reason = "complaint";
    detail = n.complaint.complaintFeedbackType || "";
  } else {
    return e.noContent(204);
  }

  const col = e.app.findCollectionByNameOrId("email_suppressions");
  for (const r of recipients) {
    const email = String(r.emailAddress || "").trim().toLowerCase();
    if (!email) continue;
    const text = (detail + (r.diagnosticCode ? ": " + r.diagnosticCode : "")).slice(0, 1000);
    let rec;
    try {
      rec = e.app.findFirstRecordByData("email_suppressions", "email", email);
    } catch (_) {
      rec = new Record(col);
      rec.set("email", email);
      rec.set("events", 0);
    }
    // A complaint outranks a bounce; never downgrade it.
    if (rec.get("reason") !== "complaint") rec.set("reason", reason);
    rec.set("detail", text);
    rec.set("events", (rec.get("events") || 0) + 1);
    e.app.save(rec);
    console.log("[ses] suppressed " + email + " (" + reason + (detail ? ", " + detail : "") + ")");
  }
  return e.noContent(204);
});

// Drop suppressed recipients from every outgoing email. If nobody is left,
// the message is not sent.
onMailerSend((e) => {
  const m = e.message;
  if (!m) return e.next();
  const blocked = (addr) => {
    const email = String(addr || "").trim().toLowerCase();
    if (!email) return false;
    try {
      e.app.findFirstRecordByData("email_suppressions", "email", email);
      return true;
    } catch (_) {
      return false;
    }
  };
  const keep = (list) => (list || []).filter((a) => {
    if (!blocked(a.address)) return true;
    console.log("[ses] not emailing suppressed address " + a.address);
    return false;
  });
  m.to = keep(m.to);
  m.cc = keep(m.cc);
  m.bcc = keep(m.bcc);
  if (m.to.length + m.cc.length + m.bcc.length === 0) return;
  e.next();
});
