// What the agent reads from a page: the visible controls, each tagged with a
// short ref (data-lisa-ref) it can act on, plus the page text. Runs inside the
// page (page.evaluate), so it is self-contained.

export interface PageElement {
  ref: string;
  role: string;
  name: string;
  type?: string;
  value?: string;
  checked?: boolean;
  disabled?: boolean;
  options?: string[];
  autocomplete?: string;
  inForm?: boolean;
  href?: string;
}

export interface Snapshot {
  url: string;
  title: string;
  elements: PageElement[];
  text: string;
  captcha: boolean;
  more: number;
}

export function snapshotInPage(limits: { elements: number; text: number }): Omit<Snapshot, 'url' | 'title'> {
  const SEL = 'a[href],button,input,select,textarea,summary,[role=button],[role=link],[role=checkbox],[role=radio],[role=tab],[role=menuitem],[role=option],[role=combobox],[role=textbox],[role=switch],[contenteditable=""],[contenteditable="true"],[onclick]';
  const w = window as any;
  let n: number = w.__lisaRefs || 0;
  const clean = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const nameOf = (el: HTMLElement): string => {
    const aria = el.getAttribute('aria-label');
    if (aria) return clean(aria);
    const by = el.getAttribute('aria-labelledby');
    if (by) { const t = by.split(/\s+/).map((id) => document.getElementById(id)?.innerText || '').join(' '); if (t.trim()) return clean(t); }
    const labels = (el as HTMLInputElement).labels;
    if (labels && labels.length) return clean(Array.from(labels).map((l) => l.innerText).join(' '));
    const ph = el.getAttribute('placeholder');
    if (ph) return clean(ph);
    const text = el.innerText;
    if (text && text.trim()) return clean(text);
    return clean(el.getAttribute('title') || el.getAttribute('alt') || (el as HTMLInputElement).value || el.getAttribute('name') || '');
  };
  const roleOf = (el: HTMLElement): string => {
    const r = el.getAttribute('role');
    if (r) return r;
    const tag = el.tagName.toLowerCase();
    if (tag === 'a') return 'link';
    if (tag === 'select') return 'select';
    if (tag === 'textarea') return 'textbox';
    if (tag === 'input') {
      const t = ((el as HTMLInputElement).type || 'text').toLowerCase();
      if (t === 'checkbox' || t === 'radio') return t;
      if (t === 'submit' || t === 'button' || t === 'reset' || t === 'image') return 'button';
      return 'textbox';
    }
    if (el.isContentEditable) return 'textbox';
    return tag === 'summary' ? 'button' : tag === 'button' ? 'button' : 'clickable';
  };
  const out: PageElement[] = [];
  let more = 0;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(SEL))) {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    if (r.width < 2 || r.height < 2 || st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) === 0) continue;
    if ((el as HTMLInputElement).type === 'hidden') continue;
    if (out.length >= limits.elements) { more++; continue; }
    if (!el.dataset.lisaRef) el.dataset.lisaRef = `e${++n}`;
    const tag = el.tagName.toLowerCase();
    const input = el as HTMLInputElement;
    const e: PageElement = { ref: el.dataset.lisaRef, role: roleOf(el), name: nameOf(el) };
    if (tag === 'input') e.type = (input.type || 'text').toLowerCase();
    if (tag === 'button') e.type = ((el as HTMLButtonElement).type || 'submit').toLowerCase();
    if ((tag === 'input' || tag === 'textarea') && e.type !== 'password' && input.value) e.value = clean(input.value);
    if (tag === 'select') {
      const s = el as HTMLSelectElement;
      e.value = clean(s.options[s.selectedIndex]?.text || '');
      e.options = Array.from(s.options).slice(0, 40).map((o) => clean(o.text));
    }
    if (e.type === 'checkbox' || e.type === 'radio') e.checked = input.checked;
    if (el.getAttribute('aria-checked')) e.checked = el.getAttribute('aria-checked') === 'true';
    if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') e.disabled = true;
    const ac = el.getAttribute('autocomplete');
    if (ac) e.autocomplete = ac.toLowerCase();
    if (el.closest('form')) e.inForm = true;
    if (tag === 'a') e.href = clean((el as HTMLAnchorElement).href);
    out.push(e);
  }
  w.__lisaRefs = n;
  const frames = Array.from(document.querySelectorAll('iframe')).map((f) => (f.getAttribute('src') || '') + ' ' + (f.getAttribute('title') || ''));
  const body = document.body?.innerText || '';
  const captcha = frames.some((s) => /recaptcha|hcaptcha|turnstile|challenges\.cloudflare|arkoselabs|funcaptcha|captcha/i.test(s))
    || /verify (that )?you are (a )?human|are you a robot|complete the captcha|press (and|&) hold/i.test(body.slice(0, 4000))
    || !!document.querySelector('.g-recaptcha,.h-captcha,.cf-turnstile,[data-sitekey]');
  return { elements: out, text: body.replace(/\n{3,}/g, '\n\n').slice(0, limits.text), captcha, more };
}
