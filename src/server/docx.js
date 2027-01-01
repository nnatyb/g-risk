// Turns the HTML of a report into a real Word document (.docx): headings Word can navigate, tables with repeated
// header rows, page numbers, landscape pages for wide tables. It reads the HTML that report.js writes, not any HTML.
import { zipSync, xmlEsc as esc, XML_HEAD as XML, inkOn } from './zip.js';
import { APP_NAME } from '../core/app.js';

export const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006';
const NS = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}"`;
const A4 = { w: 11906, h: 16838 }; // in twentieths of a point
const MARGIN = 1020;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' };
const decode = (s) => s.replace(/&(#\d+|#x[\da-f]+|\w+);/gi, (m, x) => (x[0] === '#' ? String.fromCodePoint(x[1].toLowerCase() === 'x' ? parseInt(x.slice(2), 16) : Number(x.slice(1))) : ENTITIES[x] ?? m));
const hex = (c) => (/^#[\da-f]{6}$/i.test(c ?? '') ? c.slice(1).toUpperCase() : null);

// ---------- HTML to a tree ----------
const VOID = new Set(['br', 'img', 'meta', 'hr', 'col']);
const TOKEN = /<!--[\s\S]*?-->|<!DOCTYPE[^>]*>|<(style|script|svg|title)\b[\s\S]*?<\/\1>|<\/([a-z][\w-]*)\s*>|<([a-z][\w-]*)((?:\s+[\w:-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*\/?>|[^<]+|</gi;

export function parseHtml(src) {
  const root = { tag: 'root', attrs: {}, kids: [] };
  const open = [root];
  for (const m of src.matchAll(TOKEN)) {
    const [all, skipped, closing, opening, attributes] = m;
    if (skipped || all.startsWith('<!')) continue;
    if (closing) {
      const i = open.findLastIndex((n) => n.tag === closing.toLowerCase());
      if (i > 0) open.length = i;
    } else if (opening) {
      const attrs = {};
      for (const a of (attributes ?? '').matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g)) attrs[a[1].toLowerCase()] = decode(a[2] ?? a[3] ?? '');
      const node = { tag: opening.toLowerCase(), attrs, kids: [] };
      open.at(-1).kids.push(node);
      if (!VOID.has(node.tag)) open.push(node);
    } else open.at(-1).kids.push({ text: decode(all) });
  }
  return root;
}
const styleOf = (n) => Object.fromEntries((n.attrs.style ?? '').split(';').map((x) => x.split(':').map((y) => y.trim())).filter((x) => x.length === 2));
const has = (n, c) => (n.attrs?.class ?? '').split(/\s+/).includes(c);
const find = (n, tag) => (n.tag === tag ? n : (n.kids ?? []).reduce((f, k) => f ?? find(k, tag), null));

/** Width and height of a PNG or a JPEG. */
function pictureSize(buf) {
  if (buf.readUInt32BE(0) === 0x89504e47) return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  for (let i = 2; i + 9 < buf.length && buf[i] === 0xff; i += 2 + buf.readUInt16BE(i + 2)) {
    if (buf[i + 1] >= 0xc0 && buf[i + 1] <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(buf[i + 1])) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
  }
  return null;
}

const BLOCK = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'table', 'ul', 'ol', 'section', 'body']);

class Writer {
  constructor({ primary, accent }) {
    this.P = hex(primary) ?? '1F3A5F';
    this.A = hex(accent) ?? '2F6FDB';
    this.media = [];
    this.wide = false; // inside a landscape part
  }

  run(text, f = {}) {
    return `<w:r><w:rPr>${f.bold ? '<w:b/>' : ''}${f.italic ? '<w:i/>' : ''}${f.caps ? '<w:caps/>' : ''}${f.color ? `<w:color w:val="${f.color}"/>` : ''}${f.size ? `<w:sz w:val="${f.size}"/>` : ''}${f.shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${f.shade}"/>` : ''}</w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
  }

  picture(n) {
    const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(n.attrs.src ?? '');
    const buf = m && Buffer.from(m[2], 'base64');
    const size = buf?.length > 24 ? pictureSize(buf) : null;
    if (!size?.[0] || !size[1]) return '';
    const k = Math.min(2880000 / size[0], 1008000 / size[1], 9525); // at most 80 × 28 mm
    const id = this.media.push({ name: `image${this.media.length + 1}.${m[1]}`, buf });
    return this.drawing(`img${id}`, id, size.map((x) => Math.round(x * k)), n.attrs.alt);
  }

  /** A picture of the part that names it rel; size: [width, height] in EMU; lower: half-points under the line of text. */
  drawing(rel, id, [cx, cy], alt = '', lower = 0) {
    const ext = `cx="${cx}" cy="${cy}"`;
    const dml = 'http://schemas.openxmlformats.org/drawingml/2006';
    return `<w:r>${lower ? `<w:rPr><w:position w:val="-${lower}"/></w:rPr>` : ''}<w:drawing><wp:inline xmlns:wp="${dml}/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent ${ext}/><wp:docPr id="${id}" name="Picture ${id}" descr="${esc(alt)}"/><a:graphic xmlns:a="${dml}/main"><a:graphicData uri="${dml}/picture"><pic:pic xmlns:pic="${dml}/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rel}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${ext}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  }

  /** The look of a node, from its tag and the classes of the report. */
  format(n, f) {
    const g = { ...f };
    if (n.tag === 'b' || n.tag === 'th') g.bold = true;
    if (n.tag === 'i') g.italic = true;
    if (has(n, 'muted')) g.color = '6B7480';
    if (has(n, 'small') || has(n, 'refs')) g.size = Math.min(17, f.size ?? 17);
    if (has(n, 'v')) Object.assign(g, { bold: true, size: 34, color: this.P });
    if (has(n, 'l')) Object.assign(g, { size: 16, color: '5B6472' });
    if (has(n, 'org')) Object.assign(g, { bold: true, size: 26, color: this.P });
    if (has(n, 'sub')) Object.assign(g, { size: 30, color: '3B4452' });
    if (has(n, 'class')) Object.assign(g, { bold: true, caps: true, color: this.P });
    if (has(n, 'footer')) Object.assign(g, { size: 17, color: '6B7480' });
    if (has(n, 'chip')) {
      const s = styleOf(n);
      Object.assign(g, { bold: true, size: Math.min(17, f.size ?? 17), shade: hex(s.background) ?? undefined, color: hex(s.color) ?? g.color });
    }
    return g;
  }

  inline(n, f) {
    if (n.text !== undefined) {
      const x = n.text.replace(/[ \t\r\n]+/g, ' ');
      return x ? this.run(x, f) : '';
    }
    if (n.tag === 'br') return '<w:r><w:br/></w:r>';
    if (n.tag === 'img') return this.picture(n);
    const g = this.format(n, f);
    const inner = n.kids.map((k) => this.inline(k, g)).join('');
    // A space on each side of a chip, so that its color shows around the text.
    return has(n, 'chip') ? `${this.run(' ', g)}${inner}${this.run(' ', g)}` : inner;
  }

  para(runs, p = {}) {
    return `<w:p><w:pPr>${p.style ? `<w:pStyle w:val="${p.style}"/>` : ''}${p.keep ? '<w:keepNext/>' : ''}${p.breakBefore ? '<w:pageBreakBefore/>' : ''}${p.num ? `<w:numPr><w:ilvl w:val="${Math.min(p.level, 8)}"/><w:numId w:val="${p.num}"/></w:numPr>` : ''}${p.space !== undefined ? `<w:spacing w:before="${p.before ?? 0}" w:after="${p.space}"/>` : ''}${p.center ? '<w:jc w:val="center"/>' : ''}</w:pPr>${runs}</w:p>`;
  }

  /** The blocks inside a node; text between blocks becomes a paragraph of its own. */
  blocks(n, f = {}, p = {}) {
    const out = [];
    let line = '';
    const flush = () => {
      if (/<w:drawing>/.test(line) || line.replace(/<[^>]+>/g, '').trim()) out.push(this.para(line, p));
      line = '';
    };
    for (const k of n.kids) {
      if (k.text !== undefined || !BLOCK.has(k.tag)) line += this.inline(k, f);
      else {
        flush();
        out.push(...this.block(k, f, p));
      }
    }
    flush();
    return out;
  }

  block(n, f, p) {
    if (has(n, 'noprint') || has(n, 'band')) return [];
    const g = this.format(n, f);
    const runs = () => n.kids.map((k) => this.inline(k, g)).join('');
    if (n.tag === 'h1') return [this.para(runs(), { style: 'Title' })];
    if (/^h[234]$/.test(n.tag)) return [this.para(runs(), { style: `Heading${n.tag[1] - 1}`, breakBefore: has(n, 'pagebreak') })];
    if (n.tag === 'p') return [this.para(runs(), { ...p, space: p.space ?? 120 })];
    if (n.tag === 'ul' || n.tag === 'ol') return this.list(n, g, 0, n.tag === 'ol' ? 2 : 1);
    if (n.tag === 'table') return [this.table(n, g), this.para('', { space: 60 })];
    if (has(n, 'bar')) {
      const s = styleOf(n.kids.find((k) => k.tag === 'span') ?? { attrs: {} });
      return [this.para(this.run('█'.repeat(Math.round((parseFloat(s.width) || 0) / 5)), { color: hex(s.background), size: 16 }), { space: 0 })];
    }
    if (has(n, 'cover')) return [...this.blocks(n, g, { space: 240 }), '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'];
    if (has(n, 'wide')) {
      this.wide = true;
      const inner = this.blocks(n, g, p);
      this.wide = false;
      return [this.endOfPart(false), ...inner, this.endOfPart(true)];
    }
    // A risk is drawn with a colored line on its left: the border of its table.
    return this.blocks(n, has(n, 'risk') ? { ...g, boxed: true } : g, has(n, 'class') ? { center: true, before: 1200, space: 0 } : p);
  }

  list(n, f, level, num) {
    return n.kids.filter((k) => k.tag === 'li').flatMap((li) => {
      const isList = (k) => k.tag === 'ul' || k.tag === 'ol';
      const g = this.format(li, f);
      return [this.para(li.kids.filter((k) => !isList(k)).map((k) => this.inline(k, g)).join(''), { num, level, space: 30 }), ...li.kids.filter(isList).flatMap((x) => this.list(x, f, level + 1, num))];
    });
  }

  table(n, f) {
    const rows = [];
    const collect = (x) => {
      for (const k of x.kids) {
        if (k.tag === 'tr') rows.push(k);
        else if (k.tag === 'tbody' || k.tag === 'thead') collect(k);
      }
    };
    collect(n);
    if (!rows.length) return this.para('', { space: 0 });
    const cellsOf = (r) => r.kids.filter((k) => k.tag === 'td' || k.tag === 'th');
    const span = (c) => Number(c.attrs.colspan) || 1;
    const cols = Math.max(...rows.map((r) => cellsOf(r).reduce((s, c) => s + span(c), 0)));
    // Widths in percent, from the first rows that give them; what remains is shared between the other columns.
    const given = Array(cols).fill(0);
    for (const r of rows.slice(0, 3)) {
      let i = 0;
      for (const c of cellsOf(r)) {
        const w = /^([\d.]+)%$/.exec(styleOf(c).width ?? (has(c, 'k') ? '28%' : ''));
        if (w && span(c) === 1 && !given[i]) given[i] = Number(w[1]);
        i += span(c);
      }
    }
    const free = given.filter((x) => !x).length;
    const left = free ? Math.max(100 - given.reduce((s, x) => s + x, 0), free * 5) / free : 0;
    const total = given.reduce((s, x) => s + (x || left), 0);
    const full = (this.wide ? A4.h : A4.w) - 2 * MARGIN;
    const widths = given.map((x) => Math.floor((full * (x || left)) / total));
    const sum = (a, b) => widths.slice(a, b).reduce((s, x) => s + x, 0);

    const [grid, heat, kpis] = ['grid', 'heat', 'kpis'].map((c) => has(n, c));
    const line = (side, color, size = 4) => `<w:${side} w:val="single" w:sz="${size}" w:space="0" w:color="${color}"/>`;
    const borders = heat || kpis
      ? ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => line(s, 'FFFFFF', 16)).join('')
      : grid ? line('bottom', 'E3E7EC') + line('insideH', 'E3E7EC')
        : has(n, 'sign') ? line('bottom', '8A93A0') + line('insideH', '8A93A0')
          : f.boxed ? line('left', this.A, 24) : '';
    const look = (c, head) => {
      if (head) return { bold: true, color: hex(inkOn(`#${this.P}`)) };
      if (heat) return c.tag === 'td' ? { color: hex(styleOf(c).color) } : { size: 15 };
      return has(c, 'k') || has(c, 'muted') ? { color: '5B6472' } : {};
    };
    const xml = rows.map((r, ri) => {
      const cells = cellsOf(r);
      const head = grid && ri === 0 && cells.every((c) => c.tag === 'th');
      let i = 0;
      const tcs = cells.map((c) => {
        const w = sum(i, i + span(c));
        i += span(c);
        const fill = head ? this.P : hex(styleOf(c).background) ?? (kpis ? 'F4F6F9' : null);
        const inner = this.blocks(c, { ...f, boxed: undefined, size: this.wide ? 15 : 19, ...look(c, head) }, { space: 20, center: heat });
        // A cell must end with a paragraph.
        if (!inner.length || inner.at(-1).endsWith('</w:tbl>')) inner.push(this.para('', { space: 0 }));
        return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${span(c) > 1 ? `<w:gridSpan w:val="${span(c)}"/>` : ''}${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ''}${heat ? '<w:vAlign w:val="center"/>' : ''}</w:tcPr>${inner.join('')}</w:tc>`;
      });
      if (i < cols) tcs.push(`<w:tc><w:tcPr><w:tcW w:w="${sum(i, cols)}" w:type="dxa"/>${cols - i > 1 ? `<w:gridSpan w:val="${cols - i}"/>` : ''}</w:tcPr><w:p/></w:tc>`);
      return `<w:tr><w:trPr><w:cantSplit/>${head ? '<w:tblHeader/>' : ''}</w:trPr>${tcs.join('')}</w:tr>`;
    }).join('');
    const caption = n.kids.find((k) => k.tag === 'caption');
    return `${caption ? this.para(caption.kids.map((k) => this.inline(k, { bold: true, color: this.P })).join(''), { space: 60, keep: true }) : ''}<w:tbl><w:tblPr><w:tblW w:w="${sum(0, cols)}" w:type="dxa"/>${borders ? `<w:tblBorders>${borders}</w:tblBorders>` : ''}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="90" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="90" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${xml}</w:tbl>`;
  }

  /** The page format of a part; Word reads it at the end of the part. */
  part(landscape) {
    return `<w:sectPr><w:footerReference w:type="default" r:id="rFooter"/><w:pgSz ${landscape ? `w:w="${A4.h}" w:h="${A4.w}" w:orient="landscape"` : `w:w="${A4.w}" w:h="${A4.h}"`}/><w:pgMar w:top="${MARGIN}" w:right="${MARGIN}" w:bottom="${MARGIN}" w:left="${MARGIN}" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr>`;
  }
  endOfPart(landscape) {
    return `<w:p><w:pPr>${this.part(landscape)}</w:pPr></w:p>`;
  }
}

function stylesXml({ font, lang, P, A }) {
  const f = esc(font);
  const heading = (n, size, before) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/>${n === 1 ? `<w:pBdr><w:bottom w:val="single" w:sz="10" w:space="3" w:color="${A}"/></w:pBdr>` : ''}<w:spacing w:before="${before}" w:after="100"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:color w:val="${P}"/><w:sz w:val="${size}"/></w:rPr></w:style>`;
  return `${XML}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${f}" w:eastAsia="${f}" w:hAnsi="${f}" w:cs="${f}"/><w:color w:val="1D232B"/><w:sz w:val="21"/><w:lang w:val="${lang === 'fr' ? 'fr-FR' : 'en-GB'}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="100" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="1800" w:after="200"/></w:pPr><w:rPr><w:b/><w:color w:val="${P}"/><w:sz w:val="56"/></w:rPr></w:style>${heading(1, 32, 400)}${heading(2, 25, 280)}${heading(3, 22, 200)}</w:styles>`;
}

function numberingXml() {
  const levels = (fmt, text) => [...Array(9).keys()].map((i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text(i)}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${300 + i * 280}" w:hanging="260"/></w:pPr></w:lvl>`).join('');
  const kind = (id, xml) => `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="hybridMultilevel"/>${xml}</w:abstractNum>`;
  return `${XML}<w:numbering ${NS}>${kind(0, levels('bullet', (i) => (i % 2 ? '–' : '•')))}${kind(1, levels('decimal', (i) => `%${i + 1}.`))}<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`;
}

/** options: { title, lang, primary, accent, font, footer, made }; made: { text, mark }, a line with a small PNG on every page */
export function docxFromHtml(source, { title = '', lang = 'en', primary, accent, font = 'Calibri', footer = '', made = null } = {}) {
  const w = new Writer({ primary, accent });
  const tree = parseHtml(source);
  const body = w.blocks(find(tree, 'body') ?? tree).join('');
  // A wide part at the very end gives its format to the document itself: otherwise an empty page would follow it.
  const wideEnd = w.endOfPart(true);
  const endsWide = body.endsWith(wideEnd);
  const content = endsWide ? `${body.slice(0, -wideEnd.length)}<w:p><w:pPr><w:spacing w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>` : body;
  const grey = { color: '6B7480', size: 16 };
  const greyRun = '<w:rPr><w:color w:val="6B7480"/><w:sz w:val="16"/></w:rPr>';
  const field = (code) => `<w:r>${greyRun}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${greyRun}<w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r>${greyRun}<w:fldChar w:fldCharType="separate"/></w:r>${w.run('1', grey)}<w:r>${greyRun}<w:fldChar w:fldCharType="end"/></w:r>`;
  const madeLine = made ? `<w:p><w:pPr><w:spacing w:after="0"/><w:jc w:val="center"/></w:pPr>${w.drawing('rMark', 9000, [130000, 130000], '', 5)}${w.run(`  ${made.text}`, grey)}</w:p>` : '';
  const type = (part, kind) => `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-${kind}+xml"/>`;
  const rel = (id, kind, target) => `<Relationship Id="${id}" Type="${REL}/${kind}" Target="${target}"/>`;
  const word = 'officedocument.wordprocessingml';
  return zipSync({
    '[Content_Types].xml': `${XML}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>${type('word/document.xml', `${word}.document.main`)}${type('word/styles.xml', `${word}.styles`)}${type('word/numbering.xml', `${word}.numbering`)}${type('word/footer1.xml', `${word}.footer`)}${type('docProps/core.xml', 'package.core-properties')}</Types>`,
    '_rels/.rels': `${XML}<Relationships xmlns="${PKG}/relationships">${rel('rId1', 'officeDocument', 'word/document.xml')}<Relationship Id="rId2" Type="${PKG}/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    'docProps/core.xml': `${XML}<cp:coreProperties xmlns:cp="${PKG}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(title)}</dc:title><dc:creator>${APP_NAME}</dc:creator></cp:coreProperties>`,
    'word/document.xml': `${XML}<w:document ${NS}><w:body>${content}${w.part(endsWide)}</w:body></w:document>`,
    'word/styles.xml': stylesXml({ font, lang, P: w.P, A: w.A }),
    'word/numbering.xml': numberingXml(),
    'word/footer1.xml': `${XML}<w:ftr ${NS}><w:p><w:pPr><w:pBdr><w:top w:val="single" w:sz="4" w:space="4" w:color="D5DAE1"/></w:pBdr><w:jc w:val="center"/></w:pPr>${w.run(`${footer} · `, grey)}${field('PAGE')}${w.run(' / ', grey)}${field('NUMPAGES')}</w:p>${madeLine}</w:ftr>`,
    ...(made ? { 'word/_rels/footer1.xml.rels': `${XML}<Relationships xmlns="${PKG}/relationships">${rel('rMark', 'image', 'media/mark.png')}</Relationships>`, 'word/media/mark.png': Buffer.from(made.mark.split(',')[1], 'base64') } : {}),
    'word/_rels/document.xml.rels': `${XML}<Relationships xmlns="${PKG}/relationships">${rel('rStyles', 'styles', 'styles.xml')}${rel('rNum', 'numbering', 'numbering.xml')}${rel('rFooter', 'footer', 'footer1.xml')}${w.media.map((m, i) => rel(`img${i + 1}`, 'image', `media/${m.name}`)).join('')}</Relationships>`,
    ...Object.fromEntries(w.media.map((m) => [`word/media/${m.name}`, m.buf])),
  });
}
