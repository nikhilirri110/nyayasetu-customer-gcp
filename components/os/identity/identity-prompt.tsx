'use client';
// First sign-in on the India site: one step to say how the cause lists print
// the advocate's name, their numbers and courts. Skippable ("Later"), never
// blocking; Today keeps a gentle card until it is done (IdentityCard).
import * as React from 'react';
import { BadgeCheck } from 'lucide-react';
import { pb } from '@/lib/os/pb';
import { useUser } from '@/lib/os/hooks';
import { useCountry } from '@/components/os/country';
import type { IdentityUser } from '@/components/os/round2-types';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { osCall } from '@/components/os/round2-api';
import { identityDone, shouldPromptIdentity } from './identity';
import { IdentityForm } from './identity-form';
import { Section } from '@/components/os/today/sections';

export function IdentityDialog({ open, onOpenChange, user, onLater }: { open: boolean; onOpenChange: (o: boolean) => void; user: IdentityUser | null; onLater?: () => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>How the courts know you</DialogTitle>
          <DialogDescription>Nyaya Setu uses this to find you on the cause lists and to open the right court portals. Everything is optional and you can change it in Settings.</DialogDescription>
        </DialogHeader>
        <IdentityForm user={user} onSaved={() => onOpenChange(false)} submitLabel="Save and continue"
          secondary={<Button type="button" size="sm" variant="ghost" onClick={() => { onLater?.(); onOpenChange(false); }}>Later</Button>} />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted once in the shell: opens the step on the first sign-in, if it applies. */
export function IdentityPrompt() {
  const user = useUser() as IdentityUser | null;
  const india = useCountry().code === 'IN';
  const [dismissed, setDismissed] = React.useState(false);
  const want = !dismissed && shouldPromptIdentity(user, india);
  const later = async () => {
    setDismissed(true);
    await osCall('/profile/identity', { json: { action: 'later' } });
    await pb().collection('users').authRefresh().catch(() => {});
  };
  return <IdentityDialog open={want} onOpenChange={(o) => { if (!o) void later(); }} user={user} onLater={later} />;
}

/** Today, India site: a quiet card until the identity is done. */
export function IdentityCard() {
  const user = useUser() as IdentityUser | null;
  const india = useCountry().code === 'IN';
  const [open, setOpen] = React.useState(false);
  if (!india || !user || identityDone(user)) return null;
  return (
    <Section id="today-identity" title="Your name on cause lists" icon={<BadgeCheck className="size-3.5 text-primary" />}>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
        <p className="min-w-0 flex-1 text-[13.5px] text-muted-foreground">Add how the lists print your name, your enrolment number and your courts, so Nyaya Setu can find your listings.</p>
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Add now</Button>
      </div>
      <IdentityDialog open={open} onOpenChange={setOpen} user={user} />
    </Section>
  );
}
