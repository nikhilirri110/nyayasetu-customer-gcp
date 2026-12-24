/// <reference path="../pb_data/types.d.ts" />
// Only firm machines get a derived key. Leave native OTP delivery alone elsewhere.
onMailerRecordOTPSend((e) => {
  if (!$os.getenv("NS_MAIL_URL")) return e.next();
  const send = require(__hooks + "/aws_mail.js");
  if (send("otp", e.record.email(), String(e.meta.password)) !== 204)
    throw new Error("Sign-in mail was not accepted");
}, "users");

// Only the console has the root. No templates, free-form subjects or arbitrary URLs
// from a customer VM are passed to SMTP.
onBootstrap((e) => {
  e.next();
  if (!$os.getenv("NS_MAIL_ROOT")) return;
  e.app.db().newQuery("CREATE TABLE IF NOT EXISTS ns_mail_receipts (nonce TEXT PRIMARY KEY, firm TEXT, recipient TEXT, sent INTEGER)").execute();
  e.app.db().newQuery("CREATE INDEX IF NOT EXISTS ns_mail_time ON ns_mail_receipts(sent)").execute();
});

routerAdd("POST", "/api/ns-aws-mail", (e) => {
  const root = $os.getenv("NS_MAIL_ROOT");
  if (!/^[a-f0-9]{64}$/.test(root)) return e.noContent(404);
  const b = e.requestInfo().body || {};
  if (typeof b.id !== "string" || !/^[a-z0-9]{15}$/.test(b.id) ||
      typeof b.data !== "string" || b.data.length > 1500 ||
      typeof b.sig !== "string" || !/^[a-f0-9]{64}$/.test(b.sig)) return e.noContent(400);
  const key = $security.hs256("aws-mail-v1:" + b.id, root);
  if (!$security.equal($security.hs256(b.data, key), b.sig)) return e.noContent(403);
  const a = JSON.parse(b.data);
  if (!Array.isArray(a) || a.length !== 7 || a[0] !== b.id || !Number.isSafeInteger(a[1]) ||
      Math.abs(Date.now() - a[1]) > 120000 || !a.slice(2).every(x => typeof x === "string") ||
      !/^[a-zA-Z0-9]{32}$/.test(a[2])) return e.noContent(400);
  const kind = a[3], email = a[4].toLowerCase(), token = a[5], site = a[6];
  if (email.length > 254 || !/^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,63}$/.test(email) ||
      !(kind === "otp" ? /^[0-9]{6}$/.test(token) :
        kind === "account" && /^[A-Za-z0-9_-]{32}$/.test(token))) return e.noContent(400);
  const f = e.app.findRecordById("ns_firms", b.id);
  const sub = f.getString("sub");
  if (f.getString("cloud_provider") !== "aws" || f.getString("deployment_type") !== "type3" ||
      !/^[a-z][a-z0-9-]{1,30}[a-z0-9]$/.test(sub)) return e.noContent(403);
  const status = f.getString("deployment_status");
  if (status === "provisioning" && f.getString("status") === "provisioning") {
    // Terraform records the EIP after readiness. During bootstrap only the
    // registered admin may receive an invite at the requesting VM's own site.
    const ip = e.request.header.get("X-Real-Ip");
    if (kind !== "account" || email !== f.getString("admin_email").toLowerCase() ||
        !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip) ||
        site !== "https://" + sub + "." + ip.replace(/\./g, "-") + ".sslip.io") return e.noContent(403);
  } else if (status !== "active" || f.getString("status") !== "active" ||
      site !== f.getString("firm_url") || site !== "https://" + sub + "." +
      f.getString("external_ip").replace(/\./g, "-") + ".sslip.io") return e.noContent(403);

  const s = e.app.settings();
  if (!s.smtp.enabled || !s.meta.senderAddress) return e.noContent(503);
  if (e.app.findRecordsByFilter("email_suppressions", "email = {:email}", "", 1, 0, {email}).length)
    return e.noContent(409);
  // Atomic reservation, including replay protection. Never persist a code or link.
  const db = e.app.db(), now = Date.now();
  db.newQuery("DELETE FROM ns_mail_receipts WHERE sent < {:cutoff}").bind({cutoff:now-3600000}).execute();
  const result = db.newQuery(
    "INSERT OR IGNORE INTO ns_mail_receipts SELECT {:nonce}, {:firm}, {:recipient}, {:now} " +
    "WHERE (SELECT count(*) FROM ns_mail_receipts WHERE firm={:firm}) < 60 " +
    "AND (SELECT count(*) FROM ns_mail_receipts WHERE recipient={:recipient} AND sent > {:since}) < 6 " +
    "AND (SELECT count(*) FROM ns_mail_receipts) < 300"
  ).bind({nonce:b.id + ":" + a[2], firm:b.id, recipient:$security.hs256(email,root), now, since:now-900000}).execute();
  if (result.rowsAffected() !== 1) return e.noContent(429);
  const otp = kind === "otp";
  const text = otp ? "Your sign-in code for " + sub + " is " + token + ". It expires in 10 minutes."
    : "Open your one-time Nyaya Setu account link for " + sub + ":\n" + site + "/invite/" + token;
  try {
    e.app.newMailClient().send(new MailerMessage({
      from:{address:s.meta.senderAddress, name:s.meta.senderName}, to:[{address:email}],
      subject:otp ? "Your Nyaya Setu sign-in code" : "Your Nyaya Setu account link",
      text:text + "\n\nIf you did not expect this email, ignore it."
    }));
  } catch (_) {
    console.log("[aws-mail] SMTP delivery failed");
    return e.noContent(502);
  }
  return e.noContent(204);
}, $apis.bodyLimit(4096));
