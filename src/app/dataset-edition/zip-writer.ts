/**
 * A ZIP file written file by file. The files are compressed, checksummed (CRC-32 for the ZIP, SHA-256 for `checksums.sha256`) on a small fixed pool of
 * worker threads (`deflate.worker.ts`); the page thread only assembles the container.
 *
 * What it is for: the dataset has tens of thousands of small files. Compressing them on the page thread is the slowest step of a generator that runs
 * in the browser, and a worker per file (what `fflate`'s streaming ZIP does) exhausts the browser at that count. The container is written here:
 * local headers, the compressed data, the central directory, and the ZIP64 records when there are more than 65,535 files or the data pass 4 GiB.
 * Entry names are UTF-8 (flag bit 11), so umlauts in names (`Mü_5539`) survive.
 */
export interface WrittenFile { size: number; sha256: string }

interface Done { deflated: Uint8Array; crc: number; size: number; sha256: string }

const encoder = new TextEncoder();
const U32 = 0xffffffff, U16 = 0xffff;

export class ZipWriter {
  private readonly workers: Worker[] = [];
  private readonly pending = new Map<number, { resolve: (d: Done) => void }>();
  private readonly entries: { name: string; done: Promise<Done> }[] = [];
  private next = 1;
  private turn = 0;
  readonly files = new Map<string, WrittenFile>();

