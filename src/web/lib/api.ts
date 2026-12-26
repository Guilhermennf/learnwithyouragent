import { locale, t } from '../../shared/i18n.ts';
import type { Job } from '../../shared/schema.ts';
import { place } from './place.ts';

export class ApiError extends Error {
  hint?: string; status: number; /** the agent whose sign-in would solve this */ signIn?: string;
  constructor(message: string, status: number, hint?: string, signIn?: string) { super(message); this.status = status; this.hint = hint; this.signIn = signIn; }
}

type Options = { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; json?: unknown; body?: BodyInit; type?: string; signal?: AbortSignal };

export async function api<T>(path: string, o: Options = {}): Promise<T> {
  const method = o.method ?? (o.json !== undefined || o.body !== undefined ? 'POST' : 'GET');
  const res = await place.send(`/api${path}`, {
    method, signal: o.signal, body: o.json !== undefined ? JSON.stringify(o.json) : o.body,
    headers: { 'x-language': locale(), ...(method === 'GET' ? {} : { 'x-app': '1' }), ...(o.json !== undefined ? { 'content-type': 'application/json' } : o.type ? { 'content-type': o.type } : {}) },
  }).catch((e: Error) => { if (e.name === 'AbortError') throw e; throw new ApiError(t('The app is not running.'), 0, t('Start it again on your computer, then reload this page.')); });
  const data = await res.json().catch(() => null) as { error?: string; hint?: string } | null;
  if (!res.ok) throw new ApiError(data?.error ?? t('Something went wrong ({code}).', { code: res.status }), res.status, data?.hint);
  return data as T;
}

export const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/** Follows a job until it ends. The caller sees every step, including "paste an answer here". */
export async function follow<T>(job: Job, onChange: (job: Job) => void): Promise<T> {
  for (;;) {
    onChange(job);
    if (job.status === 'done') return job.result as T;
    if (job.status === 'error') throw new ApiError(job.error ?? t('It did not work.'), 500, job.hint, job.signIn);
    await wait(700);
    job = await api<Job>(`/jobs/${job.id}`);
  }
}
