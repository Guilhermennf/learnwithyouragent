// The learner's own app on a phone: the address and the QR code on the computer, and the first screen on the phone.
import { useEffect, useRef, useState } from 'react';
import { date, t } from '../../shared/i18n.ts';
import type { PhoneInfo } from '../../shared/schema.ts';
import { api, type ApiError } from '../lib/api.ts';
import { useApp, useData } from '../lib/app.tsx';
import { Button, Choice, day, Logo, Problem, Rich, Sheet } from './ui.tsx';

const hour = (at: number) => date(at, { hour: '2-digit', minute: '2-digit' });
const used = (at: number) => { const minutes = Math.round((Date.now() - at) / 60_000); return minutes < 3 ? t('In use now') : minutes < 60 ? t('Last used {count} minutes ago', { count: minutes }) : t('Last used: {when}', { when: minutes < 1440 ? hour(at) : day(at) }); };

/** In Settings, on the computer. */
export function PhoneSection() {
  const { state } = useApp(), { data, error, reload, set } = useData<PhoneInfo>('/phone'), [open, setOpen] = useState(false);
  const act = async (path: string, method: 'POST' | 'DELETE') => set(await api<PhoneInfo>(path, { method }));
  const on = data?.link.state === 'on';
  return (
    <section id="phone">
      <h2>{t('On your phone')}</h2>
      <div className="card">
        <p>{t('Use this same app on your phone or tablet, with your AI, your cards and the microphone. This computer does the work, so it must be on, with the app running.')}</p>
        <Problem error={error} onRetry={() => void reload()} />
        {on && <div className="setting"><span>{t('The link is on')}<small className="address" dir="ltr">{data.link.url}</small></span><Button small look="line" onClick={() => void act('/phone/close', 'POST')}>{t('Turn off')}</Button></div>}
        {data?.devices.map(d => <div className="setting" key={d.id}><span>{d.name}<small>{used(d.seenAt)}</small></span><Button small look="line" aria-label={t('Remove {name}', { name: d.name })} onClick={() => void act(`/phone/devices/${d.id}`, 'DELETE')}>{t('Remove')}</Button></div>)}
        {data && <div className="row"><Button look="tint" onClick={() => setOpen(true)}>{on ? t('Connect a device') : t('Open on my phone')}</Button></div>}
      </div>
      {!state.voice.transcribe && <p className="hint">{t('For an iPhone, first install the natural voice and the transcriber, under Voice. An iPhone can record you, but often it cannot write down what you say. Then this computer does it.')}</p>}
      {open && data && <PhoneSheet info={data} set={set} onClose={() => { setOpen(false); void reload(); }} />}
    </section>
  );
}

function PhoneSheet({ info, set, onClose }: { info: PhoneInfo; set: (info: PhoneInfo) => void; onClose: () => void }) {
  const { link, invite, devices, programs } = info, [error, setError] = useState<ApiError | null>(null), [picked, setPicked] = useState(link.program ?? programs.find(p => p.found)?.id ?? programs[0].id);
  const [before, setBefore] = useState(() => new Set(devices.map(d => d.id))), asked = useRef(false);
  const program = programs.find(p => p.id === (link.program ?? picked))!, joined = devices.find(d => !before.has(d.id));
  const act = async (path: string) => { try { set(await api<PhoneInfo>(path, { method: 'POST' })); setError(null); } catch (e) { setError(e as ApiError); } };
  const invites = () => act('/phone/invite');

  // The program, the learner and the phone all change this from outside, so the sheet keeps looking.
  useEffect(() => { const look = setInterval(() => { api<PhoneInfo>('/phone').then(set, () => {}); }, 1200); return () => clearInterval(look); }, []);
  // The code appears by itself as soon as the address works.
  useEffect(() => { if (link.state !== 'on') asked.current = false; else if (!asked.current) { asked.current = true; void invites(); } }, [link.state]);

  if (joined) return (
    <Sheet title={t('Connected')} onClose={onClose}>
      <p><Rich>{t('<b>{device}</b> now shows your app. It stays connected until you remove it in Settings.', { device: joined.name })}</Rich></p>
      <p className="hint">{t('For an icon on the phone, press Share in its browser, then “Add to Home Screen”. On an iPhone the icon is an app of its own, so it asks for six digits once. “Connect another” shows them.')}</p>
      <div className="row"><Button onClick={onClose}>{t('Done')}</Button><Button look="line" onClick={() => { setBefore(new Set(devices.map(d => d.id))); void invites(); }}>{t('Connect another')}</Button></div>
    </Sheet>
  );
  if (link.state === 'on') return (
    <Sheet title={t('Scan this with your phone')} onClose={onClose}>
      {invite ? <>
        <QrCode text={invite.url} />
        <p>{t('Open the camera of your phone and point it at the code. It works once, until {time}.', { time: hour(invite.until) })}{program.phone && <> <strong>{program.phone}</strong></>}</p>
        <p><Rich parts={{ a: x => <span className="address" dir="ltr">{x}</span>, n: x => <strong className="mono digits" dir="ltr">{x}</strong> }}>{t('No camera? Open <a>{address}</a> and type <n>{digits}</n>', { address: link.url!, digits: `${invite.code.slice(0, 3)} ${invite.code.slice(3)}` })}</Rich></p>
      </> : <><p>{t('This code is too old. Make a new one.')}</p><div className="row"><Button onClick={() => void invites()}>{t('New code')}</Button></div></>}
      {link.note && <p className="hint">{link.note}</p>}
      <Problem error={error} />
    </Sheet>
  );
  return (
    <Sheet title={t('Open on my phone')} onClose={onClose}>
      {link.state === 'starting' ? (
        <>
          <div className="job" role="status"><span className="job-bars" aria-hidden="true"><i /><i /></span><p><strong>{t('One moment...')}</strong><small>{link.note}</small></p><Button small look="plain" onClick={() => void act('/phone/close')}>{t('Cancel')}</Button></div>
          {link.allow && <div className="row"><a className="btn btn-solid" href={link.allow} target="_blank" rel="noreferrer">{t('Allow it at Tailscale')}</a></div>}
        </>
      ) : (
        <>
          <p>{t('Your phone needs an address for this computer. One of these free programs makes it.')}</p>
          <Problem error={link.error ? { message: link.error, hint: link.hint } : error} />
          <Choice label={t('Program')} value={picked} onChange={setPicked} options={programs.map(p => ({ value: p.id, label: p.label, hint: `${p.about} ${p.phone}`, action: p.found ? undefined : <a className="btn btn-line btn-small" href={p.site} target="_blank" rel="noreferrer" aria-label={t('Get {program}', { program: p.label })}>{t('Get it')}</a> }))} />
          <p className="hint">{programs.find(p => p.id === picked)?.public ? t('This address is on the public internet. Only devices that you connect can open the app, but what you say travels through the servers of this company.') : t('Only your own devices can reach this address. It contains the name of this computer, and that name appears in a public list of certificates.')}</p>
          <div className="row"><Button disabled={!programs.find(p => p.id === picked)?.found} onClick={() => void act(`/phone/open/${picked}`)}>{t('Make the QR code')}</Button>{!programs.some(p => p.found) && <span className="hint">{t('Install one first. This page sees it by itself.')}</span>}</div>
        </>
      )}
    </Sheet>
  );
}

