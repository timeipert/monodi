/// <reference lib="webworker" />

/**
 * Compresses files for the ZIP of the dataset edition off the main thread: raw deflate (fflate), the CRC-32 that the ZIP format needs and the
 * SHA-256 checksum that `checksums.sha256` lists, all computed here so that the page thread only hands the bytes over.
 *
 * Messages in:  `{ id, data: ArrayBuffer, level }` (the buffer is transferred). Messages out: `{ id, deflated: ArrayBuffer, crc, size, sha256 }`.
 * The worker is shared by many files; a fixed small number of these workers exists per export, never one per file.
 */
import { deflateSync } from 'fflate';

let table: Uint32Array | null = null;
function crc32(bytes: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource));
  let hex = '';
  for (const b of digest) hex += b.toString(16).padStart(2, '0');
  return hex;
}

addEventListener('message', async ({ data }: MessageEvent<{ id: number; data: ArrayBuffer; level: number }>) => {
  const bytes = new Uint8Array(data.data);
  const sha256 = await sha256Hex(bytes);
  const crc = crc32(bytes);
  const deflated = bytes.length ? deflateSync(bytes, { level: data.level as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 }) : new Uint8Array(0);
  const out = deflated.buffer.slice(deflated.byteOffset, deflated.byteOffset + deflated.byteLength) as ArrayBuffer;
  (postMessage as (m: unknown, t: Transferable[]) => void)({ id: data.id, deflated: out, crc, size: bytes.length, sha256 }, [out]);
});
