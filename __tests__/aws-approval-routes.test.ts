import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { GET } from '../app/api/aws/authorize/route';
import { POST } from '../app/api/console/type3/aws-approval/route';

const mocks = vi.hoisted(() => ({
  transport: vi.fn(), admin: vi.fn(), send: vi.fn(), verify: vi.fn(),
  db: { create:vi.fn(), update:vi.fn(), getFirstListItem:vi.fn(), delete:vi.fn() },
}));
vi.mock('nodemailer', () => ({createTransport: (opts:unknown) => { mocks.transport(opts); return {sendMail:mocks.send}; }}));
vi.mock('@/app/api/console/_auth', () => ({requireConsoleAdmin:mocks.admin}));
vi.mock('@/lib/os/console', () => ({requireConsole:vi.fn()}));
vi.mock('@/lib/os/type3-aws', () => ({verifyAws:mocks.verify}));
vi.mock('@/lib/os/server', () => ({
  adminPb: async () => ({collection:()=>mocks.db}), handle:(f:unknown)=>f,
  HttpError: class extends Error { constructor(public status:number,message:string) { super(message); } },
}));
const data = { name:'Case & Co', sub:'caseco', email:'admin@example.com', region:'us-east-2',
  accountId:'123456789012', disk:50, machineType:'m7i-flex.large' };
const post = (body: unknown) => POST(new Request('https://example.com', {method:'POST',body:JSON.stringify(body)}));
beforeEach(() => {
  vi.resetAllMocks();
  for(const [key,value] of Object.entries({APP_URL:'https://example.com',SMTP_HOST:'mail.example.com',
    SMTP_SENDER_ADDRESS:'support@example.com',TYPE3_AWS_GOOGLE_SUBJECT:'1'.repeat(21),
    TYPE3_AWS_AI_POOL:'test',TYPE3_AWS_TEMPLATE_URL:''})) vi.stubEnv(key,value);
  mocks.db.create.mockImplementation(async record => ({...record,id:'row'}));
});
afterEach(()=>vi.unstubAllEnvs());

it('emails a single opaque link, renders a safe template, and confirms only after the worker connects',async () => {
  const {approval} = await (await post(data)).json();
  const saved = mocks.db.create.mock.calls[0][0];
  const link = mocks.send.mock.calls[0][0].text.split('\n').find((s:string)=>s.startsWith('https:'));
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
it('rejects unauthenticated send attempts and invalid or expired public links',async () => {
  mocks.admin.mockRejectedValueOnce(new Error('denied'));
  await expect(post(data)).rejects.toThrow('denied');
  expect(mocks.send).not.toHaveBeenCalled();
  expect((await GET(new Request('https://example.com?token=bad'))).status).toBe(410);
  mocks.db.getFirstListItem.mockResolvedValue({expires:new Date(0).toISOString()});
  expect((await GET(new Request('https://example.com?token='+'a'.repeat(64)))).status).toBe(410);
});
it('removes failed mail requests and never forwards SMTP errors',async () => {
  mocks.send.mockRejectedValue(new Error('sensitive'));
  await expect(post(data)).rejects.toThrow('Could not deliver');
  expect(mocks.db.delete).toHaveBeenCalledWith('row');
});

it('reports incomplete SMTP credentials before persisting an invitation', async () => {
  vi.stubEnv('SMTP_USERNAME', 'sender@example.com');
  vi.stubEnv('SMTP_PASSWORD', '');
  await expect(post(data)).rejects.toThrow('SMTP');
  expect(mocks.db.create).not.toHaveBeenCalled();
  expect(mocks.send).not.toHaveBeenCalled();
});

it('uses STARTTLS on submission port 587 and implicit TLS on 465', async () => {
  vi.stubEnv('SMTP_TLS','true');
  for (const port of ['587','465']) {
    vi.stubEnv('SMTP_PORT',port);
    await post(data);
    expect(mocks.transport).toHaveBeenLastCalledWith(expect.objectContaining({secure:port==='465',requireTLS:true}));
  }
});
