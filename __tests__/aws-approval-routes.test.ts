import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { GET } from '../app/api/aws/authorize/route';
import { POST } from '../app/api/console/type3/aws-approval/route';
import { createHmac } from 'node:crypto';
import { POST as UPLOAD_ENV } from '../app/api/console/type3/customer-env/route';
import { GET as GET_CONFIG } from '../app/api/console/type3/verify-aws/route';

const mocks = vi.hoisted(() => ({
  admin: vi.fn(), send: vi.fn(), verify: vi.fn(),
  db: { create:vi.fn(), update:vi.fn(), getFirstListItem:vi.fn(), getList:vi.fn(), delete:vi.fn() },
}));
vi.mock('@/app/api/console/_auth', () => ({requireConsoleAdmin:mocks.admin}));
vi.mock('@/lib/os/console', () => ({requireConsole:vi.fn()}));
vi.mock('@/lib/os/type3-aws', () => ({verifyAws:mocks.verify}));
vi.mock('@/lib/os/server', () => ({
  adminPb: async () => ({collection:()=>mocks.db,send:mocks.send}), handle:(f:unknown)=>f,
  HttpError: class extends Error { constructor(public status:number,message:string) { super(message); } },
}));
const data = { name:'Case & Co', sub:'caseco', email:'admin@example.com', region:'us-east-2',
  accountId:'123456789012', disk:50, machineType:'m7i-flex.large' };
const post = (body: unknown) => POST(new Request('https://example.com', {method:'POST',body:JSON.stringify(body)}));
beforeEach(() => {
  vi.resetAllMocks();
  for(const [key,value] of Object.entries({APP_URL:'https://example.com',TYPE3_AWS_GOOGLE_SUBJECT:'1'.repeat(21),
    TYPE3_AWS_AI_POOL:'projects/1234567/locations/global/workloadIdentityPools/ns-managed-aws',
    TYPE3_AWS_AI_EMAIL:'ns-aws-runtime@example-project.iam.gserviceaccount.com',TYPE3_AWS_TEMPLATE_URL:''})) vi.stubEnv(key,value);
  mocks.db.create.mockImplementation(async record => ({...record,id:'row'}));
});
afterEach(()=>vi.unstubAllEnvs());

