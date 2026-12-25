/** The same short name for the same text, on a computer and in a browser. It names files, it protects nothing. */
export async function shortHash(text: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text)));
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('').slice(0, 24);
}

/** The name of a spoken line: starter lessons come with their audio under these names. */
export const voiceKey = (text: string, voice: string) => shortHash(`${voice}\n${text.trim()}`);
