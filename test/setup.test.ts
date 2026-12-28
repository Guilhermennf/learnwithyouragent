// The first questions, asked by the learner's own AI: what the app tells the AI, what it accepts, and the request that people copy.
import { home } from './home.ts';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { test } from 'node:test';
import { readLocale } from '../scripts/texts.ts';
import type { Adapter } from '../src/core/agents.ts';
import { planStore } from '../src/core/plan.ts';
import { setupGuide } from '../src/core/prompts.ts';
import { topicStore } from '../src/core/topics.ts';
import { desktopIcon, startFile } from '../src/server/icon.ts';
import { loadPacks } from '../src/server/packs.ts';
import { running } from '../src/server/open.ts';
import { CLI, ensureFolders } from '../src/server/paths.ts';
import { commandLine, readText, sandboxed, saveAnswers, setup } from '../src/server/setup.ts';
import { openFile } from '../src/server/sqlite.ts';
import { LOCALES, setLocale } from '../src/shared/i18n.ts';
import { LANGUAGES } from '../src/shared/languages.ts';
import { purposesIn } from '../src/shared/purposes.ts';
import { installRequest, setupRequest } from '../src/shared/request.ts';
import { AnswersSchema, LEVELS, PURPOSES, STRUGGLES, type Answers } from '../src/shared/schema.ts';

ensureFolders();
const packs = loadPacks(), FILE = join(home, 'answers.json');
const units = [['stand-ups', 'Stand-ups and quick updates'], ['', 'Pedir ajuda sem travar'], ['incidents', 'Bugs, incidents and postmortems'], ['', 'Falar de você em 90 segundos']].map(([topicId, title]) => ({ topicId, title, why: 'Você pediu isso.', outcome: 'Dizer em um minuto o que está travado.' }));
const given = {
  native: { code: 'pt', name: 'Portuguese' }, target: { code: 'en', name: 'English' }, level: 'B1', purposes: ['software'], goal: 'Quero falar nas reuniões da manhã sem travar.', struggles: ['freeze', 'listening'], stuck: 'Eu entendo quase tudo, mas na hora de falar some tudo.',
  role: 'Desenvolvedor', topics: ['daily meeting'], minutes: 20, explain: 'native', agent: 'claude', icon: false, plan: { summary: 'Em quatro temas você fala na reunião sem ler.', focus: [{ name: 'Resultado primeiro', why: 'A equipe entende mais rápido.' }, { name: 'Frases inteiras', why: 'Saem mais rápido.' }], units },
} satisfies Record<keyof Answers, unknown>;
const has = (db: ReturnType<typeof openFile>) => { const topics = topicStore(db, packs), plans = planStore(db, topics); return { profile: plans.profile(), plan: plans.current(), topics: topics.list() }; };
const claude = (state: 'ready' | 'signed-out' | 'missing'): Adapter => ({ id: 'claude', label: 'Claude Code', status: async () => ({ id: 'claude', label: 'Claude Code', state, detail: '' }), ask: async () => { throw new Error('Nobody asks an AI here.'); } });
const run = async (db: ReturnType<typeof openFile> | null, file?: string, state: Parameters<typeof claude>[0] = 'ready', desktop?: string) => { let said = ''; const ok = await setup({ db, packs }, { file, port: 9, usual: false, open: false, say: text => { said += text; }, adapters: () => [claude(state)], icon: db && desktop ? desktopIcon(db, { desktop }) : undefined }); return { ok, said }; };
/** A desktop of its own for a test, in a folder with letters of two alphabets. */
const desk = (name: string) => { const folder = join(home, `${name} João's $1 100% Мария`); mkdirSync(folder); return folder; };
/** What the icon opens. Only Windows can read its own shortcuts. */
const leadsTo = (icon: string) => (process.platform !== 'win32' ? readFileSync(icon, 'utf8') : execFileSync(join(process.env.SystemRoot!, 'System32/WindowsPowerShell/v1.0/powershell.exe'), ['-NoProfile', '-Command', `[Console]::OutputEncoding = [Text.Encoding]::UTF8; $i = Get-Item -LiteralPath $env:ICON; (New-Object -ComObject Shell.Application).NameSpace($i.DirectoryName).ParseName($i.Name).GetLink.Path`], { env: { ...process.env, ICON: icon }, encoding: 'utf8' }).trim());

