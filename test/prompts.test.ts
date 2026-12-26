// What an AI is told about the learner. The answers are tested in evals, this only checks that nobody gets the wrong instructions.
import { profile } from './home.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coach, lessonPrompt } from '../src/core/prompts.ts';
import { firstLanguages, LANGUAGES } from '../src/shared/languages.ts';

const topic = { title: 'At the hotel', outcome: 'Check in', notes: '' }, traveller = { ...profile, level: 'A1' as const, purposes: ['travel' as const], explain: 'native' as const, target: { code: 'fr-FR', name: 'French' } };

test('explanations come in the language that the learner chose', () => {
  assert.match(coach(profile), /Write in English only/);
  assert.match(coach(traveller), /Use two languages\. In French: .+\n.*In Portuguese:/);
});

test('a beginner gets a short lesson with short sentences, and no words of an office', () => {
  const short = lessonPrompt(traveller, topic), long = lessonPrompt(profile, topic);
  assert.match(short, /3 to 7 words/);
  assert.match(short, /80 to 130 words/);
  assert.match(long, /200 to 280 words/);
  assert.match(coach(traveller), /beginner/);
  assert.doesNotMatch(coach(traveller) + short, /at work|colleague|senior/);
  assert.match(coach(profile), /really talk at work/);
});

test('the first screen guesses both languages from the device', () => {
  const guess = (...device: string[]) => { const { native, target } = firstLanguages(device); return [native.code, target.code]; };
  assert.deepEqual(guess('pt-BR', 'pt', 'en-US'), ['pt-BR', 'en-US']);
  assert.deepEqual(guess('en-GB', 'en'), ['en-US', 'es-ES'], 'who speaks English learns another language');
  assert.deepEqual(guess('en-US', 'de'), ['de-DE', 'en-US'], 'a device in English often belongs to somebody who is learning it');
  assert.deepEqual(guess('xx'), ['en-US', 'es-ES']);
  assert.equal(new Set(LANGUAGES.map(l => l.code)).size, LANGUAGES.length);
});
