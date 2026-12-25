// npm run dev: the API restarts when server files change, the page updates in place.
import { spawn } from 'node:child_process';
const run = (args: string[]) => spawn(process.execPath, args, { stdio: 'inherit' }).on('exit', code => process.exit(code ?? 0));
run(['--watch', '--disable-warning=ExperimentalWarning', 'src/server/cli.ts', '--no-open']);
run(['node_modules/vite/bin/vite.js', '--open']);
