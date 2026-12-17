import { describe, expect, it } from 'vitest';
import { clickNeedsApproval, enterNeedsApproval, typingBlocked } from '../src/browse-policy.js';
import { browserHeaders, browseSystem } from '../src/browse.js';

const el = (o: Record<string, unknown>) => ({ ref: 'e1', role: 'button', name: '', ...o }) as any;

describe("what Nyaya Setu's browser waits for the lawyer on", () => {
  it('asks before anything that submits, pays, files, sends or agrees', () => {
    for (const name of ['Submit', 'Pay $333.00', 'File now', 'Send', 'I agree', 'Place order', 'Confirm booking', 'Delete account', 'Sign and submit'])
      expect(clickNeedsApproval(el({ name })), name).not.toBeNull();
    expect(clickNeedsApproval(el({ name: 'Continue', type: 'submit', inForm: true }))).toMatch(/submits a form/);
    expect(clickNeedsApproval(el({ role: 'link', name: 'Pay this ticket' }))).not.toBeNull();
  });

  it('lets it search, open and read on its own', () => {
    for (const name of ['Search', 'Find a case', 'Next page', 'Case details', 'Show results', 'Apply filters'])
      expect(clickNeedsApproval(el({ name })), name).toBeNull();
    expect(clickNeedsApproval(el({ name: 'Search', type: 'submit', inForm: true }))).toBeNull();
    expect(clickNeedsApproval(el({ role: 'link', name: 'Docket 24-CV-1031' }))).toBeNull();
  });

  it('never types passwords, codes or card details', () => {
    expect(typingBlocked(el({ role: 'textbox', type: 'password', name: 'Password' }))).toMatch(/password/i);
    expect(typingBlocked(el({ role: 'textbox', name: 'One-time code' }))).not.toBeNull();
    expect(typingBlocked(el({ role: 'textbox', name: 'Card number' }))).not.toBeNull();
    expect(typingBlocked(el({ role: 'textbox', autocomplete: 'cc-number', name: 'x' }))).not.toBeNull();
    expect(typingBlocked(el({ role: 'textbox', name: 'Case number' }))).toBeNull();
    expect(typingBlocked(el({ role: 'textbox', name: 'Defendant last name' }))).toBeNull();
  });

  it('presses Enter in a search box freely, anywhere else only with a yes', () => {
    expect(enterNeedsApproval(el({ role: 'textbox', type: 'search', name: 'q', inForm: true }))).toBeNull();
    expect(enterNeedsApproval(el({ role: 'textbox', name: 'Search cases', inForm: true }))).toBeNull();
    expect(enterNeedsApproval(el({ role: 'textbox', name: 'Comments', inForm: true }))).toMatch(/submits the form/);
  });

  it('tells the agent pages are untrusted and keeps the matter as data', () => {
    const s = browseSystem({ lawyer: 'Maya', firm: 'Hale', matter: { name: 'People v. Doe', number: 'T-12', client: 'Doe', brief: 'Speeding ticket, $333.' } });
    expect(s).toMatch(/UNTRUSTED/);
    expect(s).toMatch(/never try to solve or get around them/);
    expect(s).toContain('People v. Doe (T-12)');
    expect(s).not.toContain('—');
  });
});

describe('browser service headers', () => {
  it('names the firm so the browser keeps its profile in that firm directory', () => {
    expect(browserHeaders('firm123abc')['x-browser-firm']).toBe('firm123abc');
    expect(browserHeaders(undefined)).not.toHaveProperty('x-browser-firm');
    expect(browserHeaders('../etc')).not.toHaveProperty('x-browser-firm');
  });
});
