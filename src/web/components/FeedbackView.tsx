import { useMemo, useState } from 'react';
import { t } from '../../shared/i18n.ts';
import type { Feedback } from '../../shared/schema.ts';
import { sentences } from '../../shared/text.ts';
import { useSaid } from '../lib/app.tsx';
import { Shadower } from './Shadower.tsx';
import { Button, Icon } from './ui.tsx';

export function FeedbackView({ feedback, topicId, sessionId, compact }: { feedback: Feedback; topicId?: string | null; sessionId?: string | null; compact?: boolean }) {
  const said = useSaid(), [shadow, setShadow] = useState(false), lines = useMemo(() => sentences(feedback.improved).map(text => ({ text })), [feedback.improved]);
  return (
    <div className="feedback">
      <h3 className="feedback-head" dir="auto">{feedback.headline}</h3>
      {feedback.worked.length > 0 && <div className="feedback-worked"><h4>{t('What worked')}</h4><ul>{feedback.worked.map((w, i) => <li key={i}><Icon name="check" size={18} /><span dir="auto">{w}</span></li>)}</ul></div>}
      {feedback.structure && <p dir="auto">{feedback.structure}</p>}
      {feedback.fixes.length > 0 ? (
        <ol className="fixes">
          {feedback.fixes.map((f, i) => (
            <li key={i}>
              {f.said && <p className="fix-said"><small>{t('You said')}</small><span {...said}>{f.said}</span></p>}
              <p className="fix-better"><small>{t('Better')}</small><span {...said}>{f.better}</span></p>
              <p className="hint" dir="auto">{f.why}</p>
            </li>
          ))}
        </ol>
      ) : <p className="feedback-clean"><Icon name="check" size={18} />{t('No corrections this time.')}</p>}
      {!!feedback.misheard?.length && <p className="hint">{t('Heard wrong by the computer, not said wrong by you:')} <bdi>{feedback.misheard.map(m => `“${m.heard}” → “${m.meant}”`).join(', ')}</bdi></p>}
      {lines.length > 0 && (
        <div className="improved">
          <h4>{t('Your message, said well')}</h4>
          {shadow ? <Shadower lines={lines} topicId={topicId} sessionId={sessionId} /> : <><p {...said}>{feedback.improved}</p>{!compact && <Button look="tint" icon="shadow" onClick={() => setShadow(true)}>{t('Shadow this version')}</Button>}</>}
        </div>
      )}
      {feedback.next && <p className="feedback-next"><strong>{t('Next round:')}</strong> <bdi>{feedback.next}</bdi></p>}
    </div>
  );
}
