// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const { api } = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/components/os/console/api', () => ({ consoleApi: api, DOMAIN_ROOT: 'example.com' }));
vi.mock('@/components/os/platform/api', () => ({ platformApi: vi.fn() }));
import { REQUIRED_APIS, RECOMMENDED_APIS } from '../deploy/nyayasetu/terraform-worker/gcp-verify.mjs';
import { ConsoleOnboard } from '@/components/os/console/onboard';

let mount: HTMLDivElement;
let root: Root;
const button = (text: string) => [...mount.querySelectorAll('button')].find(el => el.textContent?.includes(text))!;
const field = (text: string) => [...mount.querySelectorAll('label')].find(el => el.querySelector('span')?.textContent === text)!;
async function change(element: HTMLInputElement | HTMLSelectElement, value: string) {
  const prototype = element instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLSelectElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event(element instanceof HTMLInputElement ? 'input' : 'change', { bubbles: true }));
  });
}
async function click(el: HTMLElement) { await act(async () => { el.click(); }); }

describe('customer GCP guide controls', () => {
  beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    api.mockReset();
    mount = document.createElement('div');
    document.body.appendChild(mount);
    root = createRoot(mount);
    await act(async () => root.render(<ConsoleOnboard />));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    mount.remove();
    delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  });

  it('shows guide controls only for customer-owned GCP, and sending never unlocks deployment', async () => {
    expect(button('Email setup document')).toBeUndefined();
    await click(button('Its own VM'));
    expect(button('Email setup document')).toBeUndefined();
    await change(field('Infrastructure ownership').querySelector('select')!, 'customer');
    expect(button('Email setup document').disabled).toBe(true);
    expect(button('Download setup document').disabled).toBe(true);
    await change(field('Firm name').querySelector('input')!, 'Example Law');
    await change(field('Customer project ID').querySelector('input')!, 'example-law-prod');
    expect(button('Download setup document').disabled).toBe(true);
    await change(field('Client-managed VM service account').querySelector('input')!, 'ns-runtime@example-law-prod.iam.gserviceaccount.com');
    expect(button('Download setup document').disabled).toBe(false);
    expect(button('Email setup document').disabled).toBe(true);
    await change(field('GCP administrator email').querySelector('input')!, 'cloud-admin@example.com');
    expect(button('Email setup document').disabled).toBe(false);
    api.mockResolvedValueOnce({ sent: true });
    await click(button('Email setup document'));
    expect(api).toHaveBeenCalledWith('/type3/gcp-onboarding', { json: expect.objectContaining({
      action: 'send', email: 'cloud-admin@example.com', name: 'Example Law',
      customer: expect.objectContaining({ projectId: 'example-law-prod', runtimeServiceAccountEmail: 'ns-runtime@example-law-prod.iam.gserviceaccount.com', firmSlug: 'examplelaw' }),
    }) });
    expect(mount.textContent).toContain('Setup guide sent');
    expect(button('Build its VM').disabled).toBe(true);
    api.mockResolvedValueOnce({ ok: true });
    await click(button('Verify GCP access'));
    expect(button('Build its VM').disabled).toBe(true); // an ok flag alone is insufficient
    api.mockResolvedValueOnce({
      ok: true,
      api_status: [...REQUIRED_APIS, ...RECOMMENDED_APIS].map(api => ({ api, required: true, status: 'enabled' })),
      permission_status: ['services', 'accounts', 'secrets', 'compute', 'lookup'].map(id => ({ id, label: id, permissions: [{ permission: id, status: 'granted' }] })),
    });
    await click(button('Verify GCP access'));
    expect(button('Build its VM').disabled).toBe(false);
    await change(field('Customer project ID').querySelector('input')!, 'other-law-prod');
    expect(button('Build its VM').disabled).toBe(true);
    expect(mount.textContent).not.toContain('Setup guide sent');
  });

  async function prepareFirstUpload() {
    await click(button('Its own VM'));
    await change(field('Infrastructure ownership').querySelector('select')!, 'customer');
    await change(field('Firm name').querySelector('input')!, 'Example Law');
    await change(field('Customer project ID').querySelector('input')!, 'example-law-prod');
    await change(field('Client-managed VM service account').querySelector('input')!, 'ns-runtime@example-law-prod.iam.gserviceaccount.com');
    const report = {
      ok: true,
      api_status: [...REQUIRED_APIS, ...RECOMMENDED_APIS].map(api => ({ api, required: true, status: 'enabled' })),
      permission_status: ['services', 'accounts', 'secrets', 'compute', 'lookup'].map(id => ({ id, label: id, permissions: [{ permission: id, status: 'granted' }] })),
      checks: [{ id: 'source', ok: true, detail: 'Customer source is available.' }],
    };
    const selectFile = async () => {
      const input = mount.querySelector<HTMLInputElement>('input[type=file]')!;
      const file = new File(['LLM_PROVIDER=anthropic'], 'base.env');
      Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode('LLM_PROVIDER=anthropic').buffer });
      Object.defineProperty(input, 'files', { configurable: true, value: [file] });
      await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    };
    await selectFile();
    return report;
  }

  it('requires confirmation before replacing a firm secret and verifies the new version', async () => {
    const report = await prepareFirstUpload();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    try {
      api.mockResolvedValueOnce({ confirmVersion: '4' });
      await click(button('Upload environment'));
      expect(button('Build its VM').disabled).toBe(true);
      expect(mount.textContent).toContain('No change made');
      api.mockResolvedValueOnce({ confirmVersion: '4' }).mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce(report);
      await click(button('Upload environment'));
      expect(api).toHaveBeenCalledWith('/type3/customer-env', { json: expect.objectContaining({
        customer: expect.objectContaining({projectId: 'example-law-prod', firmSlug: expect.any(String)}),
        replaceVersion: '4',
      }) });
      expect(button('Build its VM').disabled).toBe(false);
    } finally { confirm.mockRestore(); }
  });

  it('verifies a first GCP upload automatically and waits for the checks before enabling deployment', async () => {
    const report = await prepareFirstUpload();
    let finish!: (value: typeof report) => void;
    const pending = new Promise<typeof report>(resolve => { finish = resolve; });
    api.mockResolvedValueOnce({ ok: true }).mockReturnValueOnce(pending);
    await click(button('Upload environment'));
    expect(api).toHaveBeenLastCalledWith('/type3/verify', { json: expect.objectContaining({ projectId: 'example-law-prod' }) });
    expect(button('Build its VM').disabled).toBe(true);
    await act(async () => { finish(report); await pending; });
    expect(button('Build its VM').disabled).toBe(false);
  });

  it('allows verification retry without another upload and rejects incomplete checks', async () => {
    const report = await prepareFirstUpload();
    api.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: true });
    await click(button('Upload environment'));
    expect(button('Build its VM').disabled).toBe(true);
    expect(mount.textContent).toContain('Incomplete GCP verification');
    expect(mount.textContent).not.toContain('Access verified');
    api.mockResolvedValueOnce(report);
    await click(button('Verify GCP access'));
    expect(button('Build its VM').disabled).toBe(false);
    expect(api.mock.calls.filter(call => call[0] === '/type3/customer-env')).toHaveLength(1);
  });

  it('rejects a response that replaces a required API with an unrelated enabled API', async () => {
    const report = await prepareFirstUpload();
    report.api_status[0].api = 'unrelated.googleapis.com';
    api.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce(report);
    await click(button('Upload environment'));
    expect(button('Build its VM').disabled).toBe(true);
    expect(mount.textContent).toContain('Incomplete GCP verification');
  });

  it('keeps deployment blocked when the initial upload fails', async () => {
    await prepareFirstUpload();
    api.mockRejectedValueOnce(new Error('Storage unavailable'));
    await click(button('Upload environment'));
    expect(mount.textContent).toContain('Storage unavailable');
    expect(button('Build its VM').disabled).toBe(true);
    expect(api.mock.calls.some(call => call[0] === '/type3/verify')).toBe(false);
  });

  it('clears a pending file and re-verifies GCP after a confirmed upload', async () => {
    await click(button('Its own VM'));
    await change(field('Infrastructure ownership').querySelector('select')!, 'customer');
    await change(field('Firm name').querySelector('input')!, 'Example Law');
    await change(field('Customer project ID').querySelector('input')!, 'example-law-prod');
    await change(field('Client-managed VM service account').querySelector('input')!, 'ns-runtime@example-law-prod.iam.gserviceaccount.com');
    const report = {
      ok: true,
      api_status: [...REQUIRED_APIS, ...RECOMMENDED_APIS].map(api => ({ api, required: true, status: 'enabled' })),
      permission_status: ['services', 'accounts', 'secrets', 'compute', 'lookup'].map(id => ({ id, label: id, permissions: [{ permission: id, status: 'granted' }] })),
      checks: [{ id: 'source', ok: true, detail: 'Customer source is available.' }],
    };
    api.mockResolvedValueOnce(report);
    await click(button('Verify GCP access'));
    expect(button('Build its VM').disabled).toBe(false);
    const selectFile = async () => {
      const input = mount.querySelector<HTMLInputElement>('input[type=file]')!;
      const file = new File(['LLM_PROVIDER=anthropic'], 'base.env');
      Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode('LLM_PROVIDER=anthropic').buffer });
      Object.defineProperty(input, 'files', { configurable: true, value: [file] });
      await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    };
    await selectFile();
    expect(button('Build its VM').disabled).toBe(true);
    expect(button('Verify GCP access').disabled).toBe(true);
    await click(button('Remove file'));
    expect(button('Build its VM').disabled).toBe(false);
    expect(button('Upload environment')).toBeUndefined();
    await selectFile();
    api.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce(report);
    await click(button('Upload environment'));
    expect(api).toHaveBeenCalledWith('/type3/customer-env', { json: expect.objectContaining({ cloud: 'gcp', id: 'example-law-prod' }) });
    expect(api).toHaveBeenLastCalledWith('/type3/verify', { json: expect.objectContaining({ projectId: 'example-law-prod' }) });
    expect(button('Build its VM').disabled).toBe(false);
    expect(mount.textContent).toContain('Customer source is available.');
    await click(button('Remove file'));
    expect(mount.textContent).toContain('saved customer configuration remains');
    expect(button('Build its VM').disabled).toBe(false);
  });

  it('allows an AWS broker environment selection to be removed and keeps direct managed AI separate', async () => {
    await click(button('Its own VM'));
    api.mockResolvedValueOnce({ managed: true, brokerRoleArn: 'arn:aws:iam::123456789012:role/Broker', invitationIssues: [] });
    await change(field('Cloud provider').querySelector('select')!, 'aws');
    await change(field('Customer AWS account ID').querySelector('input')!, '123456789012');
    expect(mount.querySelector<HTMLInputElement>('input[type=file]')?.disabled).toBe(true);
    await change(field('Deployment role ARN').querySelector('input')!, 'arn:aws:iam::123456789012:role/CustomerBroker');
    await change(field('VPC ID').querySelector('input')!, 'vpc-12345678');
    await change(field('Public subnet ID').querySelector('input')!, 'subnet-12345678');
    await change(field('Firm name').querySelector('input')!, 'Example Law');
    api.mockResolvedValueOnce({ ok: true });
    await click(button('Verify AWS access'));
    expect(button('Deploy firm').disabled).toBe(false);
    const selectFile = async () => {
      const input = mount.querySelector<HTMLInputElement>('input[type=file]')!;
      const file = new File(['LLM_PROVIDER=anthropic'], 'base.env');
      Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode('LLM_PROVIDER=anthropic').buffer });
      Object.defineProperty(input, 'files', { configurable: true, value: [file] });
      await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    };
    await selectFile();
    expect(button('Upload environment').disabled).toBe(false);
    expect(button('Deploy firm').disabled).toBe(true);
    await click(button('Remove file'));
    expect(button('Upload environment')).toBeUndefined();
    expect(mount.textContent).toContain('File selection cleared');
    expect(button('Deploy firm').disabled).toBe(false);
    await selectFile();
    api.mockRejectedValueOnce(new Error('Customer configuration already exists'));
    await click(button('Upload environment'));
    expect(mount.textContent).toContain('Customer configuration already exists');
    expect(button('Deploy firm').disabled).toBe(true);
    await click(button('Remove file'));
    expect(button('Deploy firm').disabled).toBe(false);
    await selectFile();
    api.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: true });
    await click(button('Upload environment'));
    expect(api).toHaveBeenCalledWith('/type3/customer-env', { json: expect.objectContaining({ cloud: 'aws', id: '123456789012' }) });
    expect(api).toHaveBeenLastCalledWith('/type3/verify-aws', { json: expect.objectContaining({ accountId: '123456789012' }) });
    expect(button('Deploy firm').disabled).toBe(false);
    await change(field('Deployment role ARN').querySelector('input')!, 'arn:aws:iam::123456789012:role/NyayaSetuDirect-' + 'a'.repeat(24));
    expect(mount.querySelector<HTMLInputElement>('input[type=file]')?.disabled).toBe(true);
  });

  it('uploads directly to the approved AWS account only after verification', async () => {
    await click(button('Its own VM'));
    api.mockResolvedValueOnce({ managed: true, brokerRoleArn: '', invitationIssues: [] });
    await change(field('Cloud provider').querySelector('select')!, 'aws');
    await change(field('Firm name').querySelector('input')!, 'Example Law');
    await change(field('Customer AWS account ID').querySelector('input')!, '123456789012');
    await change(field('AWS administrator email').querySelector('input')!, 'cloud-admin@example.com');
    expect(mount.querySelector<HTMLInputElement>('input[type=file]')?.disabled).toBe(true);
    const approval = 'a'.repeat(24);
    const target = { accountId: '123456789012', region: 'us-east-2', machineType: 'm7i-flex.large',
      externalId: approval, roleArn: 'arn:aws:iam::123456789012:role/NyayaSetuDirect-' + approval,
      vpcId: 'vpc-12345678', subnetId: 'subnet-12345678' };
    api.mockResolvedValueOnce({ sent: true, approval }).mockResolvedValueOnce({
      target, networks: [{ vpcId: target.vpcId, subnetId: target.subnetId, zone: 'us-east-2a' }], report: { ok: true },
    });
    await click(button('Send AWS authorization request'));
    const input = mount.querySelector<HTMLInputElement>('input[type=file]')!;
    expect(input.disabled).toBe(false);
    const file = new File(['SMTP_HOST=mail.example.com'], 'base.env');
    Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode('SMTP_HOST=mail.example.com').buffer });
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    expect(button('Deploy firm').disabled).toBe(true);
    api.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: true });
    await click(button('Upload environment'));
    expect(api).toHaveBeenCalledWith('/type3/customer-env', { json: {
      cloud: 'aws', id: target.accountId, approval, data: btoa('SMTP_HOST=mail.example.com'),
    } });
    expect(api).toHaveBeenLastCalledWith('/type3/verify-aws', { json: target });
    expect(button('Deploy firm').disabled).toBe(false);
    await change(field('Customer AWS account ID').querySelector('input')!, '123456789013');
    expect(button('Upload environment')).toBeUndefined();
    expect(mount.querySelector<HTMLInputElement>('input[type=file]')?.disabled).toBe(true);
  });

  it('downloads a manual direct AWS authorization without email and explicitly verifies before .env upload', async () => {
    sessionStorage.clear();
    await click(button('Its own VM'));
    api.mockResolvedValueOnce({ managed: true, brokerRoleArn: '', invitationIssues: [] });
    await change(field('Cloud provider').querySelector('select')!, 'aws');
    await change(field('Firm name').querySelector('input')!, 'Example Law');
    await change(field('Customer AWS account ID').querySelector('input')!, '123456789012');
    expect(button('Generate AWS authorization template').disabled).toBe(false);
    expect(button('Send AWS authorization request').disabled).toBe(true);
    expect(mount.querySelector<HTMLInputElement>('input[type=file]')?.disabled).toBe(true);
    const approval = 'b'.repeat(24), token = 'c'.repeat(64);
    const reviewUrl = 'https://example.com/api/aws/authorize?token=' + token;
    api.mockResolvedValueOnce({manual:true,approval,reviewUrl});
    await click(button('Generate AWS authorization template'));
    expect(api).toHaveBeenLastCalledWith('/type3/aws-approval', {json:{accountId:'123456789012',region:'us-east-2',machineType:'m7i-flex.large',name:'Example Law',sub:'examplelaw',disk:50,manual:true}});
    expect([...mount.querySelectorAll('a')].some(a=>a.href===reviewUrl+'&download=1')).toBe(true);
    expect(JSON.stringify(sessionStorage)).not.toContain(token);
    expect(button('Deploy firm').disabled).toBe(true);
    expect(mount.querySelector<HTMLInputElement>('input[type=file]')?.disabled).toBe(true);
    api.mockRejectedValueOnce(Object.assign(new Error('Waiting for role'), {status:502}));
    await click(button('Verify AWS access'));
    expect(api).toHaveBeenLastCalledWith('/type3/aws-approval', {json:{check:true,approval}});
    expect(mount.textContent).toContain('Complete the stack');
    expect(button('Deploy firm').disabled).toBe(true);
    const target = {accountId:'123456789012',region:'us-east-2',machineType:'m7i-flex.large',externalId:approval,
      roleArn:'arn:aws:iam::123456789012:role/NyayaSetuDirect-'+approval,vpcId:'vpc-12345678',subnetId:'subnet-12345678'};
    api.mockResolvedValueOnce({target,networks:[{vpcId:target.vpcId,subnetId:target.subnetId,zone:'us-east-2a'}],report:{ok:true}});
    await click(button('Verify AWS access'));
    const input=mount.querySelector<HTMLInputElement>('input[type=file]')!;
    expect(input.disabled).toBe(false);
    const file=new File(['KEY=synthetic'],'base.env');
    Object.defineProperty(file,'arrayBuffer',{value:async()=>new TextEncoder().encode('KEY=synthetic').buffer});
    Object.defineProperty(input,'files',{configurable:true,value:[file]});
    await act(async()=>input.dispatchEvent(new Event('change',{bubbles:true})));
    expect(button('Deploy firm').disabled).toBe(true);
    api.mockResolvedValueOnce({ok:true}).mockResolvedValueOnce({ok:true});
    await click(button('Upload environment'));
    expect(api).toHaveBeenCalledWith('/type3/customer-env',{json:{cloud:'aws',id:target.accountId,approval,data:btoa('KEY=synthetic')}});
    expect(button('Deploy firm').disabled).toBe(false);
    sessionStorage.clear();
  });

  it('requires the customer upload and defaults Voice on for managed Google authentication', async () => {
    sessionStorage.clear();
    await click(button('Its own VM'));
    api.mockResolvedValueOnce({managed:false,aiMode:'managed_google',brokerRoleArn:'',invitationIssues:[]});
    await change(field('Cloud provider').querySelector('select')!, 'aws');
    await change(field('Firm name').querySelector('input')!, 'Example Law');
    await change(field('Customer AWS account ID').querySelector('input')!, '123456789012');
    await change(field('AWS administrator email').querySelector('input')!, 'cloud-admin@example.com');
    expect(mount.textContent).toContain('Managed Google authentication for Voice');
    const approval='d'.repeat(24);
    const target={accountId:'123456789012',region:'us-east-2',machineType:'m7i-flex.large',externalId:approval,
      roleArn:'arn:aws:iam::123456789012:role/NyayaSetuDirect-'+approval,vpcId:'vpc-12345678',subnetId:'subnet-12345678'};
    api.mockResolvedValueOnce({sent:true,approval}).mockResolvedValueOnce({target, networks:[], report:{ok:true,aiMode:'managed_google',sourceReady:false}});
    await click(button('Send AWS authorization request'));
    expect(button('Deploy firm').disabled).toBe(true);
    expect(mount.textContent).toContain('Customer environment file (required)');
    const input=mount.querySelector<HTMLInputElement>('input[type=file]')!;
    expect(input.disabled).toBe(false);
    const file=new File(['LLM_PROVIDER=anthropic'],'base.env');
    Object.defineProperty(file,'arrayBuffer',{value:async()=>new TextEncoder().encode('LLM_PROVIDER=anthropic').buffer});
    Object.defineProperty(input,'files',{configurable:true,value:[file]});
    await act(async()=>input.dispatchEvent(new Event('change',{bubbles:true})));
    api.mockResolvedValueOnce({ok:true}).mockResolvedValueOnce({ok:true,aiMode:'managed_google',sourceReady:true});
    await click(button('Upload environment'));
    expect(button('Deploy firm').disabled).toBe(false);
    const voiceSwitch=[...mount.querySelectorAll('button[role=switch]')].find(el=>el.parentElement?.textContent?.includes('Voice'));
    expect(voiceSwitch?.getAttribute('aria-checked')).toBe('true');
    sessionStorage.clear();
  });

  it('does not show GCP guide controls on AWS', async () => {
    await click(button('Its own VM'));
    await change(field('Infrastructure ownership').querySelector('select')!, 'customer');
    expect(button('Email setup document')).toBeDefined();
    api.mockResolvedValueOnce({ managed: false, brokerRoleArn: 'arn:aws:iam::123456789012:role/Broker', invitationIssues: ['TYPE3_AWS_AI_POOL'] });
    await change(field('Cloud provider').querySelector('select')!, 'aws');
    expect(button('Email setup document')).toBeUndefined();
    expect(button('Verify AWS access')).toBeDefined();
    expect(mount.textContent).toContain('Download customer CloudFormation template');
    expect(field('AWS administrator email')).toBeDefined();
    expect(button('Send AWS authorization request').disabled).toBe(true);
    expect(mount.textContent).toContain('TYPE3_AWS_AI_POOL');
  });

  it('sends a customer AWS request with configured authorization and waits for verified access', async () => {
    await click(button('Its own VM'));
    api.mockResolvedValueOnce({ managed: true, brokerRoleArn: '', invitationIssues: [] });
    await change(field('Cloud provider').querySelector('select')!, 'aws');
    await change(field('Firm name').querySelector('input')!, 'Example Law');
    await change(field('Customer AWS account ID').querySelector('input')!, '123456789012');
    await change(field('AWS administrator email').querySelector('input')!, 'not-an-email');
    expect(button('Send AWS authorization request').disabled).toBe(true);
    await change(field('AWS administrator email').querySelector('input')!, 'cloud-admin@example.com');
    expect(button('Send AWS authorization request').disabled).toBe(false);
    api.mockRejectedValueOnce(new Error('Console email is not configured. Check PocketBase SMTP settings.'));
    await click(button('Send AWS authorization request'));
    expect(mount.textContent).toContain('Console email is not configured');
    expect(button('Send AWS authorization request').disabled).toBe(false);
    const approval = 'a'.repeat(24);
    api.mockResolvedValueOnce({ sent: true, approval });
    api.mockRejectedValueOnce(Object.assign(new Error('Waiting for role'), {status:502}));
    await click(button('Send AWS authorization request'));
    expect(api).toHaveBeenCalledWith('/type3/aws-approval', { json: expect.objectContaining({
      accountId: '123456789012', email: 'cloud-admin@example.com', name: 'Example Law', sub: 'examplelaw', disk: 50,
    }) });
    expect(mount.textContent).toContain('Authorization email sent. Waiting for customer approval.');
    expect(button('Deploy firm').disabled).toBe(true);
    expect(button('Send AWS authorization request').disabled).toBe(true);
    await click(button('Stop checking'));
    expect(button('Send AWS authorization request').disabled).toBe(false);
    expect(button('Deploy firm').disabled).toBe(true);
  });

  it('keeps AWS email visible if configuration discovery fails and supports retry', async () => {
    await click(button('Its own VM'));
    api.mockRejectedValueOnce(new Error('Unavailable'));
    await change(field('Cloud provider').querySelector('select')!, 'aws');
    expect(field('AWS administrator email')).toBeDefined();
    expect(button('Send AWS authorization request').disabled).toBe(true);
    expect(mount.textContent).toContain('Could not check AWS invitation settings');
    api.mockResolvedValueOnce({ managed: true, brokerRoleArn: '', invitationIssues: [] });
    await click(button('Retry configuration check'));
    expect(mount.textContent).not.toContain('Could not check AWS invitation settings');
  });

  it('exposes the mail error and allows retry and manual download', async () => {
    await click(button('Its own VM'));
    await change(field('Infrastructure ownership').querySelector('select')!, 'customer');
    await change(field('Firm name').querySelector('input')!, 'Example Law');
    await change(field('Customer project ID').querySelector('input')!, 'example-law-prod');
    await change(field('Client-managed VM service account').querySelector('input')!, 'ns-runtime@example-law-prod.iam.gserviceaccount.com');
    await change(field('GCP administrator email').querySelector('input')!, 'cloud-admin@example.com');
    api.mockRejectedValueOnce(new Error('Console email is not configured. Download the guide to send it manually.'));
    await click(button('Email setup document'));
    expect(mount.querySelector('[role=alert]')?.textContent).toContain('Console email is not configured');
    expect(button('Email setup document').disabled).toBe(false);
    expect(button('Download setup document').disabled).toBe(false);
  });
});
