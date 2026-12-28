// Agent work takes seconds to a minute, so every call becomes a job the browser can watch, answer or cancel.
import type { Job } from '../shared/schema.ts';
import { uid } from './db.ts';

type Live = Job & { abort: AbortController; answer?: (text: string) => void };
export type JobContext = { signal: AbortSignal; agent: (name: string) => void; paste: (prompt: string, note?: string) => Promise<string> };

export class HintError extends Error {
  hint: string; signIn?: string;
  /** `signIn` names an agent that is signed out, so the screen can offer to fix it on the spot. */
  constructor(message: string, hint: string, signIn?: string) { super(message); this.hint = hint; this.signIn = signIn; }
}

export function jobRunner() {
  const jobs = new Map<string, Live>();
  const view = ({ abort: _, answer: __, ...job }: Live): Job => job;

  const start = (label: string, work: (ctx: JobContext) => Promise<unknown>, note?: string): Job => {
    for (const [id, j] of jobs) if (Date.now() - j.startedAt > 3_600_000) jobs.delete(id);
    const job: Live = { id: uid(), label, status: 'running', agent: '', startedAt: Date.now(), note, abort: new AbortController() };
    jobs.set(job.id, job);
    const paste = (prompt: string, note?: string) => new Promise<string>((resolve, reject) => {
      job.status = 'paste'; job.prompt = prompt; job.note = note;
      job.answer = text => { job.status = 'running'; job.answer = undefined; resolve(text); };
      job.abort.signal.addEventListener('abort', () => reject(new Error('Cancelled')), { once: true });
    });
    work({ signal: job.abort.signal, agent: name => { job.agent = name; }, paste }).then(
      result => { job.status = 'done'; job.result = result; },
      (e: Error) => { job.status = 'error'; job.error = job.abort.signal.aborted ? 'Cancelled' : e.message; if (e instanceof HintError) { job.hint = e.hint; job.signIn = e.signIn; } },
    );
    return view(job);
  };
  return {
    start,
    get: (id: string) => { const j = jobs.get(id); return j ? view(j) : null; },
    /** whether something would be lost if the app ended now */
    busy: () => [...jobs.values()].some(j => j.status === 'running'),
    answer: (id: string, text: string) => { const j = jobs.get(id); if (!j?.answer) return false; j.answer(text); return true; },
    cancel: (id: string) => { const j = jobs.get(id); if (!j) return false; j.abort.abort(); return true; },
  };
}
export type Jobs = ReturnType<typeof jobRunner>;