test('the instructions name everything that the app accepts, and their example fits', () => {
  const guide = setupGuide({ file: '~/x/answers.json', lessons: packs.flatMap(p => p.topics), again: false });
  for (const word of ['One question at a time', ...Object.keys(AnswersSchema.shape), ...LEVELS, ...PURPOSES, ...STRUGGLES, ...LANGUAGES.map(l => l.code), ...packs[0].topics.map(x => x.id), '~/x/answers.json']) assert.ok(guide.includes(word), word);
  const example = AnswersSchema.parse(JSON.parse(guide.match(/^\{$[\s\S]+?^\}$/m)![0]));
  assert.deepEqual([example.target.code, example.plan!.units.length], ['en-US', 1]);
  assert.match(guide, /^[\x20-\x7e\n]*$/, 'a shell on Windows would break every other letter');
  assert.doesNotMatch(guide, /used on this computer before/);
  assert.match(setupGuide({ file: '', lessons: [], again: true }), /used on this computer before[\s\S]*Ask the person whether they want that/);
});

test('answers in the words of a person become a profile and a plan', async () => {
  const db = openFile(':memory:');
  writeFileSync(FILE, JSON.stringify(given));
  const { ok, said } = await run(db, 'save'), { profile, plan, topics } = has(db);
  assert.ok(ok, said);
  assert.deepEqual([profile!.native, profile!.target], [{ code: 'pt-BR', name: 'Portuguese' }, { code: 'en-US', name: 'English' }], '"pt" is enough');
  assert.deepEqual([profile!.goal, profile!.stuck, profile!.packId, profile!.minutes], [given.goal, given.stuck, 'english-for-software-engineers', 20]);
  assert.deepEqual([plan!.units.map(u => u.title), plan!.units[0].topicId, plan!.units[2].topicId], [units.map(u => u.title), 'stand-ups', 'incidents']);
  assert.ok(plan!.units.every(u => topics.some(x => x.id === u.topicId)), 'every topic exists');
  assert.equal(db.settings.get().agent, 'claude');
  assert.ok(!existsSync(FILE), 'the answers are in the app now');
  assert.match(said, /Claude Code, and it is ready/);
  assert.doesNotMatch(said, new RegExp(home.replaceAll('\\', '\\\\')), 'the name of the person stays out of a path that a shell can break');
});

test('in a sandbox the AI reads what to ask, and nothing is saved without permission', async () => {
  assert.deepEqual([sandboxed({}, 'maria'), sandboxed({}, 'CodexSandboxOffline'), sandboxed({ CODEX_SANDBOX: 'seatbelt' }, 'maria'), sandboxed({ SBX_NONET_ACTIVE: '1' }, 'maria')], [false, true, true, true]);
  // Codex says this about every command, also about one that the person allowed outside of the sandbox.
  assert.equal(sandboxed({ CODEX_SANDBOX_NETWORK_DISABLED: '1' }, 'maria'), false);
  writeFileSync(FILE, JSON.stringify(given));
  const guide = await run(null), saved = await run(null, 'save');
  assert.ok(guide.ok); assert.match(guide.said, /1\. WHAT TO ASK/);
  assert.ok(!saved.ok); assert.match(saved.said, /^Nothing saved: this command runs in a sandbox[\s\S]*ask for permission/);
  assert.ok(existsSync(FILE), 'the answers wait for the second try');
});

test('it finds the open app, and does not mistake another program for it', async () => {
  let page = '{"name":"Learn With Your Agent"}';
  const server = createServer((_, answer) => { answer.end(page); });
  await new Promise<void>(ok => { server.listen(0, 'localhost', ok); });
  const { port } = server.address() as AddressInfo;
  assert.equal(await running(port), true);
  for (page of ['{"name":"Another app"}', '<html>', '']) assert.equal(await running(port), false, page);
  await new Promise(ok => { server.close(ok); });
  assert.equal(await running(port), false, 'nobody answers');
});

test('the command fits the shell that most AIs use', () => {
  assert.equal(commandLine(['C:\\Users\\maria\\app\\start.cmd', 'setup'], true), 'C:\\Users\\maria\\app\\start.cmd setup');
  assert.equal(commandLine(['C:\\Users\\João\\Meu app\\start.cmd', 'setup'], true), '& "C:\\Users\\João\\Meu app\\start.cmd" setup');
  assert.equal(commandLine(['/Users/maria/My app/start.command', 'setup'], false), '"/Users/maria/My app/start.command" setup');
});

