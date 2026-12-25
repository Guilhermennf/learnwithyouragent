// The colleagues who ask the questions. Every lesson gets one of them, always the same.
export type Person = { skin: string; shade: string; hair: string; wear: string; trim: string; cut: 'bun' | 'short' | 'bob' | 'waves'; beard?: boolean; glasses?: boolean };

export const PEOPLE: Person[] = [
  { skin: '#8f5b3c', shade: '#784a30', hair: '#241815', wear: '#7a9a96', trim: '#dde4ea', cut: 'bun' },
  { skin: '#e3b08b', shade: '#cb9470', hair: '#2c211d', wear: '#eba93b', trim: '#1c1c1e', cut: 'short', beard: true },
  { skin: '#f0cdae', shade: '#dab08d', hair: '#1a1c20', wear: '#3d5750', trim: '#dde4ea', cut: 'bob' },
  { skin: '#c78f68', shade: '#ae7751', hair: '#c9cdca', wear: '#1c1c1e', trim: '#dde4ea', cut: 'short', glasses: true },
  { skin: '#6f4630', shade: '#5b3826', hair: '#17110f', wear: '#eba93b', trim: '#f2f2f7', cut: 'short', glasses: true },
  { skin: '#dba57f', shade: '#c28a64', hair: '#5a3420', wear: '#7a9a96', trim: '#1c1c1e', cut: 'waves' },
];
/** 143 gives each of the six two lessons in the starter pack, and never two in a row. */
export const personFor = (name: string) => PEOPLE[([...name].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 143) >>> 8) % PEOPLE.length];
