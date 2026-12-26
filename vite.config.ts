import { cpSync, existsSync, readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const URL = 'https://learnwithyouragent.vercel.app', TITLE = 'Learn With Your Agent', ABOUT = 'Learn a language by speaking it, with the AI you already use. Free and open source.';

/** The website also needs the starter lessons and its own pictures and video, as plain files next to the page. */
const website = (): Plugin => ({
  name: 'website',
  transformIndexHtml: () => [
    ['og:type', 'website'], ['og:url', `${URL}/`], ['og:title', TITLE], ['og:description', ABOUT], ['og:image', `${URL}/preview.png`], ['og:image:width', '1200'], ['og:image:height', '630'],
  ].map(([property, content]) => ({ tag: 'meta', attrs: { property, content }, injectTo: 'head' as const }))
    .concat([{ tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' }, injectTo: 'head' as const }] as never),
  closeBundle: () => {
    cpSync('packs', 'dist-site/packs', { recursive: true, filter: file => !file.endsWith('.json') }); // the texts are inside the scripts already
    if (existsSync('site')) cpSync('site', 'dist-site', { recursive: true });
  },
});

/** `npm run build` puts the server and the packages it uses into a few files. So the app that people download is small, and nothing gets installed. */
const server = {
  publicDir: false as const, ssr: { noExternal: true as const, target: 'node' as const },
  build: {
    ssr: true, outDir: 'dist/server', emptyOutDir: true, target: 'node24', minify: false, license: { fileName: 'licenses.md' },
    rolldownOptions: { input: { cli: 'src/server/cli.ts', 'voice-worker': 'src/server/voice-worker.ts' }, output: { entryFileNames: '[name].js', chunkFileNames: '[name]-[hash].js' } },
  },
};

export default defineConfig(({ mode }) => {
  if (mode === 'server') return server;
  const site = mode === 'site';
  return {
    plugins: [react(), site && website()],
    // The largest file is three.js. It is only loaded for lessons in 3D.
    build: { outDir: site ? 'dist-site' : 'dist/web', emptyOutDir: true, license: { fileName: 'licenses.md' }, target: 'es2022', cssTarget: ['chrome123', 'firefox120', 'safari17.5'], assetsInlineLimit: 0, chunkSizeWarningLimit: 800 },
    server: { port: 5173, proxy: { '/api': { target: 'http://localhost:4747', changeOrigin: true } } },
    // `npm run site:look` serves the finished website with the same security rules that it has online.
    preview: { headers: Object.fromEntries((JSON.parse(readFileSync('vercel.json', 'utf8')) as { headers: { headers: { key: string; value: string }[] }[] }).headers[0].headers.map(h => [h.key, h.value])) },
  };
});
