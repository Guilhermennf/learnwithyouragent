import { home } from './home.ts';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { homeFolder } from '../src/server/paths.ts';

const user = (name: string, old: boolean) => { const dir = join(home, name); mkdirSync(old ? join(dir, '.lawyoa') : dir, { recursive: true }); if (old) writeFileSync(join(dir, '.lawyoa', 'plan'), 'three weeks of work'); return dir; };

test('a new name does not lose what the learner did under the old one', () => {
  assert.equal(homeFolder(user('new', false)), join(home, 'new', '.learnwithyouragent'));

  const dir = user('moving', true), moved = homeFolder(dir);
  assert.equal(moved, join(dir, '.learnwithyouragent'));
  assert.equal(readFileSync(join(moved, 'plan'), 'utf8'), 'three weeks of work');
  assert.ok(!existsSync(join(dir, '.lawyoa')));

  mkdirSync(join(dir, '.lawyoa'));
  assert.equal(homeFolder(dir), moved, 'the newer folder is never replaced');
});

test('while the old version still runs, the new one works in the same folder', () => {
  const dir = user('running', true), db = new DatabaseSync(join(dir, '.lawyoa', 'lawyoa.db'));
  db.exec('CREATE TABLE t (x)');
  const now = homeFolder(dir);
  assert.ok(existsSync(join(now, 'plan')), 'never an empty start'); // Windows cannot move an open folder, other systems can
  db.close();
  assert.equal(homeFolder(dir), join(dir, '.learnwithyouragent'), 'the next start moves it');
});
