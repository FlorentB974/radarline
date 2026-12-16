import { readFile } from 'node:fs/promises';
import { startReceiver } from './receiver.mjs';
startReceiver(await readFile(new URL('../dist/index.html', import.meta.url)));
