// The film: about 20 seconds, for feeds and for the website. Nobody explains anything out loud, the written lines do that.
// So it works without sound, and in every language that has its lines here.
export type Who = 'maya' | 'learner';
export type Line = {
  id: string; /** quiet before the line, in seconds */ wait: number; /** who speaks */ who?: Who; /** the words, and pauses between them */ say?: (string | number)[];
  /** a part in which nobody speaks takes this long */ quiet?: number; /** quiet after the line, so that people can read */ rest?: number;
};

/**
 * Voices of the app itself. To use your own, save a recording as demo/voice/<id>.wav.
 * The parts without a voice can have one too: demo/voice/pt/<id>.wav is only for the film in Portuguese.
 */
export const VOICES: Record<Who, string> = { maya: 'bf_emma', learner: 'am_michael' };

export const WRONG = 'I am working in this since Monday.', RIGHT = 'I have been working on this since Monday.';
/** The voices are the clock: every picture waits for its line, so another recording moves the film with it. */
export const FILM: Line[] = [
  { id: 'ask', who: 'maya', wait: 0.15, say: ['So, what are you working on?'] },
  { id: 'silence', wait: 0, quiet: 2.8 },
  { id: 'built', wait: 0, quiet: 1.9 },
  { id: 'wrong', who: 'learner', wait: 0.45, say: ['I am working', 0.18, 'in this since Monday.'], rest: 0.3 },
  { id: 'fixed', wait: 0, quiet: 2.9 },
  { id: 'right', who: 'learner', wait: 0.4, say: [RIGHT], rest: 0.75 },
  { id: 'card', wait: 0, quiet: 2.2 },
  { id: 'end', wait: 0, quiet: 3.2 },
];

/** What is written in the film. A bar starts a new line, *red* is your own voice, _blue_ is the app. */
const EN = {
  turn: 'Meeting in English.|My turn.', know: 'I know the answer.|*In Portuguese.*', built: 'So I built an app|that makes me *talk.*', wrong: 'I *say it*|my way.', fixed: 'My AI|_corrects it._', again: 'I *say it*|again.', card: 'It comes back|before I forget it.',
  free: 'Free. Open source.', tell: 'Try it, and tell me what is bad.', you: 'You', said: 'You said', better: 'Say', why: 'It started on Monday and still goes on? “have\u00a0been”.', all: 'Every word came through.', when: 'You say how long you have had a task.', days: ['Today', '2 days', '11 days', '6 weeks'],
};
export const TEXT = {
  en: EN,
  pt: {
    turn: 'Reunião em inglês.|Minha vez.', know: 'Eu sei a resposta.|*Em português.*', built: 'Então eu fiz um app|que me obriga a *falar.*', wrong: 'Eu *falo*|do meu jeito.', fixed: 'A minha IA|_corrige._', again: 'Eu *falo*|de novo.', card: 'E a frase volta|antes de eu esquecer.',
    free: 'De graça. Código aberto.', tell: 'Testa e me conta o que está ruim.', you: 'Você', said: 'Você disse', better: 'Diga', why: 'Começou na segunda e ainda continua? “have\u00a0been”.', all: 'Todas as palavras saíram certas.', when: 'Você conta há quanto tempo faz uma tarefa.', days: ['Hoje', '2 dias', '11 dias', '6 semanas'],
  },
} satisfies Record<string, typeof EN>;
export type Language = keyof typeof TEXT;