test('a double-click on the icon opens the app, and the icon moves along with a new version', async t => {
  const db = openFile(':memory:'), desktop = desk('desktop'), old = join(desktop, process.platform === 'win32' ? 'old.cmd' : 'old.command');
  writeFileSync(old, '#!/bin/bash\necho it started', { mode: 0o755 });
  const before = desktopIcon(db, { desktop, start: old }), now = desktopIcon(db, { desktop }), start = startFile()!;
  assert.equal(before.there(), false);
  const file = (await before.make())!;
  assert.deepEqual([before.there(), readdirSync(desktop).length], [true, 2]);
  const seen = (path: string) => (process.platform === 'linux' ? path.replaceAll('$', '\\\\$').replaceAll('%', '%%') : process.platform === 'darwin' ? path.replaceAll("'", `'\\''`) : realpathSync.native(path)); // Windows keeps the long name of a folder
  assert.ok(leadsTo(file).includes(seen(old)), leadsTo(file));
  if (process.platform === 'darwin') {
    assert.equal(execFileSync(file, { encoding: 'utf8' }).trim(), 'it started');
    t.diagnostic(`what this Mac knows about the picture: ${execFileSync('/usr/bin/xattr', [file], { encoding: 'utf8' }).trim().split('\n').join(', ') || 'nothing'}`);
  }
  await now.follow(); // somebody opened the start file of a newer version
  assert.ok(leadsTo(file).includes(seen(start)), leadsTo(file));
  assert.equal(readdirSync(desktop).length, 2, 'it is still one icon');

  writeFileSync(file, 'x');
  await now.follow();
  assert.equal(readFileSync(file, 'utf8'), 'x', 'the same version leaves it alone');
  await desktopIcon(db, { desktop, root: 'the folder of a newer version' }).follow(); // the update button: the start file stays, but the picture moved
  assert.ok(leadsTo(file).includes(seen(start)), leadsTo(file));

  rmSync(file);
  await before.follow();
  assert.deepEqual([now.there(), readdirSync(desktop).length], [false, 1], 'an icon that somebody deleted stays deleted');
});

test('the AI of the learner also leaves an icon, unless the person does not want one', async () => {
  for (const [icon, said] of [[true, /double-click on the icon "Learn With Your Agent"/], [false, /next time they open the app with ~?[^ ]*start\.c/]] as const) {
    const desktop = desk(`${icon}`);
    writeFileSync(FILE, JSON.stringify({ ...given, icon }));
    const done = await run(openFile(':memory:'), 'save', 'ready', desktop);
    assert.ok(done.ok); assert.match(done.said, said);
    assert.equal(readdirSync(desktop).length, icon ? 1 : 0);
  }
});

test('without a plan from the AI, the learner gets one anyway', () => {
  const db = openFile(':memory:'), { plan: _, ...answers } = given;
  saveAnswers(db, packs, AnswersSchema.parse({ native: answers.native, target: { code: 'fr', name: 'French' }, level: 'A1', purposes: ['travel'], goal: 'Paris em maio' }));
  const { profile, plan } = has(db);
  assert.deepEqual([plan!.units.length, profile!.packId, profile!.explain, profile!.minutes, db.settings.get().agent], [4, '', 'native', 20, 'auto']);
});

test('a topic with a ready-made lesson brings its lessons along, and a rare language stays what it is', () => {
  const db = openFile(':memory:');
  saveAnswers(db, packs, AnswersSchema.parse({ ...given, purposes: [], native: { code: 'ca-ES', name: 'Catalan' } }));
  const { profile, topics } = has(db);
  assert.deepEqual([profile!.packId, profile!.native.name, !!topics.find(x => x.id === 'stand-ups')!.lesson], ['english-for-software-engineers', 'Catalan', true]);
});

test('what does not fit is explained, and nothing is saved', async () => {
  const db = openFile(':memory:'), wrong: [content: string, said: RegExp][] = [
    ['I could not do that.', /not valid JSON/],
    [JSON.stringify({ ...given, level: 'good' }), /level/],
    [JSON.stringify({ ...given, purposes: ['money'] }), /purposes/],
    [JSON.stringify({ ...given, target: { code: 'English', name: 'English' } }), /language code such as pt-BR/],
    [JSON.stringify({ ...given, password: 'x' }), /password/],
  ];
  for (const [content, expected] of wrong) {
    writeFileSync(FILE, content);
    const { ok, said } = await run(db, 'save');
    assert.ok(!ok); assert.match(said, /^Nothing saved/); assert.match(said, expected);
  }
  assert.deepEqual([has(db).profile, has(db).plan, existsSync(FILE)], [null, null, true]);
  assert.match((await run(db, join(home, 'nothing.json'))).said, /there is no file/);
});

