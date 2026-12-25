import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTranscript, videoId } from '../src/server/clips.ts';

test('finds the video in every kind of YouTube link, and nowhere else', () => {
  const id = 'dQw4w9WgXcQ';
  for (const url of [id, `https://www.youtube.com/watch?v=${id}&t=30s`, `https://youtu.be/${id}?si=abc`, `https://m.youtube.com/shorts/${id}`, `https://www.youtube.com/live/${id}?feature=share`, `https://www.youtube-nocookie.com/embed/${id}`]) assert.equal(videoId(url), id, url);
  for (const url of ['', 'hello', 'https://vimeo.com/123', `https://youtube.com.evil.dev/watch?v=${id}`, 'https://www.youtube.com/watch?v=short', 'javascript:alert(1)']) assert.equal(videoId(url), null, url);
});

test('reads a transcript copied from YouTube', () => {
  const s = parseTranscript('0:00\n0 seconds\nGood morning everyone\n0:04\n4 seconds\nyesterday I finished\nthe login page\n1:02:03\n1 hour, 2 minutes, 3 seconds\nthank you');
  assert.deepEqual(s, [{ start: 0, end: 4, text: 'Good morning everyone' }, { start: 4, end: 3723, text: 'yesterday I finished the login page' }, { start: 3723, end: 3728, text: 'thank you' }]);
});

test('reads .srt and .vtt subtitles', () => {
  const srt = parseTranscript('1\r\n00:00:01,000 --> 00:00:02,500\r\nHello there.\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\n<i>How are you?</i>\r\n');
  assert.deepEqual(srt, [{ start: 1, end: 2.5, text: 'Hello there.' }, { start: 3, end: 4, text: 'How are you?' }]);
  assert.deepEqual(parseTranscript('WEBVTT\nKind: captions\nLanguage: en\n\n00:01.000 --> 00:02.000 align:start\nHi'), [{ start: 1, end: 2, text: 'Hi' }]);
  assert.deepEqual(parseTranscript('no times in this text'), []);
});