it('emails a single opaque link, renders a safe template, and confirms only after the worker connects',async () => {
  const response = await (await post(data)).json();
  const {approval} = response;
  expect(response.sent).toBe(true);
  const saved = mocks.db.create.mock.calls[0][0];
  expect(mocks.send).toHaveBeenCalledWith('/api/os/mail', {method:'POST',body:expect.objectContaining({to:{address:data.email}})});
  const message = mocks.send.mock.calls[0][1].body;
  const link = message.text.split('\n').find((s:string)=>s.startsWith('https:'));
  expect(message.html).toContain('Case &amp; Co');
  expect(message.html).toContain('Review AWS authorization request');
  expect(JSON.stringify(response)).not.toContain(new URL(link).searchParams.get('token'));
  expect(JSON.stringify(saved)).not.toContain(new URL(link).searchParams.get('token'));
  mocks.db.getFirstListItem.mockResolvedValue({...saved,id:'row'});
  const page = await GET(new Request(link));
  expect(await page.text()).toContain('Case &amp; Co');
  expect(page.headers.get('referrer-policy')).toBe('no-referrer');
  const yaml = await (await GET(new Request(link+'&download=1'))).text();
  expect(yaml).toContain('Default: "'+approval+'"');
  expect(yaml).toContain('Default: "123456789012"');
  expect(mocks.db.update).not.toHaveBeenCalled();
  mocks.verify.mockResolvedValueOnce({networks:[{vpcId:'vpc-12345678',subnetId:'subnet-12345678'}]}).mockResolvedValueOnce({ok:true});
  const result = await (await post({check:true,approval})).json();
  expect(result.target.roleArn).toContain('NyayaSetuDirect-'+approval);
  expect(mocks.db.update).toHaveBeenCalledWith('row',{connected:true});
});
it('creates an approval-bound manual template without SMTP or email, and requires worker access before upload', async () => {
  const {email: _email, ...details} = data;
  const manual = {...details, manual:true};
  vi.stubEnv('SMTP_HOST', '');
  vi.stubEnv('SMTP_SENDER_ADDRESS', '');
  mocks.send.mockRejectedValue(new Error('SMTP must never be called for manual authorization'));
  const response = await post(manual);
  const result = await response.json();
  expect(result).toMatchObject({manual:true,approval:expect.stringMatching(/^[a-f0-9]{24}$/),reviewUrl:expect.stringMatching(/^https:\/\/example.com\/api\/aws\/authorize\?token=[a-f0-9]{64}$/)});
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(result.sent).toBeUndefined();
  expect(mocks.send).not.toHaveBeenCalled();
  const record = mocks.db.create.mock.calls[0][0];
  expect(record.details).toEqual(manual);
  expect(record.connected).toBeUndefined();
  const token = new URL(result.reviewUrl).searchParams.get('token');
  expect(JSON.stringify(record)).not.toContain(token);
  mocks.db.getFirstListItem.mockResolvedValue({...record,id:'row',connected:false,env_uploaded:false});
  const page = await GET(new Request(result.reviewUrl));
  expect(page.status).toBe(200);
  expect(await page.text()).toContain('Review access for Case &amp; Co');
  const template = await GET(new Request(result.reviewUrl + '&download=1'));
  expect(template.headers.get('content-disposition')).toContain('nyayasetu-aws-direct.yaml');
  const yaml = await template.text();
  expect(yaml).toContain('Default: "'+result.approval+'"');
  expect(yaml).toContain('Default: "'+data.accountId+'"');
  expect(yaml).toContain('Default: "'+data.region+'"');
  expect(mocks.db.update).not.toHaveBeenCalled();
  mocks.verify.mockRejectedValueOnce(new Error('Not connected'));
  await expect(post({check:true,approval:result.approval})).rejects.toThrow('Not connected');
  expect(mocks.db.update).not.toHaveBeenCalled();
  mocks.verify.mockResolvedValueOnce({networks:[{vpcId:'vpc-12345678',subnetId:'subnet-12345678'}]}).mockResolvedValueOnce({ok:true});
  const verified = await (await post({check:true,approval:result.approval})).json();
  expect(verified.target).toMatchObject({accountId:data.accountId,region:data.region,externalId:result.approval,roleArn:'arn:aws:iam::'+data.accountId+':role/NyayaSetuDirect-'+result.approval});
  expect(mocks.db.update).toHaveBeenCalledWith('row',{connected:true});
  // The existing direct upload route also accepts the manual approval, but not before verification.
  const upload = () => UPLOAD_ENV(new Request('https://example.com', {method:'POST',body:JSON.stringify({cloud:'aws',id:data.accountId,approval:result.approval,data:Buffer.from('KEY=synthetic').toString('base64')})}));
  vi.stubEnv('TYPE3_WORKER_KEY','unit-test-signing-key-not-a-real-secret');
  vi.stubEnv('TYPE3_WORKER_URL','http://worker.example');
  const fetchWorker=vi.fn().mockResolvedValue(new Response(JSON.stringify({ok:true})));
  vi.stubGlobal('fetch',fetchWorker);
  try {
    await expect(upload()).rejects.toMatchObject({status:409});
    expect(fetchWorker).not.toHaveBeenCalled();
    mocks.db.getFirstListItem.mockResolvedValue({...record,id:'row',connected:true,env_uploaded:false});
    mocks.db.getList.mockResolvedValue({totalItems:0});
    mocks.db.update.mockResolvedValue({env_uploaded:true});
    expect(await (await upload()).json()).toEqual({ok:true});
    expect(String(fetchWorker.mock.calls[0][0])).toBe('http://worker.example/customer-env/aws-direct');
    expect(JSON.parse(fetchWorker.mock.calls[0][1].body)).toMatchObject({target:{accountId:data.accountId,region:data.region,externalId:result.approval}});
  } finally { vi.unstubAllGlobals(); }
});

it('rejects ambiguous manual requests and requires the actual worker identity', async () => {
  const {email: _email, ...details} = data;
  await expect(post({...details,manual:false})).rejects.toMatchObject({status:400});
  await expect(post({...data,manual:true})).rejects.toMatchObject({status:400});
  mocks.admin.mockRejectedValueOnce(new Error('denied'));
  await expect(post({...details,manual:true})).rejects.toThrow('denied');
  vi.stubEnv('TYPE3_AWS_GOOGLE_SUBJECT','');
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('metadata unavailable')));
  try { await expect(post({...details,manual:true})).rejects.toThrow('GCE worker identity'); } finally { vi.unstubAllGlobals(); }
  expect(mocks.db.create).not.toHaveBeenCalled();
  expect(mocks.send).not.toHaveBeenCalled();
});

