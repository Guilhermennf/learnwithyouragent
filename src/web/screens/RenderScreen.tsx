// The page the video exporter photographs. It shows one exact moment of a lesson, on request.
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Mark } from '../../shared/cues.ts';
import type { Lesson, Look } from '../../shared/schema.ts';
import { loadTheatre } from '../cast/Cast.tsx';
import { Stage } from '../components/Stage.tsx';
import { api } from '../lib/api.ts';
import { guessMarks } from '../lib/say.ts';

declare global { interface Window { lessonFrame?: (scene: number, t: number, turn: number | null, clock?: number) => boolean; lessonReady?: boolean } }

export function RenderScreen({ topicId, look }: { topicId: string; look: Look }) {
  const [data, setData] = useState<{ lesson: Lesson; marks: (Mark[] | null)[] } | null>(null), [at, setAt] = useState<{ scene: number; t: number; turn: number | null; clock: number }>({ scene: 0, t: 0, turn: null, clock: 0 }), box = useRef<HTMLDivElement>(null), last = useRef('');
  useEffect(() => { void Promise.all([api<{ lesson: Lesson; marks: (Mark[] | null)[] }>(`/topics/${encodeURIComponent(topicId)}/scenes`), document.fonts.ready, look === '3d' && loadTheatre()]).then(([d]) => setData(d)); }, [topicId]);
  useEffect(() => {
    if (!data) return;
    // Returns whether anything changed since the last request, so still moments cost nothing.
    window.lessonFrame = (scene, t, turn, clock = 0) => { flushSync(() => setAt({ scene, t, turn, clock })); const now = box.current!.innerHTML, changed = look === '3d' || now !== last.current; last.current = now; return changed; };
    void document.fonts.load('600 40px "Atkinson Hyperlegible Next Variable"').then(() => { window.lessonReady = true; });
  }, [data, look]);
  return data && <div ref={box} className="render"><Stage look={look} lesson={data.lesson} scene={at.scene} t={at.t} turn={at.turn} clock={at.clock} marks={data.marks[at.scene] ?? guessMarks(data.lesson.scenes[at.scene].say)} /></div>;
}
