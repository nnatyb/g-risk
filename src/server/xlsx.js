// Minimal reader for Excel workbooks (.xlsx), with Node.js built-ins only: it returns the cell texts of the
// first worksheet. Enough for importing inventories; formulas give their last computed value.
import zlib from 'node:zlib';

// A small file can describe a huge one. These limits are far above real workbooks and feeds.
const MAX_COLUMNS = 16384; // Excel's own limit (column XFD)
const MAX_CELLS = 3_000_000;
const tooLarge = () => Object.assign(new Error('Too large once decompressed'), { code: 'ERR_BUFFER_TOO_LARGE' });

/**
 * Files inside a ZIP archive: name -> Buffer (stored or deflated entries).
 * @param wanted  only read the files whose name passes this test
 * @param maxTotal  bytes allowed for all of them together, once decompressed
 */
export function unzip(buf, { wanted = () => true, maxTotal = 600_000_000 } = {}) {
  // End of central directory: last 22+ bytes, signature 0x06054b50.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Not a ZIP archive');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = new Map();
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Damaged ZIP directory');
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    p += 46 + nameLen + extraLen + commentLen;
    if (!wanted(name)) continue;
    const dataStart = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(dataStart, dataStart + compSize);
    const left = Math.min(maxTotal - total, 200 * 1024 * 1024);
    if (left <= 0) throw tooLarge();
    const out = method === 0 ? data : method === 8 ? zlib.inflateRawSync(data, { maxOutputLength: left }) : null;
    if (!out) continue;
    total += out.length;
    if (total > maxTotal) throw tooLarge();
    files.set(name, out);
  }
  return files;
}

const decode = (s) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&');

// Text of an <si> or <is> element: plain <t>, or rich text runs <r><t>…</t></r>; phonetic runs are skipped.
const richText = (xml) => decode([...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));

const colIndex = (ref) => {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + (ch.charCodeAt(0) - 64);
  if (!(n >= 1 && n <= MAX_COLUMNS)) throw new Error('Damaged workbook: impossible column');
  return n - 1;
};

/** The first worksheet as a table of strings (rows of cells). */
export function readXlsx(buf) {
  const files = unzip(buf, { wanted: (name) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(name), maxTotal: 250_000_000 });
  const text = (name) => files.get(name)?.toString('utf8');
  const workbook = text('xl/workbook.xml');
  if (!workbook) throw new Error('This file is not an Excel workbook (.xlsx)');
  const shared = [...(text('xl/sharedStrings.xml') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => richText(m[1]));

  // First sheet in workbook order, through the workbook relationships.
  const firstRid = workbook.match(/<sheet\b[^>]*\br:id="([^"]+)"/)?.[1];
  const rels = text('xl/_rels/workbook.xml.rels') ?? '';
  let target = firstRid && [...rels.matchAll(/<Relationship\b([^>]*)\/?>/g)].map((m) => m[1]).find((a) => a.includes(`Id="${firstRid}"`))?.match(/Target="([^"]+)"/)?.[1];
  if (target) target = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
  const sheet = text(target) ?? text('xl/worksheets/sheet1.xml');
  if (!sheet) throw new Error('The workbook has no worksheet');

  const table = [];
  let cells = 0;
  for (const rm of sheet.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const row = [];
    for (const cm of (rm[1] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1];
      const body = cm[2] ?? '';
      const ref = attrs.match(/\br="([A-Z]+\d+)"/)?.[1];
      const type = attrs.match(/\bt="([^"]+)"/)?.[1];
      const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let value = '';
      if (type === 's') value = shared[Number(v)] ?? '';
      else if (type === 'inlineStr') value = richText(body.match(/<is>([\s\S]*?)<\/is>/)?.[1] ?? '');
      else if (type === 'b') value = v === '1' ? 'TRUE' : v === '0' ? 'FALSE' : '';
      else if (v !== undefined) value = decode(v);
      const idx = ref ? colIndex(ref) : row.length;
      while (row.length < idx) row.push('');
      row[idx] = value;
    }
    cells += row.length;
    if (cells > MAX_CELLS) throw tooLarge();
    table.push(row);
  }
  return table.filter((r) => r.some((c) => String(c).trim() !== ''));
}
