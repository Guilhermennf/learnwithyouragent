import { useState } from 'react';
import { api, ApiError } from '../lib/api.ts';
import { useApp } from '../lib/app.tsx';
import { Button, Field, Problem, Sheet } from './ui.tsx';

/** For a second computer: join the sync folder, or read a backup, instead of starting from zero. */
export function Join({ onClose }: { onClose: () => void }) {
  const { state, refresh, toast } = useApp(), website = state.on === 'website', [folder, setFolder] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState<ApiError | null>(null);
  const act = async (work: () => Promise<number>, nothing: ApiError) => {
    setBusy(true); setError(null);
    try { if (!await work()) throw nothing; toast('Your plan, cards and talks are here.'); await refresh(); onClose(); } catch (e) { setError(e as ApiError); } finally { setBusy(false); }
  };
  const join = () => act(async () => { await api('/settings', { method: 'PUT', json: { syncDir: folder.trim() } }); return (await api<{ devices: number }>('/sync', { method: 'POST' })).devices; },
    new ApiError('There is no data from this app in this folder yet.', 404, 'On your first computer, open Settings and choose this same folder. Wait until it has synced, then try again.'));
  const read = (file: File) => act(async () => (await api<{ changed: number }>('/import/backup', { method: 'POST', body: await file.text(), type: 'application/json' })).changed, new ApiError('This backup is empty.', 400));
  return (
    <Sheet title="Bring your progress here" onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); void join(); }}>
        {website ? <p>On your computer, open Settings, press <strong>Save</strong> next to Backup, and send that file to this device. Reading it twice changes nothing.</p> : <Field label="Sync folder" hint="The folder you chose in Settings on your other computer. Google Drive, iCloud, Dropbox or Syncthing keeps it the same on both.">{id => <input id={id} value={folder} placeholder="C:\Users\you\My Drive\Learning" onChange={e => setFolder(e.target.value)} />}</Field>}
        <div className="row">{!website && <Button type="submit" disabled={busy || !folder.trim()}>{busy ? 'Reading...' : 'Use this folder'}</Button>}<label className={`btn ${website ? 'btn-solid' : 'btn-line'} file`}>Read a backup file<input type="file" accept=".json" disabled={busy} onChange={e => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ''; }} /></label></div>
        <Problem error={error} />
      </form>
    </Sheet>
  );
}
