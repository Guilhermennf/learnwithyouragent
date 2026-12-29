import { useState } from 'react';
import { t } from '../../shared/i18n.ts';
import { Button } from './ui.tsx';

/** Removing something takes a second press. */
export function Remove({ label, onConfirm }: { label: string; onConfirm: () => Promise<void> | void }) {
  const [sure, setSure] = useState(false);
  return sure ? <div className="row"><Button small look="ink" onClick={() => void onConfirm()}>{t('Yes, remove it')}</Button><Button small look="plain" onClick={() => setSure(false)}>{t('Keep it')}</Button></div> : <Button small look="plain" icon="trash" onClick={() => setSure(true)}>{label}</Button>;
}
