/// <reference path="../pb_data/types.d.ts" />
// Sign in with a code sent by email (PocketBase OTP), so people do not need to
// remember a password. Passwords keep working as the second way in. A code is
// 6 digits and lasts 10 minutes. PocketBase blocks repeated wrong guesses;
// auth_codes.pb.js caps how often one address can ask for codes. A code sign-in also marks the
// email as verified. The email matches the account emails (lib/os/account-email.ts).

const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";

const BODY = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>Your CouncilGPT sign-in code</title></head>
<body style="margin:0;padding:0;background:#f4f4f4;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">Your sign-in code is {OTP}. It expires in 10 minutes.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f4f4;">
<tr><td align="center" style="padding:40px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
<tr><td style="padding:0 4px 20px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="width:32px;vertical-align:middle;"><img src="{APP_URL}/brand/councilgpt-black-128.png" width="32" height="32" alt="" style="display:block;width:32px;height:32px;border:0;"></td>
<td style="padding-left:10px;vertical-align:middle;font-family:${SERIF};font-size:21px;color:#111111;letter-spacing:-0.2px;">CouncilGPT</td>
</tr></table>
</td></tr>
<tr><td style="background:#ffffff;border:1px solid #e4e4e4;border-radius:12px;padding:36px 36px 28px;">
<h1 style="margin:0 0 20px;font-family:${SERIF};font-weight:normal;font-size:26px;line-height:32px;color:#111111;">Your sign-in code</h1>
<p style="margin:0 0 16px;font-family:${SANS};font-size:15px;line-height:24px;color:#111111;">Enter this code on the CouncilGPT sign-in page:</p>
<p style="margin:8px 0 24px;font-family:${SANS};font-size:34px;line-height:40px;font-weight:600;letter-spacing:8px;color:#111111;">{OTP}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f6f6f6;border:1px solid #e4e4e4;border-radius:8px;"><tr><td style="padding:14px 16px;font-family:${SANS};font-size:13px;line-height:20px;color:#666666;">The code works once and expires in 10 minutes. If you did not try to sign in, you can ignore this email. Nobody can sign in without the code.</td></tr></table>
</td></tr>
<tr><td style="padding:20px 8px 0;font-family:${SANS};font-size:12px;line-height:18px;color:#666666;text-align:center;">
CouncilGPT, matter execution for lawyers.<br>You received this email because someone asked to sign in to your account. Replies to this address are not read.
</td></tr>
</table>
</td></tr>
</table>
</body></html>`;

migrate((app) => {
  const users = app.findCollectionByNameOrId('users');
  users.otp.enabled = true;
  users.otp.length = 6;
  users.otp.duration = 600;
  users.otp.emailTemplate.subject = 'Your CouncilGPT sign-in code: {OTP}';
  users.otp.emailTemplate.body = BODY;
  // One factor is enough: the code or the password, never both in a row.
  users.mfa.enabled = false;
  users.passwordAuth.enabled = true;
  app.save(users);
  // Accounts are only made by the app (createRule is null): from an emailed
  // invitation, a firm admin or the platform owner. Count them as verified, or
  // PocketBase resets the password on the first code sign-in (its guard against
  // someone registering another person's address), and the password way in
  // would stop working. auth_codes.pb.js does the same for new accounts.
  app.db().newQuery('UPDATE users SET verified = 1 WHERE verified = 0').execute();
}, (app) => {
  const users = app.findCollectionByNameOrId('users');
  users.otp.enabled = false;
  app.save(users);
});