it('rejects unauthenticated send attempts and invalid or expired public links',async () => {
  mocks.admin.mockRejectedValueOnce(new Error('denied'));
  await expect(post(data)).rejects.toThrow('denied');
  expect(mocks.send).not.toHaveBeenCalled();
  expect((await GET(new Request('https://example.com?token=bad'))).status).toBe(410);
  mocks.db.getFirstListItem.mockResolvedValue({expires:new Date(0).toISOString()});
  expect((await GET(new Request('https://example.com?token='+'a'.repeat(64)))).status).toBe(410);
});
it('removes failed mail requests and never forwards SMTP errors',async () => {
  mocks.send.mockRejectedValue({status:502,message:'Generic failure'});
  await expect(post(data)).rejects.toThrow('Could not deliver');
  expect(mocks.db.delete).toHaveBeenCalledWith('row');
});

it('reports missing direct approval configuration without disclosing values or persisting an invitation', async () => {
  vi.stubEnv('TYPE3_AWS_AI_POOL', '');
  vi.stubEnv('TYPE3_AWS_AI_EMAIL', '');
  vi.stubEnv('TYPE3_AWS_GOOGLE_SUBJECT', 'invalid-private-subject');
  const response = await GET_CONFIG(new Request('https://example.com'));
  const status = await response.json();
  expect(status.managed).toBe(false);
  expect(status.invitationIssues).toEqual(['TYPE3_AWS_GOOGLE_SUBJECT']);
  expect(JSON.stringify(status)).not.toContain('invalid-private-subject');
  expect(response.headers.get('cache-control')).toBe('no-store');
  await expect(post(data)).rejects.toThrow('TYPE3_AWS_GOOGLE_SUBJECT');
  expect(mocks.db.create).not.toHaveBeenCalled();
  expect(mocks.send).not.toHaveBeenCalled();
});

it('reports ready settings only to authenticated console admins', async () => {
  const response = await GET_CONFIG(new Request('https://example.com'));
  expect(await response.json()).toMatchObject({managed:true,invitationIssues:[]});
  mocks.admin.mockRejectedValueOnce(new Error('denied'));
  await expect(GET_CONFIG(new Request('https://example.com'))).rejects.toThrow('denied');
});

it('uses PocketBase SMTP and respects suppression without retaining a failed request', async () => {
  for (const [status, message] of [[503,'Console email is not configured'],[409,'email address is suppressed']] as const) {
    mocks.send.mockRejectedValueOnce({status});
    await expect(post(data)).rejects.toThrow(message);
    expect(mocks.db.delete).toHaveBeenCalledWith('row');
  }
  expect(mocks.db.update).not.toHaveBeenCalled();
});


it('binds direct uploads to a server-side connected invitation and signs the dedicated worker endpoint', async () => {
  const approval = 'a'.repeat(24), key = 'unit-test-signing-key-not-a-real-secret';
  vi.stubEnv('TYPE3_WORKER_KEY', key);
  vi.stubEnv('TYPE3_WORKER_URL', 'http://worker.example');
  const payload = { cloud: 'aws', id: data.accountId, approval, data: Buffer.from('KEY=customer-value').toString('base64') };
  const fetchWorker = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true })));
  vi.stubGlobal('fetch', fetchWorker);
  const upload = (body: unknown) => UPLOAD_ENV(new Request('https://example.com', { method: 'POST', body: JSON.stringify(body) }));
  const record = {id:'row', approval, details:data, connected:true, env_uploaded:false};
  try {
    mocks.db.getFirstListItem.mockResolvedValue({...record, connected:false});
    await expect(upload(payload)).rejects.toMatchObject({status:409});
    mocks.db.getFirstListItem.mockResolvedValue(record);
    await expect(upload({...payload,id:'123456789013'})).rejects.toMatchObject({status:409});
    mocks.db.getList.mockResolvedValueOnce({totalItems:1});
    await expect(upload(payload)).rejects.toMatchObject({status:409});
    expect(fetchWorker).not.toHaveBeenCalled();
    mocks.db.getList.mockResolvedValue({totalItems:0});
    mocks.db.update.mockResolvedValue({env_uploaded:true});
    expect(await (await upload(payload)).json()).toEqual({ok:true});
    const [[url, options]] = fetchWorker.mock.calls;
    expect(String(url)).toBe('http://worker.example/customer-env/aws-direct');
    expect(JSON.parse(options.body)).toMatchObject({...payload,target:{
      accountId:data.accountId,region:data.region,externalId:approval,
      roleArn:'arn:aws:iam::'+data.accountId+':role/NyayaSetuDirect-'+approval,
    }});
    const signature = createHmac('sha256',key).update(options.headers['x-type3-timestamp']+'.POST./customer-env/aws-direct.'+options.body).digest('hex');
    expect(options.headers['x-type3-signature']).toBe(signature);
    expect(mocks.db.update).toHaveBeenCalledExactlyOnceWith('row',{env_uploaded:true});
    expect(JSON.stringify(mocks.db.update.mock.calls)).not.toContain(payload.data);
    await expect(upload({...payload,cloud:'gcp',id:'example-project'})).rejects.toMatchObject({status:400});
    await expect(upload({...payload,target:{roleArn:'untrusted'}})).rejects.toMatchObject({status:400});
    mocks.admin.mockRejectedValueOnce(new Error('denied'));
    await expect(upload(payload)).rejects.toThrow('denied');
    expect(fetchWorker).toHaveBeenCalledTimes(1);
  } finally { vi.unstubAllGlobals(); }
});

