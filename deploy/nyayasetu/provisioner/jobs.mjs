// Which `ns` jobs the console may start, with arguments checked per command:
// a firm argument is a plain subdomain (never a path), versions are git
// commits, record ids are PocketBase ids, backups are that firm's S3 keys.
const SUB = /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/;
const sub = (s) => SUB.test(s) && !s.includes('--');
const VERSION = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,39}$/;
const RECORD = /^[a-z0-9]{15}$/;
const KEY = (firm) => new RegExp(`^s3://[a-z0-9.-]+/nyayasetu/${firm}/(nightly|manual|pre-upgrade)/${firm}-[0-9]{8}-[0-9]{6}-(nightly|manual|pre-upgrade)\\.zip$`);

const RULES = {
  provision: (a) => a.length >= 1 && a.length <= 3 && sub(a[0]) && (a[1] === undefined || VERSION.test(a[1])) && (a[2] === undefined || RECORD.test(a[2])),
  upgrade: (a) => a.length >= 1 && a.length <= 2 && sub(a[0]) && (a[1] === undefined || VERSION.test(a[1])),
  rollback: (a) => a.length === 1 && sub(a[0]),
  backup: (a) => a.length === 2 && (a[0] === 'all' || sub(a[0])) && ['nightly', 'manual', 'pre-upgrade'].includes(a[1]),
  restore: (a) => a.length === 2 && sub(a[0]) && KEY(a[0]).test(a[1]),
  suspend: (a) => a.length === 1 && sub(a[0]),
  resume: (a) => a.length === 1 && sub(a[0]),
  // Only the console's retry, and only for the firm its own record started.
  destroy: (a) => a.length === 3 && sub(a[0]) && a[1] === '--only-if' && RECORD.test(a[2]),
  status: (a) => a.length === 0 || (a.length === 1 && a[0] === '--json'),
  attach: (a) => a.length === 0,
  versions: (a) => a.length === 0,
};

export function allowed(cmd, args) {
  const rule = Object.prototype.hasOwnProperty.call(RULES, cmd) ? RULES[cmd] : null;
  return !!rule && Array.isArray(args) && args.every((x) => typeof x === 'string') && rule(args);
}
