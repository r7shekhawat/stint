// Generates index_html.js (imported by worker.js) from index.html.
// Run by wrangler's build step; see wrangler.toml.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(root, 'index.html'), 'utf8');
writeFileSync(join(root, 'index_html.js'), `export const INDEX_HTML = ${JSON.stringify(html)};\n`);
console.log(`index_html.js written (${html.length} chars)`);