it('uses the GCE subject without any managed AI settings and binds the new approval to customer mode', async () => {
  for (const k of ['TYPE3_AWS_AI_POOL','TYPE3_AWS_AI_EMAIL','TYPE3_AWS_GOOGLE_SUBJECT','TYPE3_AWS_AI_ENV']) vi.stubEnv(k,'');
  const email = 'worker@example-project.iam.gserviceaccount.com';
  vi.stubEnv('TYPE3_WORKER_SERVICE_ACCOUNT_EMAIL', email);
  const sub = '123456789012345678901';
  const claims = { sub, email, aud:'https://sts.amazonaws.com/nyayasetu/identity-check', iss:'https://accounts.google.com' };
  const jwt = 'header.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.signature';
  vi.stubGlobal('fetch', vi.fn(async url => new Response(String(url).endsWith('/email') ? email : jwt)));
  try {
    const status = await (await GET_CONFIG(new Request('https://example.com'))).json();
    expect(status).toMatchObject({managed:false, invitationIssues:[]});
    const {email: _email,...details} = data;
    const result = await (await post({...details,manual:true})).json();
    const saved = mocks.db.create.mock.calls[0][0];
    expect(saved).toMatchObject({ai_mode:'customer',google_subject:sub});
    mocks.db.getFirstListItem.mockResolvedValue({...saved,id:'row',connected:false});
    const template = await (await GET(new Request(result.reviewUrl+'&download=1'))).text();
    expect(template).toContain('Default: "'+sub+'"');
    mocks.verify.mockResolvedValueOnce({networks:[{vpcId:'vpc-12345678',subnetId:'subnet-12345678'}]}).mockResolvedValueOnce({ok:true,sourceReady:false,aiMode:'customer'});
    await post({check:true,approval:result.approval});
    expect(mocks.verify).toHaveBeenLastCalledWith(expect.objectContaining({externalId:result.approval}),false,'customer');
    expect(mocks.db.create.mock.calls[0][0]).not.toHaveProperty('token');
  } finally {vi.unstubAllGlobals();}
});

it('pins managed Google authentication on new approvals independently of managed Gemini', async () => {
  vi.stubEnv('TYPE3_AWS_AI_MODE','managed_google');
  vi.stubEnv('TYPE3_AWS_AI_ENV','');
  expect(await (await GET_CONFIG(new Request('https://example.com'))).json()).toMatchObject({managed:false,aiMode:'managed_google',invitationIssues:[]});
  const {email: _email,...details}=data;
  const result=await (await post({...details,manual:true})).json();
  const saved=mocks.db.create.mock.calls[0][0];
  expect(saved.ai_mode).toBe('managed_google');
  // Later operator changes must not silently switch the existing approval.
  vi.stubEnv('TYPE3_AWS_AI_MODE','customer');
  mocks.db.getFirstListItem.mockResolvedValue({...saved,id:'row',connected:false});
  mocks.verify.mockResolvedValueOnce({networks:[{vpcId:'vpc-12345678',subnetId:'subnet-12345678'}]}).mockResolvedValueOnce({ok:true,sourceReady:false,aiMode:'managed_google'});
  await post({check:true,approval:result.approval});
  expect(mocks.verify).toHaveBeenLastCalledWith(expect.objectContaining({externalId:result.approval}),false,'managed_google');
});
