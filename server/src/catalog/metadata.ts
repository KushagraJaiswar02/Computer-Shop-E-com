// Removes camera, location and editing metadata from uploaded images without re-encoding them.
// Colour profiles stay. The orientation tag is rewritten on its own, so photos are not turned sideways.

const damaged = () => new Error('Damaged image');

/** Reads the orientation tag (1 to 8) from a TIFF block, as used inside Exif. */
function orientation(tiff: Buffer): number {
  if (tiff.length < 8) return 1;
  const little = tiff.toString('latin1', 0, 2) === 'II';
  const u16 = (at: number) => little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at);
  const u32 = (at: number) => little ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at);
  const directory = u32(4);
  if (directory + 2 > tiff.length) return 1;
  for (let i = 0; i < u16(directory); i++) {
    const at = directory + 2 + i * 12;
    if (at + 12 > tiff.length) break;
    if (u16(at) === 0x0112) { const value = u16(at + 8); return value >= 1 && value <= 8 ? value : 1; }
  }
  return 1;
}

/** A TIFF block holding the orientation tag and nothing else. */
function orientationOnly(value: number) {
  return Buffer.from([0x4d,0x4d,0,42, 0,0,0,8, 0,1, 0x01,0x12, 0,3, 0,0,0,1, 0,value,0,0, 0,0,0,0]);
}

const exifHeader = Buffer.from('Exif\0\0', 'latin1');

function jpeg(input: Buffer): Buffer {
  const out: Buffer[] = [];
  let at = 2, turn = 1;
  while (at < input.length) {
    if (input[at] !== 0xff) throw damaged();
    while (input[at + 1] === 0xff) at++;
    const marker = input[at + 1];
    if (marker === undefined) throw damaged();
    if (marker === 0xd9) { out.push(input.subarray(at, at + 2)); break; } // Anything after the end is dropped.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { out.push(input.subarray(at, at + 2)); at += 2; continue; }
    if (at + 4 > input.length) throw damaged();
    const end = at + 2 + input.readUInt16BE(at + 2);
    if (end < at + 4 || end > input.length) throw damaged();
    const body = input.subarray(at + 4, end);
    if (marker === 0xe1 && body.subarray(0, 6).equals(exifHeader)) turn = orientation(body.subarray(6));
    // Keep JFIF, the ICC colour profile and Adobe colour information among the application segments.
    const metadata = marker === 0xfe || (marker >= 0xe0 && marker <= 0xef && marker !== 0xe0 && marker !== 0xee &&
      !(marker === 0xe2 && body.toString('latin1', 0, 11) === 'ICC_PROFILE'));
    if (!metadata) out.push(input.subarray(at, end));
    at = end;
    if (marker === 0xda) {
      // Compressed data runs to the next real marker.
      let next = at;
      while (next < input.length) {
        const following = input[next + 1];
        if (input[next] === 0xff && following !== undefined && following !== 0 && following !== 0xff &&
            !(following >= 0xd0 && following <= 0xd7)) break;
        next++;
      }
      out.push(input.subarray(at, next));
      at = next;
    }
  }
  if (turn !== 1) {
    const body = Buffer.concat([exifHeader, orientationOnly(turn)]);
    out.unshift(Buffer.from([0xff, 0xe1, 0, body.length + 2]), body);
  }
  return Buffer.concat([input.subarray(0, 2), ...out]);
}

const pngKeep = new Set(['IHDR','PLTE','IDAT','IEND','tRNS','cHRM','gAMA','iCCP','sBIT','sRGB','cICP','bKGD','pHYs','sPLT','hIST','acTL','fcTL','fdAT']);
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function pngChunk(type: string, data: Buffer) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  let crc = 0xffffffff;
  for (const byte of body) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
  return out;
}

function png(input: Buffer): Buffer {
  const out: Buffer[] = [input.subarray(0, 8)];
  let at = 8, turn = 1;
  while (at + 12 <= input.length) {
    const end = at + 12 + input.readUInt32BE(at);
    if (end > input.length) throw damaged();
    const type = input.toString('latin1', at + 4, at + 8);
    if (type === 'eXIf') turn = orientation(input.subarray(at + 8, end - 4));
    if (pngKeep.has(type)) out.push(input.subarray(at, end));
    at = end;
    if (type === 'IEND') {
      if (turn !== 1) out.splice(2, 0, pngChunk('eXIf', orientationOnly(turn)));
      return Buffer.concat(out);
    }
  }
  throw damaged();
}

function webp(input: Buffer): Buffer {
  const size = input.readUInt32LE(4) + 8;
  if (size > input.length || size < 20) throw damaged();
  const chunks: { type: string; bytes: Buffer }[] = [];
  let at = 12, turn = 1;
  while (at + 8 <= size) {
    const length = input.readUInt32LE(at + 4), end = at + 8 + length + (length & 1);
    if (at + 8 + length > size) throw damaged();
    const type = input.toString('latin1', at, at + 4);
    const bytes = Buffer.from(input.subarray(at, Math.min(end, size)));
    if (type === 'EXIF') {
      const data = bytes.subarray(8, 8 + length);
      turn = orientation(data.subarray(0, 6).equals(exifHeader) ? data.subarray(6) : data);
    } else if (['VP8 ', 'VP8L', 'VP8X', 'ICCP', 'ANIM', 'ANMF', 'ALPH'].includes(type)) chunks.push({ type, bytes });
    at = end;
  }
  const extended = chunks.find(chunk => chunk.type === 'VP8X');
  if (extended) extended.bytes[8] &= ~0x0c; // No Exif, no XMP.
  if (turn !== 1 && extended) {
    extended.bytes[8] |= 0x08;
    const data = orientationOnly(turn), header = Buffer.alloc(8);
    header.write('EXIF', 0, 'latin1');
    header.writeUInt32LE(data.length, 4);
    chunks.push({ type: 'EXIF', bytes: Buffer.concat([header, data]) });
  }
  const body = Buffer.concat(chunks.map(chunk => chunk.bytes));
  const head = Buffer.from(input.subarray(0, 12));
  head.writeUInt32LE(body.length + 4, 4);
  return Buffer.concat([head, body]);
}

/** Throws when the file structure cannot be followed, because nothing could then be promised about its contents. */
export function stripMetadata(input: Buffer, format: 'jpg' | 'png' | 'webp'): Buffer {
  return format === 'jpg' ? jpeg(input) : format === 'png' ? png(input) : webp(input);
}
