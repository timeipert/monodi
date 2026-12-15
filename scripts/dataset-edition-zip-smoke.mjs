// Smoke test of the ZIP container of the dataset edition (src/app/dataset-edition/zip-writer.ts): writes 70,000 small files (more than the 65,535 that a
// plain ZIP end record can count, so the ZIP64 records are used) with umlauts in the names, and reads the result back with `unzip -t` and Python's zipfile.
// The compression workers are replaced by an in-process stand-in that runs the same code. No browser, no network.
//   node scripts/dataset-edition-zip-smoke.mjs        (also: npm run test:dataset-edition)
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'edition-zip-'));
await build({ entryPoints: [resolve(here, '../src/app/dataset-edition/zip-writer.ts')], bundle: true, outfile: join(tmp, 'zip.mjs'), format: 'esm', platform: 'node', logLevel: 'error' });
await build({ entryPoints: [resolve(here, '../src/app/dataset-edition/deflate.worker.ts')], bundle: true, outfile: join(tmp, 'deflate.mjs'), format: 'esm', platform: 'node', logLevel: 'error',
  banner: { js: 'globalThis.__listeners = [];' }, define: { addEventListener: '__add', postMessage: '__post' }, footer: {} });
// stand-in for the Worker class: loads the worker code with its `addEventListener` and `postMessage` wired to the page side
let handler;
globalThis.navigator ??= { hardwareConcurrency: 4 };
globalThis.__add = (_type, fn) => { handler = fn; };
let owner;
globalThis.__post = (message) => owner.onmessage({ data: message });
await import(pathToFileURL(join(tmp, 'deflate.mjs')).href);
globalThis.Worker = class { constructor() { owner = this; } postMessage(data) { handler({ data }); } terminate() {} };
const { ZipWriter } = await import(pathToFileURL(join(tmp, 'zip.mjs')).href);

const zip = new ZipWriter('top', 4, 1);
const N = 70000;
for (let i = 0; i < N; i++) zip.write(`sources/Mü_${i % 50}/f${i}.txt`, `file ${i} ${'x'.repeat(i % 40)}\n`);
zip.write('empty.txt', '');
const sums = await zip.checksums();
const blob = await zip.finish(new Date('2026-12-15T12:00:00Z'));
const file = join(tmp, 'out.zip');
writeFileSync(file, Buffer.from(await blob.arrayBuffer()));
const sumsFile = join(tmp, 'checksums.sha256');
writeFileSync(sumsFile, sums);
const py = `
import zipfile, hashlib, sys
z = zipfile.ZipFile(sys.argv[1]); names = z.namelist()
assert len(names) == ${N + 1}, len(names)
assert z.testzip() is None
assert 'top/sources/Mü_7/f7.txt' in names
sums = dict(l.split('  ', 1)[::-1] for l in open(sys.argv[2]).read().splitlines())
bad = [n for n in names[:2000] if n != 'top/empty.txt' and hashlib.sha256(z.read(n)).hexdigest() != sums[n[4:]]]
assert not bad, bad[:3]
print('python zipfile: %d entries, crc ok, checksums ok' % len(names))`;
console.log(execFileSync('python3', ['-I', '-c', py, file, sumsFile], { encoding: 'utf8' }).trim());
try { execFileSync('unzip', ['-tq', file], { encoding: 'utf8' }); console.log('unzip -t: ok'); } catch (e) { console.log('unzip -t:', String(e.stdout || e.message).trim().split('\n').slice(-2).join(' | ')); process.exitCode = 1; }
