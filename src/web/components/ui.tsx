import { Fragment, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { date, t } from '../../shared/i18n.ts';
import type { ApiError } from '../lib/api.ts';

const ICONS = {
  today: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM10 8.5v7l5.5-3.5z',
  shadow: 'M4 9h11M9 15h11',
  topics: 'M5 5h14v5H5zM5 14h14v5H5z',
  cards: 'M7 4h13v12M4 8h12v12H4z',
  progress: 'M5 20v-8M12 20V4M19 20v-5',
  settings: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM10.3 3.5h3.4l.6 2.5 1.7 1 2.5-.7 1.7 2.9-1.9 1.8v2l1.9 1.8-1.7 2.9-2.5-.7-1.7 1-.6 2.5h-3.4l-.6-2.5-1.7-1-2.5.7-1.7-2.9L5.7 13v-2L3.8 9.2l1.7-2.9 2.5.7 1.7-1z',
  play: 'M8 5v14l11-7z',
  pause: 'M8 5v14M16 5v14',
  stop: 'M7 7h10v10H7z',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  next: 'M5 12h14M13 6l6 6-6 6',
  back: 'M15 5l-7 7 7 7',
  chevron: 'M9.5 6l6 6-6 6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  undo: 'M4 9h10a6 6 0 0 1 0 12H9M4 9l5-5M4 9l5 5',
  film: 'M3 5h18v14H3zM8 5v14M16 5v14M3 12h18',
  loop: 'M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5',
  spark: 'M12 3v6M12 15v6M3 12h6M15 12h6',
  download: 'M12 4v11M7 10l5 5 5-5M4 20h16',
  upload: 'M12 16V5M7 10l5-5 5 5M4 20h16',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  headphones: 'M4 15v-2a8 8 0 0 1 16 0v2M4 15h3v5H4zM17 15h3v5h-3z',
  more: 'M5.5 12h.01M12 12h.01M18.5 12h.01',
} as const;
export type IconName = keyof typeof ICONS;

export const Icon = ({ name, size = 20 }: { name: IconName; size?: number }) => (
  <svg className={`icon icon-${name}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={ICONS[name]} />
  </svg>
);

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { /** solid is the one main action of a view, voice starts your own voice, ink removes something */ look?: 'solid' | 'tint' | 'line' | 'plain' | 'voice' | 'ink'; icon?: IconName; small?: boolean };
export const Button = ({ look = 'solid', icon, small, className = '', children, ...rest }: ButtonProps) => (
  <button type="button" className={`btn btn-${look} ${small ? 'btn-small' : ''} ${children ? '' : 'btn-round'} ${className}`} {...rest}>
    {icon && <Icon name={icon} size={small ? 17 : 20} />}{children && <span>{children}</span>}
  </button>
);

const RATES = [0.75, 0.9, 1, 1.15];
/** One small button, as in a podcast player: every press is the next speed. */
export function Speed({ rate, onChange }: { rate: number; onChange: (rate: number) => void }) {
  const nearest = RATES.reduce((a, b) => (Math.abs(b - rate) < Math.abs(a - rate) ? b : a));
  return <Button small look="line" className="mono" aria-label={t('Speed {rate}', { rate })} onClick={() => onChange(RATES[(RATES.indexOf(nearest) + 1) % RATES.length])}>{rate}x</Button>;
}

/** A translated sentence with something inside: <b>bold</b> and <code>code</code> work by themselves, any other mark through `parts`. */
export const Rich = ({ children, parts = {} }: { children: string; parts?: Record<string, (inside: string) => ReactNode> }) => children.split(/(<(\w+)>.*?<\/\2>)/gs).map((piece, i) => {
  if (i % 3 === 2) return null; // the name of the mark, which the pattern also gives back
  const mark = i % 3 === 1 ? piece.match(/^<(\w+)>(.*)<\/\1>$/s) : null;
  return <Fragment key={i}>{!mark ? piece : parts[mark[1]]?.(mark[2]) ?? (mark[1] === 'code' ? <code>{mark[2]}</code> : <strong>{mark[2]}</strong>)}</Fragment>;
});

/** Whether the text is now on the clipboard. Browsers keep the first way for safe addresses. The old way also works on a phone that visits the computer, and if both fail, the text is at least selected in its box. */
export async function copyText(text: string, box: HTMLTextAreaElement | null) {
  try { await navigator.clipboard.writeText(text); return true; } catch { box?.select(); return document.execCommand('copy'); }
}

/** A prompt for an AI outside of this app. People can read all of it, and one button copies it. */
export function CopyPrompt({ text, rows = 4 }: { text: string; rows?: number }) {
  const [copied, setCopied] = useState(false), box = useRef<HTMLTextAreaElement>(null);
  return <>
    <textarea ref={box} readOnly rows={rows} dir="auto" value={text} aria-label={t('Prompt for your AI')} onFocus={e => e.target.select()} />
    <Button small look={copied ? 'line' : 'solid'} icon={copied ? 'check' : 'copy'} onClick={() => void copyText(text, box.current).then(setCopied)}>{copied ? t('Copied') : t('Copy prompt')}</Button>
  </>;
}

export const Key = ({ children }: { children: ReactNode }) => <kbd>{children}</kbd>;

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div className="field"><label htmlFor={id}>{label}</label>{children(id)}{hint && <p className="hint">{hint}</p>}</div>;
}

type Option<T> = { value: T; label: string; hint?: string; disabled?: boolean; /** a button or link that belongs to this row */ action?: ReactNode };
/** One choice out of a few. Real radio buttons, so arrow keys and screen readers work. */
export function Choice<T extends string | number>({ label, options, value, onChange, look = 'rows' }: { label: string; options: Option<T>[]; value: T; onChange: (v: T) => void; look?: 'rows' | 'bar' }) {
  const name = useId();
  return (
    <fieldset className={`choice choice-${look}`}>
      <legend className={look === 'bar' ? 'sr' : ''}>{label}</legend>
      {options.map(o => (
        <div key={String(o.value)} className="choice-item" data-action={!!o.action}>
          <label data-on={o.value === value} data-off={!!o.disabled}>
            <input type="radio" name={name} checked={o.value === value} disabled={o.disabled} onChange={() => onChange(o.value)} />
            <span>{o.label}{o.hint && <small>{o.hint}</small>}</span>
          </label>
          {o.action}
        </div>
      ))}
    </fieldset>
  );
}

export function Checks<T extends string>({ label, options, value, onChange }: { label: string; options: Option<T>[]; value: T[]; onChange: (v: T[]) => void }) {
  return (
    <fieldset className="checks">
      <legend>{label}</legend>
      <div>
        {options.map(o => {
          const on = value.includes(o.value);
          return (
            <label key={o.value} data-on={on}>
              <input type="checkbox" checked={on} onChange={() => onChange(on ? value.filter(v => v !== o.value) : [...value, o.value])} />{o.label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function Sheet({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    const field = matchMedia('(pointer: fine)').matches && d.querySelector<HTMLElement>('textarea, select, input:not([type=file], [type=checkbox], [type=radio])');
    (field || d.querySelector<HTMLElement>('h2')!).focus(); // ready to type with a keyboard; on a phone nothing jumps up, and the ring is not on the close button
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} className={`sheet ${wide ? 'sheet-wide' : ''}`} aria-label={title} onCancel={e => { e.preventDefault(); onClose(); }} onPointerDown={e => { if (e.target === ref.current) onClose(); }}>
      <div className="sheet-body">
        <header><h2 tabIndex={-1}>{title}</h2><Button small look="line" icon="close" aria-label={t('Close')} onClick={onClose} /></header>
        {children}
      </div>
    </dialog>
  );
}

export const Problem = ({ error, onRetry, action = t('Try again') }: { error: Pick<ApiError, 'message' | 'hint'> | null; onRetry?: () => void; action?: string }) => error && (
  <div className="problem" role="alert">
    <p><strong>{error.message}</strong>{error.hint && <> {error.hint}</>}</p>
    {onRetry && <Button small look="line" onClick={onRetry}>{action}</Button>}
  </div>
);

/** Something worth knowing, with at most one thing to do about it. */
export const Notice = ({ children, action, short }: { children: ReactNode; action?: ReactNode; short?: boolean }) => <div className="notice" data-short={short}><p>{children}</p>{action}</div>;

/** The top of a page. On a phone it also carries the way to Settings, which the tab bar has no room for. */
export const PageHead = ({ title, over, lead, back, children }: { title: ReactNode; over?: ReactNode; lead?: ReactNode; back?: [href: string, label: string]; children?: ReactNode }) => (
  <header className="page-head">
    {back && <a className="back" href={back[0]}><Icon name="back" size={20} />{back[1]}</a>}
    <div>{over && <p className="over">{over}</p>}<h1>{title}</h1></div>
    {!back && <a className="page-gear" href="#/settings" aria-label={t('Settings')}><Icon name="settings" size={24} /></a>}
    {lead && <p className="lead">{lead}</p>}
    {children && <div className="page-actions">{children}</div>}
  </header>
);

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="empty"><h3>{title}</h3>{children}</div>;

export const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
export const day = (at: number) => date(at, { day: 'numeric', month: 'short' });

/** Two offset bars: the voice you follow, and yours a moment later. */
export const Logo = ({ size = 28 }: { size?: number }) => (
  <svg className="logo" width={size} height={size} viewBox="0 0 28 28" aria-hidden="true"><rect className="logo-model" x="1" y="5" width="20" height="7" rx="3.5" /><rect className="logo-voice" x="7" y="16" width="20" height="7" rx="3.5" /></svg>
);