  /** `top`: the folder inside the ZIP that holds everything. `level`: deflate level 0 to 9 (4 is fast and still small). `threads`: compression workers. */
  constructor(private readonly top: string, private readonly level = 4, threads = Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 4) / 2)))) {
    for (let i = 0; i < threads; i++) {
      const w = new Worker(new URL('./deflate.worker', import.meta.url), { type: 'module' });
      w.onmessage = ({ data }: MessageEvent) => {
        const p = this.pending.get(data.id);
        this.pending.delete(data.id);
        p?.resolve({ deflated: new Uint8Array(data.deflated), crc: data.crc, size: data.size, sha256: data.sha256 });
      };
      this.workers.push(w);
    }
  }

  private submit(path: string, data: string | Uint8Array, listed: boolean): void {
    // the worker takes over the buffer, so it gets a copy of anything that the caller may still use
    const bytes = typeof data === 'string' ? encoder.encode(data) : data.slice();
    const id = this.next++;
    const done = new Promise<Done>(resolve => this.pending.set(id, { resolve }));
    const size = bytes.length;
    this.workers[this.turn++ % this.workers.length].postMessage({ id, data: bytes.buffer, level: this.level }, [bytes.buffer]);
    this.entries.push({ name: `${this.top}/${path}`, done });
    if (listed) {
      const record: WrittenFile = { size, sha256: '' };
      this.files.set(path, record);
      done.then(d => { record.sha256 = d.sha256; });
    }
  }

  /** Adds a file. Returns at once; compression runs on the workers. */
  write(path: string, data: string | Uint8Array): void { this.submit(path, data, true); }

  /** Adds a file that is not listed in `files` (the checksum file lists all others and not itself). */
  writeUnlisted(path: string, data: string | Uint8Array): void { this.submit(path, data, false); }

  /** Waits for every file written so far. */
  async settle(): Promise<void> { await Promise.all(this.entries.map(e => e.done)); }

  /** `checksums.sha256` of every listed file, in the format of `sha256sum`, in path order. */
  async checksums(): Promise<string> {
    await this.settle();
    return [...this.files].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([p, f]) => `${f.sha256}  ${p}`).join('\n') + '\n';
  }

  /** Writes the container and ends the workers. */
  async finish(now = new Date()): Promise<Blob> {
    const parts: BlobPart[] = [];
    const central: Uint8Array[] = [];
    const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & U16;
    const dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & U16;
    let offset = 0;
    for (const e of this.entries) {
      const d = await e.done;
      const name = encoder.encode(e.name);
      const big = d.deflated.length >= U32 || d.size >= U32;
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, big ? 45 : 20, true); local.setUint16(6, 0x0800, true); local.setUint16(8, d.size ? 8 : 0, true);
      local.setUint16(10, dosTime, true); local.setUint16(12, dosDate, true); local.setUint32(14, d.crc, true);
      local.setUint32(18, big ? U32 : d.deflated.length, true); local.setUint32(22, big ? U32 : d.size, true); local.setUint16(26, name.length, true);
      const localExtra = big ? zip64Extra(d.size, d.deflated.length) : new Uint8Array(0);
      local.setUint16(28, localExtra.length, true);
      parts.push(local.buffer, name as BlobPart, localExtra as BlobPart, d.deflated as BlobPart);
      const cd = new DataView(new ArrayBuffer(46));
      const bigOffset = offset >= U32;
      const centralExtra = big || bigOffset ? zip64Extra(big ? d.size : undefined, big ? d.deflated.length : undefined, bigOffset ? offset : undefined) : new Uint8Array(0);
      cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 45, true); cd.setUint16(6, big || bigOffset ? 45 : 20, true); cd.setUint16(8, 0x0800, true);
      cd.setUint16(10, d.size ? 8 : 0, true); cd.setUint16(12, dosTime, true); cd.setUint16(14, dosDate, true); cd.setUint32(16, d.crc, true);
      cd.setUint32(20, big ? U32 : d.deflated.length, true); cd.setUint32(24, big ? U32 : d.size, true); cd.setUint16(28, name.length, true);
      cd.setUint16(30, centralExtra.length, true); cd.setUint32(42, bigOffset ? U32 : offset, true);
      central.push(new Uint8Array(cd.buffer), name, centralExtra);
      offset += 30 + name.length + localExtra.length + d.deflated.length;
    }
    const cdSize = central.reduce((n, c) => n + c.length, 0);
    // One buffer instead of `push(...central)`: spreading tens of thousands of entries overflows the call stack.
    const centralBytes = new Uint8Array(cdSize);
    let at = 0;
    for (const c of central) { centralBytes.set(c, at); at += c.length; }
    parts.push(centralBytes as BlobPart);
    const count = this.entries.length;
    const zip64 = count >= U16 || offset >= U32 || cdSize >= U32;
    if (zip64) {
      const r = new DataView(new ArrayBuffer(56 + 20));
      r.setUint32(0, 0x06064b50, true); r.setBigUint64(4, 44n, true); r.setUint16(12, 45, true); r.setUint16(14, 45, true);
      r.setBigUint64(24, BigInt(count), true); r.setBigUint64(32, BigInt(count), true); r.setBigUint64(40, BigInt(cdSize), true); r.setBigUint64(48, BigInt(offset), true);
      r.setUint32(56, 0x07064b50, true); r.setBigUint64(64, BigInt(offset + cdSize), true); r.setUint32(72, 1, true);
      parts.push(r.buffer);
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, zip64 ? U16 : count, true); end.setUint16(10, zip64 ? U16 : count, true);
    end.setUint32(12, zip64 ? U32 : cdSize, true); end.setUint32(16, zip64 ? U32 : offset, true);
    parts.push(end.buffer);
    this.workers.forEach(w => w.terminate());
    return new Blob(parts, { type: 'application/zip' });
  }

  /** Ends the workers without writing (a cancelled export). */
  abort(): void { this.workers.forEach(w => w.terminate()); }
}

/** The ZIP64 extra field: only the values that did not fit in 32 bits, in the fixed order (size, compressed size, offset). */
function zip64Extra(size?: number, compressed?: number, offset?: number): Uint8Array {
  const values = [size, compressed, offset].filter((v): v is number => v !== undefined);
  const v = new DataView(new ArrayBuffer(4 + 8 * values.length));
  v.setUint16(0, 1, true); v.setUint16(2, 8 * values.length, true);
  values.forEach((x, i) => v.setBigUint64(4 + 8 * i, BigInt(x), true));
  return new Uint8Array(v.buffer);
}
