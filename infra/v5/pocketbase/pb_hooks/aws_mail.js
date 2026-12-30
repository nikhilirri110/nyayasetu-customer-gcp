// Loaded inside the hook's JSVM. Send a signed, typed request, never a raw message.
module.exports = function (kind, email, value) {
  const url = $os.getenv("NS_MAIL_URL");
  const key = $os.getenv("NS_MAIL_KEY");
  const id = $os.getenv("NS_MAIL_FIRM");
  if (!/^https:\/\/[a-z0-9.-]+(:[0-9]{1,5})?\/api\/ns-aws-mail$/.test(url) ||
      !/^[0-9a-f]{64}$/.test(key) || !/^[a-z0-9]{15}$/.test(id))
    throw new Error("Invalid AWS mail configuration");
  const data = JSON.stringify([id, Date.now(), $security.randomString(32),
    kind, email, value, $os.getenv("APP_URL")]);
  let response;
  try {
    response = $http.send({url, method: "POST", timeout: 20,
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({id, data, sig: $security.hs256(data, key)})});
  } catch (_) {
    throw new Error("AWS mail relay unreachable");
  }
  if (response.statusCode !== 204) {
    console.log("[aws-mail] " + kind + " failed HTTP " + response.statusCode);
    return response.statusCode;
  }
  console.log("[aws-mail] " + kind + " accepted");
  return 204;
};