/** Always dark on white, because many cameras cannot read the opposite. */
export function QrCode({ text }: { text: string }) {
  const [drawing, setDrawing] = useState<{ size: number; path: string } | null>(null);
  useEffect(() => {
    let live = true;
    void import('qrcode-generator').then(({ default: qrcode }) => {
      const code = qrcode(0, 'M'); code.addData(text); code.make();
      const size = code.getModuleCount(); let path = '';
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (code.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
      if (live) setDrawing({ size, path });
    });
    return () => { live = false; };
  }, [text]);
  return <svg className="qr" viewBox={drawing ? `-4 -4 ${drawing.size + 8} ${drawing.size + 8}` : '0 0 1 1'} role="img" aria-label={t('QR code for your phone')}>{drawing && <path d={drawing.path} shapeRendering="crispEdges" />}</svg>;
}

/** In Settings, on the phone itself. */
export const ThisDevice = () => {
  const [sure, setSure] = useState(false), leave = async () => { await api('/phone/me', { method: 'DELETE' }); location.reload(); };
  return (
    <section>
      <h2>{t('This device')}</h2>
      <div className="card"><p>{t('It is connected to the app on your computer, and works while the app is running there.')}</p>
        <div className="row">{sure ? <><Button small look="ink" onClick={() => void leave()}>{t('Yes, disconnect it')}</Button><Button small look="plain" onClick={() => setSure(false)}>{t('Keep it')}</Button></> : <Button small look="line" onClick={() => setSure(true)}>{t('Disconnect this device')}</Button>}</div>
      </div>
    </section>
  );
};

/** What a phone sees before it is connected. The QR code carries a ticket in the part of the address that is never sent to a server. */
export function Pair() {
  const [ticket] = useState(() => location.hash.match(/^#\/join\/([\w-]+)$/)?.[1]), [code, setCode] = useState(''), [error, setError] = useState<ApiError | null>(null), [busy, setBusy] = useState(!!ticket), sent = useRef(false);
  const join = async (json: { ticket: string } | { code: string }) => { setBusy(true); try { await api('/pair', { json }); location.reload(); } catch (e) { setError(e as ApiError); setBusy(false); } };
  useEffect(() => { if (!ticket || sent.current) return; sent.current = true; history.replaceState(null, '', '#/'); void join({ ticket }); }, [ticket]);
  if (busy && ticket && !error) return <main className="pair"><Logo size={44} /><p className="quiet">{t('Connecting this phone...')}</p></main>;
  return (
    <main className="pair">
      <Logo size={44} /><h1>{t('Connect this phone')}</h1><p>{t('On your computer, open Settings and press “Open on my phone”. Scan the code there, or type its six digits here.')}</p>
      <form onSubmit={e => { e.preventDefault(); void join({ code }); }}><input aria-label={t('Six digits')} dir="ltr" className="mono" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} autoFocus={!ticket} onChange={e => setCode(e.target.value)} /><Button type="submit" disabled={busy || code.replace(/\D/g, '').length !== 6}>{t('Connect')}</Button></form>
      <Problem error={error} />
    </main>
  );
}
