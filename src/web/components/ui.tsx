import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { ApiError } from '../lib/api.ts';

const ICONS = {
  today: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM10 8.5v7l5.5-3.5z',
  shadow: 'M4 9h11M9 15h11',
  topics: 'M5 5h14v5H5zM5 14h14v5H5z',
  cards: 'M7 4h13v12M4 8h12v12H4z',
  progress: 'M5 20v-8M12 20V4M19 20v-5',
  settings: 'M4 7h8M18 7h2M4 17h2M12 17h8M15 4.5v5M9 14.5v5',
  play: 'M8 5v14l11-7z',
  pause: 'M8 5v14M16 5v14',
  stop: 'M7 7h10v10H7z',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  next: 'M5 12h14M13 6l6 6-6 6',
  back: 'M19 12H5M11 6l-6 6 6 6',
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
  headphones: 'M4 15v-2a8 8 0 0 1 16 0v2M4 15h3v5H4zM17 15h3v5h-3z',
} as const;
export type IconName = keyof typeof ICONS;

export const Icon = ({ name, size = 20 }: { name: IconName; size?: number }) => (
  <svg className={`icon icon-${name}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={ICONS[name]} />
  </svg>
);

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { look?: 'solid' | 'line' | 'plain' | 'model' | 'voice'; icon?: IconName; small?: boolean };
export const Button = ({ look = 'solid', icon, small, className = '', children, ...rest }: ButtonProps) => (
  <button type="button" className={`btn btn-${look} ${small ? 'btn-small' : ''} ${className}`} {...rest}>
    {icon && <Icon name={icon} size={small ? 17 : 20} />}{children && <span>{children}</span>}
  </button>
);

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
    if (matchMedia('(pointer: fine)').matches) d.querySelector<HTMLElement>('textarea, select, input:not([type=file], [type=checkbox])')?.focus(); // ready to type, not on the close button
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} className={`sheet ${wide ? 'sheet-wide' : ''}`} aria-label={title} onCancel={e => { e.preventDefault(); onClose(); }} onPointerDown={e => { if (e.target === ref.current) onClose(); }}>
      <div className="sheet-body">
        <header><h2>{title}</h2><Button look="plain" icon="close" aria-label="Close" onClick={onClose} /></header>
        {children}
      </div>
    </dialog>
  );
}

export const Problem = ({ error, onRetry, action = 'Try again' }: { error: Pick<ApiError, 'message' | 'hint'> | null; onRetry?: () => void; action?: string }) => error && (
  <div className="problem" role="alert">
    <p><strong>{error.message}</strong>{error.hint && <> {error.hint}</>}</p>
    {onRetry && <Button small look="line" onClick={onRetry}>{action}</Button>}
  </div>
);

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="empty"><h3>{title}</h3>{children}</div>;

export const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
export const day = (at: number) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Two offset bars: the voice you follow, and yours a moment later. */
export const Logo = ({ size = 28 }: { size?: number }) => (
  <svg className="logo" width={size} height={size} viewBox="0 0 28 28" aria-hidden="true"><rect className="logo-model" x="1" y="5" width="20" height="7" rx="3.5" /><rect className="logo-voice" x="7" y="16" width="20" height="7" rx="3.5" /></svg>
);
