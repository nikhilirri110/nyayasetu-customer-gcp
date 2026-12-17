// Model call lanes: interactive work (chat, voice and quick answers) never
// queues behind bulk work (reviews, ingest, graphs), and within a lane no one
// firm can hold every slot. The waiter whose firm has the fewest calls running
// goes next, so a 500-document review shares the lane with everyone else.
import { AsyncLocalStorage } from 'node:async_hooks';

export type Lane = 'interactive' | 'bulk';

/** Who a model call is for; set around plan steps, chat answers and jobs. */
export const llmScope = new AsyncLocalStorage<{ firm?: string; lane?: Lane }>();

const INTERACTIVE = /^(chat|quick|intake|voice|ask)\b/;
export const laneFor = (purpose: string, scoped?: Lane): Lane => scoped || (INTERACTIVE.test(purpose) ? 'interactive' : 'bulk');

export class FairLane {
  private active = 0;
  private byFirm = new Map<string, number>();
  private waiting: { firm: string; go: () => void }[] = [];
  constructor(readonly max: number, readonly perFirm: number) {}

  get running() { return this.active; }
  get queued() { return this.waiting.length; }

  private fits(firm: string) {
    return this.active < this.max && (!firm || (this.byFirm.get(firm) || 0) < this.perFirm);
  }

  private take(firm: string) {
    this.active++;
    if (firm) this.byFirm.set(firm, (this.byFirm.get(firm) || 0) + 1);
  }

  private release(firm: string) {
    this.active--;
    if (firm) {
      const n = (this.byFirm.get(firm) || 1) - 1;
      if (n) this.byFirm.set(firm, n); else this.byFirm.delete(firm);
    }
    this.pump();
  }

  private pump() {
    while (this.active < this.max) {
      let best = -1, load = Infinity;
      for (let i = 0; i < this.waiting.length; i++) {
        const f = this.waiting[i].firm;
        if (!this.fits(f)) continue;
        const l = f ? this.byFirm.get(f) || 0 : 0;
        if (l < load) { best = i; load = l; }
      }
      if (best < 0) return;
      const [w] = this.waiting.splice(best, 1);
      this.take(w.firm);
      w.go();
    }
  }

  async run<T>(firm: string, fn: () => Promise<T>): Promise<T> {
    if (!this.waiting.length && this.fits(firm)) this.take(firm);
    else await new Promise<void>((go) => { this.waiting.push({ firm, go }); this.pump(); });
    try { return await fn(); } finally { this.release(firm); }
  }
}

export function makeLanes(bulk: number, interactive: number, perFirm: number) {
  const lanes: Record<Lane, FairLane> = {
    bulk: new FairLane(Math.max(1, bulk), Math.max(1, Math.min(perFirm, bulk))),
    interactive: new FairLane(Math.max(1, interactive), Math.max(1, Math.min(perFirm, interactive))),
  };
  return <T>(purpose: string, fn: () => Promise<T>): Promise<T> => {
    const s = llmScope.getStore();
    return lanes[laneFor(purpose, s?.lane)].run(s?.firm || '', fn);
  };
}
