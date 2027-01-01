// Writers and readers of the file formats of the installers, with Node.js only: the packages of every system can be
// built on any system, from the same files, with nothing else to install.
import crypto from 'node:crypto';
import zlib from 'node:zlib';

const pad = (n, to) => Buffer.alloc((to - (n % to)) % to);
const octal = (n, width) => `${n.toString(8).padStart(width - 1, '0')}\0`;

/**
 * An entry of an archive. type: 'file' | 'dir' | 'link'. mode: permissions such as 0o644.
 * @typedef {{ path: string, type: string, mode: number, data?: Buffer, target?: string }} Entry
 */

/** @param {Entry[]} entries */
export function tar(entries, { mtime }) {
  const out = [];
  const header = (name, size, type, mode, link = '') => {
    const h = Buffer.alloc(512);
    let prefix = '';
    if (Buffer.byteLength(name) > 100) {
      const cut = name.lastIndexOf('/', name.length - 2 > 155 ? 155 : name.length - 2);
      prefix = name.slice(0, cut);
      name = name.slice(cut + 1);
      if (cut < 1 || Buffer.byteLength(name) > 100) throw new Error(`Name too long for a tar file: ${prefix}/${name}`);
    }
    h.write(name, 0, 100);
    h.write(octal(mode, 8), 100);
    h.write(octal(0, 8), 108);
    h.write(octal(0, 8), 116);
    h.write(octal(size, 12), 124);
    h.write(octal(mtime, 12), 136);
    h.write('        ', 148);
    h.write(type, 156);
    h.write(link, 157, 100);
    h.write('ustar\x0000', 257, 'latin1');
    h.write('root', 265);
    h.write('root', 297);
    h.write(prefix, 345, 155);
    h.write(`${h.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0')}\0 `, 148);
    return h;
  };
  for (const e of entries) {
    if (e.type === 'dir') out.push(header(`${e.path}/`, 0, '5', e.mode));
    else if (e.type === 'link') out.push(header(e.path, 0, '2', 0o777, e.target));
    else out.push(header(e.path, e.data.length, '0', e.mode), e.data, pad(e.data.length, 512));
  }
  out.push(Buffer.alloc(1024));
  return Buffer.concat(out);
}

export function* untar(buf) {
  let long = '';
  for (let p = 0; p + 512 <= buf.length && buf[p]; ) {
    const s = (o, n) => buf.toString('utf8', p + o, p + o + n).replace(/\0[\s\S]*$/, '');
    const size = parseInt(s(124, 12), 8) || 0;
    const type = s(156, 1) || '0';
    const data = buf.subarray(p + 512, p + 512 + size);
    if (type === 'L') long = data.toString('utf8').replace(/\0+$/, '');
    else {
      const name = long || (s(345, 155) ? `${s(345, 155)}/${s(0, 100)}` : s(0, 100));
      yield { path: name, type: { 0: 'file', 2: 'link', 5: 'dir' }[type] ?? type, mode: parseInt(s(100, 8), 8), data, target: s(157, 100) };
      long = '';
    }
    p += 512 + Math.ceil(size / 512) * 512;
  }
}

export const gzip = (b) => {
  const z = zlib.gzipSync(b, { level: 9 });
  z[9] = 3; // the same file whatever the computer that builds
  return z;
};

/** A Debian package: an "ar" file with three members. */
export function deb({ control, scripts, entries, mtime }) {
  const files = entries.filter((e) => e.type === 'file');
  const md5 = files.map((e) => `${crypto.createHash('md5').update(e.data).digest('hex')}  ${e.path.replace(/^\.\//, '')}`).join('\n');
  const inner = [{ path: '.', type: 'dir', mode: 0o755 }, { path: './control', type: 'file', mode: 0o644, data: Buffer.from(control) }, { path: './md5sums', type: 'file', mode: 0o644, data: Buffer.from(`${md5}\n`) }];
  for (const [name, text] of Object.entries(scripts)) inner.push({ path: `./${name}`, type: 'file', mode: 0o755, data: Buffer.from(text) });
  const members = [['debian-binary', Buffer.from('2.0\n')], ['control.tar.gz', gzip(tar(inner, { mtime }))], ['data.tar.gz', gzip(tar(entries, { mtime }))]];
  const out = [Buffer.from('!<arch>\n')];
  for (const [name, data] of members) out.push(Buffer.from(`${name.padEnd(16)}${String(mtime).padEnd(12)}${'0'.padEnd(6)}${'0'.padEnd(6)}${'100644'.padEnd(8)}${String(data.length).padEnd(10)}\`\n`), data, pad(data.length, 2));
  return Buffer.concat(out);
}

// ---------- RPM ----------
const RPM = { INT16: 3, INT32: 4, STRING: 6, BIN: 7, STRINGS: 8, I18N: 9 };

