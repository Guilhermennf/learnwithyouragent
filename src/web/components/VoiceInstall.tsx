// The natural voice and the offline transcriber: one button, and a bar that shows how far the download is.
import { useEffect } from 'react';
import { number, t } from '../../shared/i18n.ts';
import type { VoiceStatus } from '../../shared/schema.ts';
import { api } from '../lib/api.ts';
import { useApp, useData } from '../lib/app.tsx';
import { Button, Problem } from './ui.tsx';

export function VoiceInstall({ here, english }: { here: boolean; english: boolean }) {
  const { refresh, toast } = useApp(), { data: voice, error, reload, set } = useData<VoiceStatus>('/voice'), going = voice?.install;
  const act = async (method: 'POST' | 'DELETE') => { try { set(await api<VoiceStatus>('/voice/install', { method })); } catch { await reload(); } };
  useEffect(() => { if (!going) return; const look = setInterval(() => void reload(), 1000); return () => clearInterval(look); }, [!going]);
  useEffect(() => { if (voice?.transcribe) { toast(english ? t('The natural voice is ready.') : t('The transcriber is ready.')); void refresh(); } }, [voice?.transcribe]);
  return (
    <div className="card">
      <div><strong>{english ? t('Natural voice and transcriber') : t('Transcriber')}</strong><p className="hint">{english ? t('This computer reads every text with a natural voice and writes down what you say. It works without internet. Free, about 600 MB, one time.') : t('This computer writes down what you say. It works without internet. Free, about 600 MB, one time.')}</p></div>
      {going ? (
        <div className="loading" role="status">
          <p><strong>{going.step}</strong><small className="mono">{number(going.part * 100)}%</small></p>
          <progress value={going.part} max={1} aria-label={going.step} />
          <div className="row"><span className="hint">{t('This takes a few minutes. You can go on learning.')}</span>{here && <Button small look="plain" onClick={() => void act('DELETE')}>{t('Cancel')}</Button>}</div>
        </div>
      ) : <>
        <Problem error={error ?? voice?.problem ?? null} />
        {here ? <div className="row"><Button look="tint" disabled={!voice} onClick={() => void act('POST')}>{voice?.problem ? t('Try again') : t('Install')}</Button></div> : <p className="hint">{t('Install it on your computer, in these same settings.')}</p>}
      </>}
    </div>
  );
}
