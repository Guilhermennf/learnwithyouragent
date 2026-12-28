import type { ReactNode } from 'react';
import { t } from '../../shared/i18n.ts';
import { Icon } from './ui.tsx';
import { UsageMeter } from './Usage.tsx';

/** The top of a page. On a phone it also carries what the sidebar shows on a computer: how much of the AI is used up, and the way to Settings. */
export const PageHead = ({ title, over, lead, back, children }: { title: ReactNode; over?: ReactNode; lead?: ReactNode; back?: [href: string, label: string]; children?: ReactNode }) => (
  <header className="page-head" data-above={back ? 'back' : over ? 'over' : undefined}>
    {back && <a className="back" href={back[0]}><Icon name="back" size={20} />{back[1]}</a>}
    {over && <p className="over">{over}</p>}
    <h1>{title}</h1>
    <div className="page-tools"><UsageMeter small />{!back && <a className="page-gear" href="#/settings" aria-label={t('Settings')}><Icon name="settings" size={24} /></a>}</div>
    {lead && <p className="lead">{lead}</p>}
    {children && <div className="page-actions">{children}</div>}
  </header>
);
