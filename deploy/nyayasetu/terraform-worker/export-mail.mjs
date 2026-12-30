// Run inside the worker and pipe to the verified firm's installer over SSH.
import { PocketBaseClient } from './pocketbase.mjs';
import { workerConfig } from './config.mjs';
import { mailSettings } from './aws-mail.mjs';

const [sub, ip] = process.argv.slice(2);
if (process.stdout.isTTY || !/^[a-z][a-z0-9-]{1,30}[a-z0-9]$/.test(sub || '') ||
    !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip || '')) throw Error('Use a private pipe and supply SUB and public IPv4');
const c=workerConfig();
const pb=new PocketBaseClient({baseUrl:c.pbUrl,email:c.pbEmail,password:c.pbPassword});
const result=await pb.request('/api/collections/ns_firms/records?filter='+encodeURIComponent('sub = "' + sub + '"'));
const f=result.items?.[0];
const domain=sub+'.'+ip.replaceAll('.','-')+'.sslip.io';
if (result.totalItems!==1 || f?.cloud_provider!=='aws' || f.deployment_type!=='type3' ||
    f.status!=='active' || f.deployment_status!=='active' || f.external_ip!==ip ||
    f.firm_url!=='https://'+domain) throw Error('Expected a single matching active AWS firm');
process.stdout.write('DOMAIN='+domain+'\n'+mailSettings(f.id));
