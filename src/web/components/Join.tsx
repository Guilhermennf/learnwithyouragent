import { useState } from 'react';
import { t } from '../../shared/i18n.ts';
import { api, ApiError } from '../lib/api.ts';
import { useApp } from '../lib/app.tsx';
import { Button, Field, Problem, Sheet } from './ui.tsx';

/** For a second computer: join the sync folder, or read a backup, instead of starting from zero. */
export function Join({ onClose }: { onClose: () => void }) {
  const { refresh, toast } = useApp(), [folder, setFolder] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState<ApiError | null>(null);
  const act = async (work: () => Promise<number>, nothing: ApiError) => {
    setBusy(true); setError(null);
    try { if (!await work()) throw nothing; toast(t('Your plan, cards and talks are here.')); await refresh(); onClose(); } catch (e) { setError(e as ApiError); } finally { setBusy(false); }
  };
  const join = () => act(async () => { await api('/settings', { method: 'PUT', json: { syncDir: folder.trim() } }); return (await api<{ devices: number }>('/sync', { method: 'POST' })).devices; },
    new ApiError(t('There is no data from this app in this folder yet.'), 404, t('On your first computer, open Settings and choose this same folder. Wait until it has synced, then try again.')));
  const read = (file: File) => act(async () => (await api<{ changed: number }>('/import/backup', { method: 'POST', body: await file.text(), type: 'application/json' })).changed, new ApiError(t('This backup is empty.'), 400));
  return (
    <Sheet title={t('Bring your progress here')} onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); void join(); }}>
        <p>{t('On your first computer, open Settings and save a backup. Then open that file here.')}</p>
        <label className="btn btn-solid file">{t('Open a backup file')}<input type="file" accept=".json" disabled={busy} onChange={e => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ''; }} /></label>
        <Field label={t('Or a sync folder')} hint={t('The folder you chose in Settings on your other computer. Google Drive, iCloud, Dropbox or Syncthing keeps it the same on both.')}>{id => <input id={id} dir="ltr" value={folder} placeholder="C:\Users\you\My Drive\Learning" onChange={e => setFolder(e.target.value)} />}</Field>
        <Button type="submit" look="line" disabled={busy || !folder.trim()}>{busy ? t('Reading...') : t('Use this folder')}</Button>
        <Problem error={error} />
      </form>
    </Sheet>
  );
}
