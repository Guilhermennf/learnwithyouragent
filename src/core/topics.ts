import { later } from '../shared/i18n.ts';
import { sameLanguage } from '../shared/languages.ts';
import { LessonSchema, type Lesson, type Pack, type Profile, type Topic } from '../shared/schema.ts';
import { uid, type DB } from './db.ts';

type Row = { id: string; title: string; grp: string; outcome: string; notes: string; source: Topic['source']; lesson: string | null; lesson_by: string | null };

/** The group of everything that is not from a pack. It is kept in English and translated where it is shown. */
export const YOURS = later('Your topics');

/** The ready-made lessons for a learner, or ''. They are made of whole sentences, so somebody who starts from zero gets none. */
export const packFor = (packs: Pack[], p: Pick<Profile, 'target' | 'purposes' | 'level'>, /** topics that the plan uses already */ used: string[] = []) =>
  (p.level === 'A1' ? '' : packs.find(k => sameLanguage(k.target.code, p.target.code) && (k.purposes.some(x => p.purposes.includes(x)) || k.topics.some(x => used.includes(x.id))))?.id ?? '');

export function topicStore(db: DB, packs: Pack[]) {
  const pack = () => packs.find(p => p.id === db.kv.get<{ packId: string }>('profile')?.packId);
  const toTopic = (r: Row): Topic => ({
    id: r.id, title: r.title, group: r.grp, outcome: r.outcome, notes: r.notes, source: r.source,
    lesson: r.lesson ? JSON.parse(r.lesson) : null, lessonBy: r.lesson_by,
  });

  /** Pack topics first. A lesson your agent wrote replaces the one from the pack. */
  const list = (): Topic[] => {
    const own = new Map(db.all<Row>('SELECT * FROM topics WHERE deleted_at IS NULL ORDER BY created_at').map(r => [r.id, toTopic(r)]));
    const fromPack = (pack()?.topics ?? []).map((t): Topic => own.get(t.id) ?? {
      id: t.id, title: t.title, group: t.group, outcome: t.outcome, notes: '', source: 'pack', lesson: t.lesson, lessonBy: t.lesson ? 'pack' : null,
    });
    const seen = new Set(fromPack.map(t => t.id));
    return [...fromPack, ...[...own.values()].filter(t => !seen.has(t.id))];
  };
  const get = (id: string) => list().find(t => t.id === id) ?? null;

  const create = (t: { title: string; outcome?: string; notes?: string; source: Topic['source'] }): Topic => {
    const now = Date.now(), id = uid();
    db.put('topics', { id, title: t.title.trim(), grp: YOURS, outcome: t.outcome ?? '', notes: t.notes ?? '', source: t.source, lesson: null, lesson_by: null, created_at: now, updated_at: now, deleted_at: null });
    return get(id)!;
  };
  const saveLesson = (id: string, lesson: Lesson, by: string) => {
    const t = get(id);
    if (!t) return null;
    const now = Date.now();
    db.put('topics', {
      id, title: t.title, grp: t.group, outcome: t.outcome || lesson.outcome, notes: t.notes, source: t.source,
      lesson: JSON.stringify(LessonSchema.parse(lesson)), lesson_by: by, created_at: now, updated_at: now, deleted_at: null,
    });
    return get(id);
  };
  const remove = (id: string) => db.patch('topics', id, { deleted_at: Date.now() });
  return { list, get, create, saveLesson, remove, pack };
}
export type TopicStore = ReturnType<typeof topicStore>;
