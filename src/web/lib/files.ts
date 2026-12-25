import { useEffect, useState, type MouseEvent } from 'react';
import { place } from './place.ts';

const blobAt = async (path: string) => { const res = await place.send(path); if (!res.ok) throw new Error(`${path}: ${res.status}`); return { blob: await res.blob(), name: res.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1] ?? '' }; };

/** An address that an audio or video element can play. Empty until it is ready. */
export function useFile(path: string) {
  const direct = !place.inPage || !path.startsWith('/api/'), [url, setUrl] = useState('');
  useEffect(() => {
    if (direct) return;
    let on = true, made = '';
    blobAt(path).then(({ blob }) => { if (on) setUrl(made = URL.createObjectURL(blob)); }, () => {});
    return () => { on = false; setUrl(''); if (made) URL.revokeObjectURL(made); };
  }, [path, direct]);
  return direct ? path : url;
}

/** Everything a link needs to save a file, on a computer and on the website. */
export const saveFile = (path: string) => ({
  href: path, download: '',
  onClick: async (e: MouseEvent) => {
    if (!place.inPage) return;
    e.preventDefault();
    const { blob, name } = await blobAt(path), file = new File([blob], name, { type: blob.type });
    // An app on the Home Screen of an iPhone cannot download, but it can share a file with "Save to Files".
    if (matchMedia('(display-mode: standalone)').matches && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }).catch(() => {}); return; }
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  },
});