/** A header structure: an index of typed tags, their values, and the "region" that signatures and digests cover. */
function rpmHeader(tags, region) {
  const index = [];
  const store = [];
  let at = 0;
  const put = (b, align = 1) => {
    const gap = pad(at, align);
    store.push(gap, b);
    const start = at + gap.length;
    at = start + b.length;
    return start;
  };
  for (const [tag, type, value] of tags.sort((a, b) => a[0] - b[0])) {
    const list = Array.isArray(value) ? value : [value];
    let data, count = list.length, align = 1;
    if (type === RPM.INT32) (data = Buffer.alloc(4 * count), list.forEach((v, i) => data.writeUInt32BE(v >>> 0, 4 * i)), align = 4);
    else if (type === RPM.INT16) (data = Buffer.alloc(2 * count), list.forEach((v, i) => data.writeUInt16BE(v & 0xffff, 2 * i)), align = 2);
    else if (type === RPM.BIN) (data = value, count = value.length);
    else data = Buffer.concat(list.map((s) => Buffer.from(`${s}\0`)));
    index.push([tag, type, put(data, align), count]);
  }
  const entries = index.length + 1;
  const trailer = Buffer.alloc(16);
  trailer.writeUInt32BE(region, 0);
  trailer.writeUInt32BE(RPM.BIN, 4);
  trailer.writeInt32BE(-16 * entries, 8);
  trailer.writeUInt32BE(16, 12);
  index.unshift([region, RPM.BIN, put(trailer), 16]);
  const head = Buffer.alloc(16 + 16 * entries);
  head.set([0x8e, 0xad, 0xe8, 0x01], 0);
  head.writeUInt32BE(entries, 8);
  head.writeUInt32BE(at, 12);
  index.forEach((e, i) => e.forEach((v, j) => head.writeUInt32BE(v >>> 0, 16 + 16 * i + 4 * j)));
  return Buffer.concat([head, ...store]);
}

function cpio(entries, mtime) {
  const out = [];
  let at = 0;
  const push = (b) => (out.push(b), (at += b.length));
  const add = (name, mode, data, ino) => {
    const h = [ino, mode, 0, 0, 1, mtime, data.length, 0, 0, 0, 0, name.length + 1, 0].map((n) => n.toString(16).padStart(8, '0')).join('');
    push(Buffer.from(`070701${h}${name}\0`, 'latin1'));
    push(pad(at, 4));
    push(data);
    push(pad(at, 4));
  };
  entries.forEach((e, i) => add(`.${e.path}`, e.unixMode, e.type === 'file' ? e.data : e.type === 'link' ? Buffer.from(e.target) : Buffer.alloc(0), i + 1));
  add('TRAILER!!!', 0, Buffer.alloc(0), 0);
  return Buffer.concat(out);
}

