// Files inside the browser: the database and the recordings. IndexedDB keeps them until the learner, or the browser, clears the data of this site.

export type Store = {
  get: (name: string) => Promise<Uint8Array<ArrayBuffer> | undefined>;
  set: (name: string, bytes: Uint8Array<ArrayBuffer>) => Promise<void>;
  remove: (name: string) => Promise<void>;
  names: () => Promise<string[]>;
};

/** For the sample data, for tests, and for browsers that refuse to keep anything. */
export function memoryStore(files = new Map<string, Uint8Array<ArrayBuffer>>()): Store {
  return { get: async n => files.get(n), set: async (n, b) => { files.set(n, b); }, remove: async n => { files.delete(n); }, names: async () => [...files.keys()] };
}

const done = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });

export async function browserStore(): Promise<Store> {
  const opening = indexedDB.open('learnwithyouragent', 1);
  opening.onupgradeneeded = () => { opening.result.createObjectStore('files'); };
  const db = await done(opening);
  const write = (work: (files: IDBObjectStore) => void) => new Promise<void>((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    tx.oncomplete = () => resolve(); // only now it is really on the disk
    tx.onabort = tx.onerror = () => reject(tx.error);
    work(tx.objectStore('files'));
  });
  const read = <T>(ask: (files: IDBObjectStore) => IDBRequest<T>) => done(ask(db.transaction('files').objectStore('files')));
  return {
    get: name => read(f => f.get(name)),
    set: (name, bytes) => write(f => f.put(bytes, name)),
    remove: name => write(f => f.delete(name)),
    names: async () => (await read(f => f.getAllKeys())) as string[],
  };
}

/** Writes soon after the last change, never twice at the same time, and at once when the page goes away. */
export function saver(work: () => Promise<void>, onProblem: (problem: Error | null) => void, pause = 400) {
  let timer: ReturnType<typeof setTimeout> | undefined, dirty = false, running: Promise<void> | null = null;
  const flush = (): Promise<void> => {
    clearTimeout(timer); timer = undefined;
    if (running) return running.then(flush);
    if (!dirty) return Promise.resolve();
    dirty = false;
    running = work().then(() => onProblem(null), (e: Error) => { dirty = true; onProblem(e); }).finally(() => { running = null; });
    return running;
  };
  const soon = () => { dirty = true; timer ??= setTimeout(() => { timer = undefined; void flush(); }, pause); };
  const forget = () => { dirty = false; clearTimeout(timer); timer = undefined; };
  return { soon, flush, forget };
}