test('a plan that lost its accents goes back to the AI', async () => {
  const db = openFile(':memory:'), bare = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, ''), long = { ...given, plan: { ...given.plan, units: units.map(u => ({ ...u, outcome: 'Dizer em um minuto o que você fez ontem, o que está travado e o que vem agora.' })) } };
  writeFileSync(FILE, bare(JSON.stringify(long)));
  const { ok, said } = await run(db, 'save');
  assert.deepEqual([ok, has(db).plan], [false, null]); assert.match(said, /the plan is in Portuguese, but without a single accent/);
  writeFileSync(FILE, JSON.stringify(long));
  assert.ok((await run(db, 'save')).ok);
  writeFileSync(FILE, bare(JSON.stringify({ ...long, explain: 'target' }))); // a plan in English needs none
  assert.ok((await run(db, 'save')).ok);
});

test('an AI that is not on this computer is not chosen, and one that is signed out can still be', async () => {
  for (const [state, agent, said] of [['missing', 'auto', /No AI is connected/], ['signed-out', 'claude', /signed out there/]] as const) {
    const db = openFile(':memory:');
    writeFileSync(FILE, JSON.stringify(given));
    const done = await run(db, 'save', state);
    assert.deepEqual([done.ok, db.settings.get().agent], [true, agent]);
    assert.match(done.said, said);
  }
});

test('accents survive every way in which a shell writes a file', () => {
  const file = join(home, 'text.json'), text = '{"goal":"não travar às 9h"}';
  for (const bytes of [Buffer.from(text), Buffer.from(`\ufeff${text}`), Buffer.from(`\ufeff${text}`, 'utf16le'), Buffer.from(text, 'latin1')]) {
    writeFileSync(file, bytes);
    assert.equal(JSON.parse(readText(file)).goal, 'não travar às 9h');
  }
});

test('the command works from start to end, and says with its code whether it worked', async () => {
  const cli = (...args: string[]) => new Promise<{ code: number; out: string }>(done => { execFile(process.execPath, [CLI, 'setup', ...args, '--no-open', '--port', '9'], (e, out, err) => done({ code: Number(e?.code ?? 0), out: out + err })); });
  const guide = await cli();
  assert.deepEqual([guide.code, guide.out.includes('~/answers.json')], [0, true], guide.out.slice(0, 400));
  writeFileSync(FILE, '{}');
  const bad = await cli('save');
  assert.equal(bad.code, 1); assert.match(bad.out, /Nothing saved/);
  writeFileSync(FILE, JSON.stringify(given));
  const good = await cli('save');
  assert.equal(good.code, 0, good.out); assert.match(good.out, /Saved\. The plan: 1\. Stand-ups/); assert.match(good.out, /No AI is connected/);
  assert.match((await cli()).out, /used on this computer before/);
});

test('a goal in own words finds its topics also without an AI', () => {
  try {
    assert.deepEqual([purposesIn('I have two interviews in May'), purposesIn('Work in an international team'), purposesIn('')], [['interview'], [], []]);
    setLocale('pt', readLocale('pt'));
    assert.deepEqual([purposesIn('Tenho uma entrevista de emprego em maio'), purposesIn('Vou fazer duas viagens este ano')], [['interview'], ['travel']]);
  } finally { setLocale('en'); }
});

test('the request that people copy keeps its links and commands in every language, and the README shows the same one', () => {
  try {
    for (const { code } of LOCALES) {
      setLocale(code, code === 'en' ? undefined : readLocale(code));
      const install = installRequest(), again = setupRequest('"C:\\Users\\João\\start.cmd" setup');
      for (const part of ['https://github.com/Guilhermennf/learnwithyouragent\n', '/releases/latest/download/learnwithyouragent-windows.zip', '-mac.zip', '-mac-intel.zip', '-linux.zip', 'start.cmd setup', './start.command setup', 'https://learnwithyouragent.vercel.app']) assert.ok(install.includes(part), `${code}: ${part}`);
      assert.ok(again.includes('\n"C:\\Users\\João\\start.cmd" setup\n'), code);
      for (const text of [install, again]) assert.doesNotMatch(text, /[{}]/, code);
    }
    setLocale('en');
    assert.ok(readFileSync('README.md', 'utf8').replaceAll('\r\n', '\n').includes(`\`\`\`text\n${installRequest()}\n\`\`\``), 'README.md');
  } finally { setLocale('en'); }
});