/** An RPM package (format 4), with the digests current versions of rpm ask for. Signing is a later step: rpmsign --addsign. */
export function rpm({ name, version, release, arch, summary, description, license, url, vendor, group, requires, provides = [], scripts, entries, mtime }) {
  const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
  const list = entries.map((e) => ({ ...e, path: e.path.replace(/^\./, ''), unixMode: { file: 0o100000, dir: 0o040000, link: 0o120000 }[e.type] | (e.type === 'link' ? 0o777 : e.mode) })).filter((e) => e.path && e.path !== '/').sort((a, b) => (a.path < b.path ? -1 : 1));
  const payload = cpio(list, mtime);
  const packed = gzip(payload);
  const dirs = [...new Set(list.map((e) => e.path.slice(0, e.path.lastIndexOf('/') + 1)))].sort();
  const size = list.reduce((n, e) => n + (e.data?.length ?? 0), 0);
  const LIB = (1 << 24) | 8; // rpmlib(…) and "less or equal"
  const deps = [
    ...requires.map(([n, flags = 0, v = '']) => [n, flags, v]),
    ['/bin/sh', 1280 | 512 | 4096 | 8192, ''],
    ['rpmlib(CompressedFileNames)', LIB | 2, '3.0.4-1'],
    ['rpmlib(FileDigests)', LIB | 2, '4.6.0-1'],
    ['rpmlib(PayloadFilesHavePrefix)', LIB | 2, '4.0-1'],
  ];
  const { INT16, INT32, STRING, STRINGS, I18N } = RPM;
  const tags = [
    [100, STRINGS, ['C']],
    [1000, STRING, name], [1001, STRING, version], [1002, STRING, release],
    [1004, I18N, summary], [1005, I18N, description],
    [1006, INT32, mtime], [1007, STRING, 'build'], [1009, INT32, size],
    [1011, STRING, vendor], [1014, STRING, license], [1016, I18N, group], [1020, STRING, url],
    [1021, STRING, 'linux'], [1022, STRING, arch],
    [1028, INT32, list.map((e) => (e.type === 'link' ? e.target.length : (e.data?.length ?? (e.type === 'dir' ? 4096 : 0))))],
    [1030, INT16, list.map((e) => e.unixMode)], [1033, INT16, list.map(() => 0)], [1034, INT32, list.map(() => mtime)],
    [1035, STRINGS, list.map((e) => (e.type === 'file' ? sha256(e.data) : ''))],
    [1036, STRINGS, list.map((e) => (e.type === 'link' ? e.target : ''))],
    [1037, INT32, list.map(() => 0)],
    [1039, STRINGS, list.map(() => 'root')], [1040, STRINGS, list.map(() => 'root')],
    [1044, STRING, `${name}-${version}-${release}.src.rpm`],
    [1045, INT32, list.map(() => 0xffffffff)],
    [1047, STRINGS, [name, `${name}(${arch === 'x86_64' ? 'x86-64' : 'aarch-64'})`, ...provides]], [1112, INT32, [8, 8, ...provides.map(() => 0)]], [1113, STRINGS, [`${version}-${release}`, `${version}-${release}`, ...provides.map(() => '')]],
    [1048, INT32, deps.map((d) => d[1])], [1049, STRINGS, deps.map((d) => d[0])], [1050, STRINGS, deps.map((d) => d[2])],
    [1064, STRING, '4.18.0'],
    [1095, INT32, list.map(() => 1)], [1096, INT32, list.map((_, i) => i + 1)], [1097, STRINGS, list.map(() => '')],
    [1116, INT32, list.map((e) => dirs.indexOf(e.path.slice(0, e.path.lastIndexOf('/') + 1)))], [1117, STRINGS, list.map((e) => e.path.slice(e.path.lastIndexOf('/') + 1))], [1118, STRINGS, dirs],
    [1124, STRING, 'cpio'], [1125, STRING, 'gzip'], [1126, STRING, '9'],
    [5011, INT32, 8], // SHA-256 for the files
    [5092, STRINGS, [sha256(packed)]], [5093, INT32, 8], [5097, STRINGS, [sha256(payload)]],
  ];
  const SCRIPTS = { pre: [1023, 1085], post: [1024, 1086], preun: [1025, 1087], postun: [1026, 1088], posttrans: [1152, 1154] };
  for (const [k, text] of Object.entries(scripts)) tags.push([SCRIPTS[k][0], STRING, text], [SCRIPTS[k][1], STRING, '/bin/sh']);
  const header = rpmHeader(tags, 63);
  const signature = rpmHeader([
    [269, STRING, crypto.createHash('sha1').update(header).digest('hex')],
    [273, STRING, sha256(header)],
    [1000, INT32, header.length + packed.length],
    [1004, RPM.BIN, crypto.createHash('md5').update(header).update(packed).digest()],
    [1007, INT32, payload.length],
  ], 62);
  const lead = Buffer.alloc(96);
  lead.set([0xed, 0xab, 0xee, 0xdb, 3, 0]);
  lead.writeUInt16BE(arch === 'x86_64' ? 1 : 19, 8);
  lead.write(`${name}-${version}-${release}`, 10, 65);
  lead.writeUInt16BE(1, 76);
  lead.writeUInt16BE(5, 78);
  return Buffer.concat([lead, signature, pad(signature.length, 8), header, packed]);
}

// ---------- ZIP ----------
export function zip(entries, { mtime }) {
  const d = new Date(mtime * 1000);
  const time = (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1);
  const date = ((d.getUTCFullYear() - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate();
  const out = [];
  const central = [];
  let at = 0;
  for (const e of entries.filter((x) => x.type === 'file')) {
    const name = Buffer.from(e.path);
    const packed = zlib.deflateRawSync(e.data, { level: 9 });
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(0x800, 6);
    h.writeUInt16LE(8, 8);
    h.writeUInt16LE(time, 10);
    h.writeUInt16LE(date, 12);
    h.writeUInt32LE(zlib.crc32(e.data), 14);
    h.writeUInt32LE(packed.length, 18);
    h.writeUInt32LE(e.data.length, 22);
    h.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    h.copy(c, 6, 4, 30);
    c.writeUInt32LE(at, 42);
    out.push(h, name, packed);
    central.push(c, name);
    at += 30 + name.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length / 2, 8);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...out, dir, end]);
}

export function* unzip(buf) {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  let p = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0; n--) {
    const [method, size, nameLen, extra, comment, at] = [buf.readUInt16LE(p + 10), buf.readUInt32LE(p + 20), buf.readUInt16LE(p + 28), buf.readUInt16LE(p + 30), buf.readUInt16LE(p + 32), buf.readUInt32LE(p + 42)];
    const path = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
    yield { path, read: () => (method ? zlib.inflateRawSync(buf.subarray(start, start + size)) : buf.subarray(start, start + size)) };
    p += 46 + nameLen + extra + comment;
  }
}
