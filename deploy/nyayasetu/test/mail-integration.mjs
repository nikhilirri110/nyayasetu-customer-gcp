// PB_BIN=/absolute/path/to/pocketbase node deploy/nyayasetu/test/mail-integration.mjs
// Uses disposable databases, a loopback HTTPS reverse proxy and an SMTP sink.
import { createServer } from 'node:net';
import { createServer as https } from 'node:https';
import { spawn, execFileSync, execFile } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { once } from 'node:events';
import { createHmac, randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { mailSettings } from '../terraform-worker/aws-mail.mjs';

const bin = process.env.PB_BIN;
assert(bin && execFileSync(bin,['--version']).toString().includes('0.40.4'));
const dir = mkdtempSync(tmpdir()+'/aws-mail-');
const root = randomBytes(32).toString('hex'), id='abcd12345678901';
const site='https://demo.192-0-2-5.sslip.io', email='tester@example.com';
const password=randomBytes(18).toString('hex');
const messages=[], processes=[], servers=[];
const mac=(text,key)=>createHmac('sha256',key).update(text).digest('hex');
const derived = mailSettings(id,{NS_MAIL_ROOT:root,NS_MAIL_DOMAIN:'console.example.com'});
assert(!derived.includes(root));
const settings=Object.fromEntries(derived.trim().split('\n').map(s=>s.split('=')));
assert.throws(()=>mailSettings('bad',{}));
async function listen(server) {
  servers.push(server);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return server.address().port;
}
async function api(port,path,body,token,status=200,method='POST') {
  const response=await fetch('http://127.0.0.1:'+port+'/api/'+path,{
    method, headers:{'content-type':'application/json',authorization:token||''},
    body:JSON.stringify(body)});
  const data=await response.json().catch(()=>null);
  assert.equal(response.status,status,path+' '+response.status+' '+JSON.stringify(data?.data));
  return data;
}
async function start(port,extra) {
  const args=['--dir='+dir+'/'+port,'--hooksDir='+resolve('infra/v5/pocketbase/pb_hooks'),
    '--migrationsDir='+resolve('infra/v5/pocketbase/pb_migrations')];
  const env={PATH:process.env.PATH,SSL_CERT_FILE:dir+'/cert',NO_PROXY:'127.0.0.1',...extra};
  execFileSync(bin,['superuser','upsert','admin@example.com',password,...args],{env});
  const child=spawn(bin,['serve','--http=127.0.0.1:'+port,...args],{env,stdio:'inherit'});
  processes.push(child);
  for(let i=0;i<800;i++){
    assert.equal(child.exitCode,null);
    if(await fetch('http://127.0.0.1:'+port+'/api/health').then(r=>r.ok).catch(()=>false)) break;
    await sleep(50);
  }
  return (await api(port,'collections/_superusers/auth-with-password',{identity:'admin@example.com',password})).token;
}
try {
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost',
    '-addext','subjectAltName=IP:127.0.0.1','-keyout',dir+'/key','-out',dir+'/cert'],{stdio:'ignore'});
  const smtp=await listen(createServer(s=>{
    let buf='', data=false, msg='';
    s.write('220 localhost ESMTP\r\n');
    s.on('data',chunk=>{
      buf+=chunk;
      while(buf.includes('\r\n')){
        const line=buf.slice(0,buf.indexOf('\r\n')); buf=buf.slice(line.length+2);
        if(data && line!=='.'){msg+=line+'\n';continue;}
        if(data){messages.push(msg);msg='';data=false;}
        if(line==='DATA'){data=true;s.write('354 ready\r\n');}
        else if(line==='QUIT')s.end('221 bye\r\n');
        else s.write('250 OK\r\n');
      }
    });
  }));
  const ports=[];
  for(let i=0;i<2;i++){const srv=createServer();ports.push(await listen(srv));srv.close();}
  const [central,firm]=ports;
  const admin=await start(central,{NS_MAIL_ROOT:root,SMTP_HOST:'127.0.0.1',SMTP_PORT:String(smtp),
    SMTP_SENDER_ADDRESS:'sender@example.com',APP_URL:'https://console.example.com'});
  const registry='collections/ns_firms/records';
  await api(central,registry,{id,sub:'demo',name:'Demo',status:'provisioning',deployment_status:'provisioning',
    cloud_provider:'aws',deployment_type:'type3',admin_email:email},admin);
  let last;
  const port=await listen(https({key:readFileSync(dir+'/key'),cert:readFileSync(dir+'/cert')},async(req,res)=>{
    let body='';for await(const chunk of req) body+=chunk;
    last=JSON.parse(body);
    const r=await fetch('http://127.0.0.1:'+central+req.url,{method:'POST',body,
      headers:{'content-type':'application/json','X-Real-IP':'192.0.2.5'}});
    res.writeHead(r.status);res.end();
  }));
  const superuser=await start(firm,{...settings,APP_URL:site,NS_MAIL_URL:'https://127.0.0.1:'+port+'/api/ns-aws-mail'});
  const link=site+'/invite/'+'a'.repeat(32);
  await api(firm,'os/mail',{to:{address:email},subject:'Invite',text:'Accept invitation: '+link+'\n',html:'<b>invite</b>'},superuser,204);
  assert(messages[0].replace(/=\n/g,'').includes(link));
  console.log('PASS invitation via relay');
  await api(central,registry+'/'+id,{status:'active',deployment_status:'active',external_ip:'192.0.2.5',firm_url:site},admin,200,'PATCH');
  const local=await api(firm,'collections/firms/records',{name:'Demo',slug:'demo',status:'active'},superuser);
  await api(firm,'collections/invites/records',{firm:local.id,email,kind:'invite',role:'admin',
    code_hash:'0'.repeat(64),expires:new Date(Date.now()+3600000).toISOString()},superuser);
  const recover=async action=>(await promisify(execFile)(process.execPath,
    ['deploy/nyayasetu/recover-invite.mjs',action,email],{env:{OS_PB_URL:'http://127.0.0.1:'+firm,
      NS_ROLE:'instance',APP_URL:site,OS_PB_ADMIN_EMAIL:'admin@example.com',OS_PB_ADMIN_PASSWORD:password}})).stdout;
  assert.match(await recover('check'),/pending/);
  assert.match(await recover('resend'),/accepted/);
  assert.equal(messages.length,2);
  console.log('PASS existing firm invitation recovery');
  await api(firm,'collections/users/records',{email,password,passwordConfirm:password,name:'Tester'},superuser);
  const {otpId}=await api(firm,'collections/users/request-otp',{email});
  for(let i=0;i<80 && messages.length<3;i++)await sleep(50);
  assert.equal(messages.length,3);
  assert.match(await recover('resend'),/Account exists/);
  const code=messages[2].match(/is (\d{6})/)[1];
  assert((await api(firm,'collections/users/auth-with-otp',{otpId,password:code})).token);
  console.log('PASS native OTP and sign-in');
  const relay='ns-aws-mail';
  await api(central,relay,last,null,429);
  await api(central,relay,{...last,sig:'0'.repeat(64)},null,403);
  const send=(status,changes={})=>{
    const fields=JSON.parse(last.data);
    fields[2]=randomBytes(16).toString('hex');
    const data=JSON.stringify(Object.assign(fields,changes));
    return api(central,relay,{id,data,sig:mac(data,settings.NS_MAIL_KEY)},null,status);
  };
  await send(400,{1:Date.now()-300000});
  await send(403,{6:'https://example.org'});
  await send(400,{5:'bad'});
  await api(central,'collections/email_suppressions/records',{email:'blocked@example.com',reason:'bounce'},admin);
  await send(409,{4:'blocked@example.com'});
  for(let i=0;i<3;i++)await send(204);
  await send(429);
  await api(central,registry+'/'+id,{status:'suspended'},admin,200,'PATCH');
  await send(403);
  assert.equal(messages.length,6);
  console.log('PASS replay, signature, expiry, URL, template, suppression, rate and suspension checks');
} finally {
  for(const child of processes)if(child.exitCode===null){child.kill();await once(child,'exit');}
  for(const server of servers)server.close();
  rmSync(dir,{recursive:true,force:true});
}
