// Pipe into the running firm app. Never pass the administrator password on the command line.
import { createHash, randomBytes } from 'node:crypto';
const [action,address] = process.argv.slice(2);
const email = (address || '').trim().toLowerCase();
const env = process.env;
if (!['check','resend'].includes(action) || !/^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,63}$/.test(email)
    || env.NS_ROLE !== 'instance' || !/^https:\/\/[a-z0-9-]+\.[0-9-]+\.sslip\.io$/.test(env.APP_URL || ''))
  throw Error("Run only inside the AWS firm app with check or resend and the admin email");
let token = '';
async function api(path,body,method=body?'POST':'GET') {
  const r=await fetch(env.OS_PB_URL+'/api/'+path,{method,redirect:'error',
    headers:{authorization:token,'content-type':'application/json'},
    body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(30000)});
  if (!r.ok) throw Error('PocketBase HTTP '+r.status+'. Check mail logs without printing private data.');
  return r.status===204?null:r.json();
}
token=(await api('collections/_superusers/auth-with-password',{
  identity:env.OS_PB_ADMIN_EMAIL,password:env.OS_PB_ADMIN_PASSWORD})).token;
const find=(collection,filter)=>api('collections/'+collection+'/records?perPage=2&filter='+encodeURIComponent(filter));
const users=await find('users','email = "'+email+'"');
if (users.totalItems) {
  console.log(users.items[0].disabled?'Account is disabled.':'Account exists. Request a code on the sign-in page.');
} else {
  const pending=await find('invites','email = "'+email+'" && kind = "invite" && role = "admin" && used = false && revoked = false');
  if(pending.totalItems!==1) throw Error('Expected exactly one pending admin invitation. Review the firm record.');
  const invite=pending.items[0];
  const firm=await api('collections/firms/records/'+invite.firm);
  if(firm.status!=='active') throw Error('The firm must be active.');
  if(action==='check') console.log('Admin invitation pending. No sign-in account yet.');
  else {
    // Rotate only the pending link. Do not change the recipient, account, role or seat count.
    const code=randomBytes(24).toString('base64url');
    const link=env.APP_URL+'/invite/'+code;
    await api('collections/invites/records/'+invite.id,{
      code_hash:createHash('sha256').update(code).digest('hex'),
      expires:new Date(Date.now()+7*86400000).toISOString()
    },'PATCH');
    await api('os/mail',{to:{address:invite.email},subject:'Your Nyaya Setu invitation',
      text:'Accept invitation: '+link,html:'<a href="'+link+'">Accept invitation</a>'});
    console.log('Replacement invitation accepted by mail service. Check inbox and spam.');
  }
}
