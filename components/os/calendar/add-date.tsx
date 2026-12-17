'use client';
// "Add hearing": a hearing or date on one of the lawyer's matters, confirmed
// from the start because a lawyer entered it.
import * as React from 'react';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { osApi } from '@/lib/os/pb';
import { useShellData } from '@/components/os/shell/shell-data';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { terms } from '@/lib/os/country';

const KINDS: [string, string][] = [['hearing', 'Hearing'], ['filing', 'Filing deadline'], ['other', 'Other date']];

export function AddDateDialog({ open, onOpenChange, defaultMatter, defaultDay, onAdded }: { open: boolean; onOpenChange: (o: boolean) => void; defaultMatter?: string; defaultDay?: Date; onAdded: () => void }) {
  const { matters } = useShellData();
  const [matter, setMatter] = React.useState(defaultMatter || '');
  const [kind, setKind] = React.useState('hearing');
  const [title, setTitle] = React.useState('');
  const [date, setDate] = React.useState('');
  const [time, setTime] = React.useState('10:30');
  const [court, setCourt] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    const d = defaultDay || new Date();
    setDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
    setMatter(defaultMatter || matters[0]?.id || '');
    // A slot picked on the calendar carries its time.
    if (d.getHours() || d.getMinutes()) setTime(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
    setTitle(''); setCourt(''); setKind('hearing');
  }, [open, defaultDay, defaultMatter, matters]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matter || !date) return;
    setBusy(true);
    try {
      const timed = kind === 'hearing' && time;
      const due = timed ? new Date(`${date}T${time}:00`).toISOString() : date;
      await osApi('/deadlines', { method: 'POST', json: { matter, kind, title: title.trim() || (kind === 'hearing' ? 'Hearing' : 'Deadline'), due, court: court.trim(), all_day: !timed } });
      toast.success(kind === 'hearing' ? 'Hearing added' : 'Date added');
      onAdded();
      onOpenChange(false);
    } catch (err: any) {
      toast.error('Not added', { description: err?.message });
    } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Add a hearing or date</DialogTitle>
            <DialogDescription>It goes on the {terms().matter}, the calendar and the reminders.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>{terms().Matter}</Label>
            <Select value={matter} onValueChange={setMatter}>
              <SelectTrigger className="w-full"><SelectValue placeholder={`Choose a ${terms().matter}`} /></SelectTrigger>
              <SelectContent>{matters.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Kind</Label>
              <Select value={kind} onValueChange={setKind}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{KINDS.map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cal-date">Date</Label>
              <Input id="cal-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            </div>
          </div>
          {kind === 'hearing' && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="cal-time">Time</Label>
                <Input id="cal-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cal-court">Court</Label>
                <Input id="cal-court" value={court} onChange={(e) => setCourt(e.target.value)} placeholder="Court, hall or bench" />
              </div>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="cal-title">What</Label>
            <Input id="cal-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === 'hearing' ? 'e.g. Final arguments' : 'e.g. File rejoinder'} />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy || !matter || !date}>{busy && <Loader2 className="animate-spin" />}Add</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
