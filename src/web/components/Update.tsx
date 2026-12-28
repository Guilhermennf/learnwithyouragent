// A newer version of the app: a note on the first screen, and a place in the settings. One button does the rest.
import { useEffect, useRef, useState } from 'react';
import { date, number, t } from '../../shared/i18n.ts';
import type { UpdateStatus } from '../../shared/schema.ts';
import { api, type ApiError } from '../lib/api.ts';
import { go, useData } from '../lib/app.tsx';
import { Button, Notice, Problem } from './ui.tsx';

/** The page stays open while the app behind it is replaced. For a few seconds nobody answers, and when the new version does, the page loads itself again. */
function useUpdate() {
  const { data, reload, set } = useData<UpdateStatus>('/update'), [error, setError] = useState<ApiError | null>(null), version = useRef(''), going = !!data?.going;
  useEffect(() => { if (!going) return; const look = setInterval(() => void reload(), 1000); return () => clearInterval(look); }, [going]);
  useEffect(() => { if (!data) return; version.current ||= data.version; if (version.current !== data.version) location.reload(); }, [data]);
  const act = async (path: string, method: 'POST' | 'PUT', json?: unknown) => { setError(null); try { set(await api<UpdateStatus>(path, { method, json })); } catch (e) { setError(e as ApiError); } };
  return { data, error: error ?? data?.problem ?? null, update: () => act('/update', 'POST'), look: () => act('/update/check', 'POST'), daily: (daily: boolean) => act('/update', 'PUT', { daily }) };
}

const Going = ({ step, part }: NonNullable<UpdateStatus['going']>) => (
  <div className="loading" role="status">
    <p><strong>{step}</strong><small className="mono">{number(part * 100)}%</small></p>
    <progress value={part} max={1} aria-label={step} />
    <p className="hint">{t('Your cards and your plan stay as they are. The app closes and opens again by itself.')}</p>
  </div>
);
const News = ({ page }: { page: string }) => <a href={page} target="_blank" rel="noreferrer">{t('What is new')}</a>;

/** Somebody who says "later" sees it again with the next version. Until then it waits in the settings. */
const LATER = 'update-later', put = () => { try { return localStorage.getItem(LATER); } catch { return null; } };

export function UpdateNotice() {
  const { data, error, update } = useUpdate(), [later, setLater] = useState(put), next = data?.next;
  if (data?.going) return <section className="card"><Going {...data.going} /></section>;
  if (error) return <Problem error={error} onRetry={() => void update()} />;
  if (!next || later === next.version) return null;
  const wait = () => { setLater(next.version); try { localStorage.setItem(LATER, next.version); } catch { /* it still holds until the page closes */ } };
  return (
    <Notice action={<div className="row"><Button small onClick={() => (next.button ? void update() : go('/settings'))}>{t('Update')}</Button><Button small look="plain" onClick={wait}>{t('Later')}</Button></div>}>
      <strong>{t('Version {version} is here.', { version: next.version })}</strong> <News page={next.page} />
    </Notice>
  );
}

export function VersionSection() {
  const { data, error, update, look, daily } = useUpdate(), next = data?.next;
  if (!data) return null;
  return (
    <section>
      <h2>{t('Version')}</h2>
      <div className="card">
        {data.going ? <Going {...data.going} /> : <>
          <div className="setting">
            <span>{next ? t('Version {version} is here.', { version: next.version }) : t('Version {version}', { version: data.version })}
              <small>{next ? <>{t('You have version {version}.', { version: data.version })} <News page={next.page} /></> : data.asked && t('This is the newest one. The app looked on {date}.', { date: date(data.asked, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) })}</small></span>
            {!next ? <Button small look="line" onClick={() => void look()}>{t('Look now')}</Button> : next.button ? <Button small onClick={() => void update()}>{t('Update')}</Button> : !next.command && <a className="btn btn-solid btn-small" href={next.page} target="_blank" rel="noreferrer">{t('Download')}</a>}
          </div>
          {next && !next.button && next.command && <><p className="hint">{t('Close the app, and type this line in a terminal:')}</p><pre className="code" dir="ltr">{next.command}</pre></>}
          <Problem error={error} />
        </>}
        <label className="switch"><input type="checkbox" checked={data.daily} onChange={e => void daily(e.target.checked)} /><span>{t('Look for a new version once a day')}<small>{t('The app asks GitHub for the number of the newest version. It sends nothing about you.')}</small></span></label>
      </div>
    </section>
  );
}
