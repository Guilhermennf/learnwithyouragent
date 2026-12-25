import { useMemo, useState } from 'react';
import type { Feedback } from '../../shared/schema.ts';
import { sentences } from '../../shared/text.ts';
import { Shadower } from './Shadower.tsx';
import { Button, Icon } from './ui.tsx';

export function FeedbackView({ feedback, topicId, sessionId, compact }: { feedback: Feedback; topicId?: string | null; sessionId?: string | null; compact?: boolean }) {
  const [shadow, setShadow] = useState(false), lines = useMemo(() => sentences(feedback.improved).map(text => ({ text })), [feedback.improved]);
  return (
    <div className="feedback">
      <h3 className="feedback-head">{feedback.headline}</h3>
      {feedback.worked.length > 0 && <div className="feedback-worked"><h4>What worked</h4><ul>{feedback.worked.map((w, i) => <li key={i}><Icon name="check" size={18} />{w}</li>)}</ul></div>}
      {feedback.structure && <p>{feedback.structure}</p>}
      {feedback.fixes.length > 0 ? (
        <ol className="fixes">
          {feedback.fixes.map((f, i) => (
            <li key={i}>
              {f.said && <p className="fix-said"><small>You said</small>{f.said}</p>}
              <p className="fix-better"><small>Say</small>{f.better}</p>
              <p className="hint">{f.why}</p>
            </li>
          ))}
        </ol>
      ) : <p className="feedback-clean"><Icon name="check" size={18} />No corrections this time.</p>}
      {!!feedback.misheard?.length && <p className="hint">Heard wrong by the computer, not said wrong by you: {feedback.misheard.map(m => `“${m.heard}” for “${m.meant}”`).join(', ')}.</p>}
      {lines.length > 0 && (
        <div className="improved">
          <h4>Your message, said well</h4>
          {shadow ? <Shadower lines={lines} topicId={topicId} sessionId={sessionId} /> : <><p>{feedback.improved}</p>{!compact && <Button look="tint" icon="shadow" onClick={() => setShadow(true)}>Shadow this version</Button>}</>}
        </div>
      )}
      {feedback.next && <p className="feedback-next"><strong>Next round:</strong> {feedback.next}</p>}
    </div>
  );
}
