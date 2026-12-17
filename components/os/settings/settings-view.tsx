'use client';
// /settings: profile and every way into Nyaya Setu from other tools.
import * as React from 'react';
import { cn } from '@/lib/utils';
import { useUser } from '@/lib/os/hooks';
import { PageHeader } from '@/components/os/ui';
import { SettingsSection } from './primitives';
import { ProfileSection } from './profile';
import { TwoFactorSection } from './two-factor';
import { PhoneLineSection } from './phone-line';
import { ClaudeCode, ConnectedApps, Connectors, OfficePairing, useTokens } from './connections';
import { MailCalendarSection } from './mail-calendar';
import { BriefSettingsSection } from './brief-settings';
import { useWorkflow } from '@/components/os/features';
import { useCountry } from '@/components/os/country';
import { IdentityForm } from '@/components/os/identity/identity-form';
import { terms } from '@/lib/os/country';

const NAV = [
  { id: 'profile', label: 'Profile' },
  { id: 'causelist', label: 'Identity and courts' },
  { id: 'security', label: 'Two-step sign-in' },
  { id: 'phone', label: 'Phone line' },
  { id: 'mail', label: 'Mail and calendar' },
  { id: 'brief', label: 'Brief and reminders' },
  { id: 'connected', label: 'Connected apps' },
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'connectors', label: 'ChatGPT & Claude.ai' },
  { id: 'office', label: 'Word & Outlook' },
];

/** The section under the sticky nav, so the nav can mark where the reader is. */
function useActiveSection(ids: string[]) {
  const [active, setActive] = React.useState(ids[0]);
  React.useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const doc = document.documentElement;
      const atEnd = doc.scrollHeight > window.innerHeight + 8 && window.innerHeight + window.scrollY >= doc.scrollHeight - 8;
      let cur = ids[0];
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= 160) cur = id;
      }
      setActive(atEnd ? ids[ids.length - 1] : cur);
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { if (raf) cancelAnimationFrame(raf); window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); };
  }, [ids]);
  return active;
}

/** Opened as /settings?connect=1#mail (from Nyaya Setu voice, the phone link or the command): bring the section into view and mark it. */
function useLandOnSection() {
  React.useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id) return;
    const mark = new URLSearchParams(window.location.search).get('connect') === '1';
    let tries = 0;
    const t = window.setInterval(() => {
      const el = document.getElementById(id);
      if (!el && ++tries < 25) return;
      window.clearInterval(t);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (mark) {
        el.classList.add('ring-2', 'ring-primary/40', 'rounded-2xl', 'transition-shadow');
        window.setTimeout(() => el.classList.remove('ring-2', 'ring-primary/40'), 4000);
      }
    }, 200);
    return () => window.clearInterval(t);
  }, []);
}

export function SettingsView() {
  useLandOnSection();
  const user = useUser();
  const tokens = useTokens();
  const wf = useWorkflow();
  const showMail = wf.email_triage || wf.calendar;
  // Cause lists are the Telangana and Andhra Pradesh High Courts': India site only.
  const india = useCountry().code === 'IN';
  const nav = React.useMemo(() => NAV.filter((n) => (n.id !== 'mail' || showMail) && (n.id !== 'brief' || wf.daily_brief) && (n.id !== 'causelist' || india)), [showMail, wf.daily_brief, india]);
  const ids = React.useMemo(() => nav.map((n) => n.id), [nav]);
  const active = useActiveSection(ids);
  const sentinel = React.useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = React.useState(false);

  // The section nav lifts off the canvas once it is stuck to the top.
  React.useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    // Phones: the shell's 56px top bar sits above the sticky nav.
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting && e.boundingClientRect.top < (e.rootBounds?.top ?? 0)),
      { threshold: 0, rootMargin: window.innerWidth < 768 ? '-57px 0px 0px 0px' : '0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div className="mx-auto w-full max-w-[1240px] px-5 pt-8 pb-24 md:px-10 md:pt-12">
      <PageHeader title="Settings" className="pb-0" />

      <div ref={sentinel} className="mt-6 h-px" aria-hidden />
      <div className={cn('glass-bleed sticky top-14 z-20 -mx-5 px-5 md:top-0 md:-mx-10 md:px-10', stuck && 'glass-bleed-lifted')}>
        <nav aria-label="Settings sections" className="no-scrollbar -mx-2.5 flex gap-0.5 overflow-x-auto overflow-y-hidden pt-1">
          {nav.map((n) => (
            <a key={n.id} href={`#${n.id}`} aria-current={active === n.id ? 'location' : undefined}
              className={cn('relative inline-flex min-h-10 shrink-0 items-center whitespace-nowrap rounded-md px-2.5 pt-2 pb-2.5 text-[13.5px] outline-none transition-colors duration-(--dur-1) focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                'after:absolute after:inset-x-2.5 after:bottom-0 after:h-[2px] after:rounded-full after:transition-[background-color,transform] after:duration-(--dur-2) after:ease-(--ease-out)',
                active === n.id ? 'text-foreground after:scale-x-100 after:bg-primary' : 'text-muted-foreground after:scale-x-50 after:bg-transparent hover:text-foreground')}>
              {n.label}
            </a>
          ))}
        </nav>
      </div>

      <div className="max-w-[980px]">
        <SettingsSection id="profile" title="Profile">
          <ProfileSection user={user} />
        </SettingsSection>

        {india && (
          <SettingsSection id="causelist" title="Identity and courts" hint="How the cause lists print your name, your numbers and the courts you practise in. Nyaya Setu reads the Telangana and Andhra Pradesh High Court lists every evening and morning and finds where you are listed.">
            <IdentityForm user={user} />
          </SettingsSection>
        )}

        <SettingsSection id="security" title="Two-step sign-in" hint="A code from your phone after your password or email code.">
          <TwoFactorSection />
        </SettingsSection>

        <SettingsSection id="phone" title="Phone line" hint="Call Nyaya Setu from your mobile.">
          <PhoneLineSection />
        </SettingsSection>

        {showMail && (
          <SettingsSection id="mail" title="Mail and calendar" hint="Connect your own mailbox and calendar.">
            <MailCalendarSection />
          </SettingsSection>
        )}

        {wf.daily_brief && (
          <SettingsSection id="brief" title="Brief and reminders" hint="Your morning and end-of-day brief, and reminders before hearings.">
            <BriefSettingsSection />
          </SettingsSection>
        )}

        <SettingsSection id="connected" title="Connected apps" hint="Same access, walls and audit trail. Approvals stay here.">
          <ConnectedApps tokens={tokens} />
        </SettingsSection>

        <SettingsSection id="claude-code" title="Claude Code" hint={`Your ${terms().matters} as tools in the terminal.`}>
          <ClaudeCode onCreated={tokens.reload} />
        </SettingsSection>

        <SettingsSection id="connectors" title="ChatGPT & Claude.ai" hint="A custom connector with OAuth sign-in.">
          <Connectors />
        </SettingsSection>

        <SettingsSection id="office" title="Word & Outlook" hint="Install the add-ins, then pair with a code.">
          <OfficePairing />
        </SettingsSection>
      </div>
    </div>
  );
}
