// Writes an Excel workbook: several sheets with a title, a colored header row that stays visible, filters, real
// numbers and dates, and cells in the color of a risk level. No library: an .xlsx file is a ZIP of XML.
import { zipSync, xmlText, xmlEsc as esc, XML_HEAD as XML, inkOn } from './zip.js';
import { APP_NAME } from '../core/app.js';

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const MAIN = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const PKG = 'http://schemas.openxmlformats.org/package/2006';
const DOC = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rgb = (hex) => `FF${String(hex ?? '').replace('#', '').toUpperCase().padStart(6, '0').slice(0, 6)}`;
export const colName = (i) => (i >= 26 ? colName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
/** Days since 30 December 1899, as Excel counts them. */
const serial = (day) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86400000) + 25569;

class Styles {
  constructor() {
    this.fonts = ['<font><sz val="10"/><name val="Calibri"/></font>'];
    this.fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
    this.formats = new Map();
    this.xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
    this.known = new Map();
  }
  static index(list, xml) {
    const i = list.indexOf(xml);
    return i >= 0 ? i : list.push(xml) - 1;
  }
  /** { bold, size, color, fill, format, wrap, border, center } -> style number */
  get(s) {
    const key = JSON.stringify(s);
    if (this.known.has(key)) return this.known.get(key);
    const font = Styles.index(this.fonts, `<font>${s.bold ? '<b/>' : ''}<sz val="${s.size ?? 10}"/>${s.color ? `<color rgb="${rgb(s.color)}"/>` : ''}<name val="Calibri"/></font>`);
    const fill = s.fill ? Styles.index(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="${rgb(s.fill)}"/></patternFill></fill>`) : 0;
    if (s.format && !this.formats.has(s.format)) this.formats.set(s.format, 164 + this.formats.size);
    const i = this.xfs.push(`<xf numFmtId="${this.formats.get(s.format) ?? 0}" fontId="${font}" fillId="${fill}" borderId="${s.border ? 1 : 0}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment${s.center ? ' horizontal="center"' : ''} vertical="top"${s.wrap ? ' wrapText="1"' : ''}/></xf>`) - 1;
    this.known.set(key, i);
    return i;
  }
  xml() {
    const formats = [...this.formats].map(([f, id]) => `<numFmt numFmtId="${id}" formatCode="${esc(f)}"/>`).join('');
    return `${XML}<styleSheet ${MAIN}>${formats ? `<numFmts count="${this.formats.size}">${formats}</numFmts>` : ''}<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts><fills count="${this.fills.length}">${this.fills.join('')}</fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFDDE2E8"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }
}

/**
 * sheets: [{ name, title, note, columns: [{ label, width, choices }], rows: [[cell]] }]; choices: a list to pick from.
 * made: a line under each table and at the bottom of each printed page.
 * A cell: text, number, null, { date }, { money, currency }, { percent }, { band: { label, color } }.
 */
export function workbook(sheets, { primary = '#1f3a5f', creator = APP_NAME, dateFormat = 'yyyy-mm-dd', made = '' } = {}) {
  const st = new Styles();
  const inline = (ref, style, x) => `<c r="${ref}" s="${st.get(style)}" t="inlineStr"><is><t xml:space="preserve">${esc(String(x).slice(0, 32000))}</t></is></c>`;
  const body = { wrap: true, border: true };
  const cell = (ref, v) => {
    const empty = `<c r="${ref}" s="${st.get(body)}"/>`;
    const number = (n, style = {}) => (Number.isFinite(n) ? `<c r="${ref}" s="${st.get({ border: true, ...style })}"><v>${n}</v></c>` : empty);
    if (v === null || v === undefined || v === '') return empty;
    if (typeof v === 'number') return number(v);
    if (typeof v !== 'object') return inline(ref, body, v);
    if ('date' in v) return /^\d{4}-\d{2}-\d{2}/.test(v.date ?? '') ? number(serial(v.date.slice(0, 10)), { format: dateFormat }) : empty;
    if ('money' in v) return number(v.money, { format: `#,##0 "${xmlText(v.currency).replace(/["\\]/g, '')}"` });
    if ('percent' in v) return number(v.percent, { format: '0%' });
    return v.band ? inline(ref, { ...body, fill: v.band.color, color: inkOn(v.band.color), bold: true, center: true }, v.band.label) : empty;
  };

  const names = new Set();
  const nameOf = (x) => {
    const base = xmlText(x).replace(/[[\]:*?/\\']/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31).trim() || 'Sheet';
    let n = base;
    for (let i = 2; names.has(n.toLowerCase()); i++) n = `${base.slice(0, 27)} ${i}`;
    names.add(n.toLowerCase());
    return n;
  };
  const parts = {};
  const listed = sheets.map((s, i) => {
    const name = nameOf(s.name);
    const rows = [];
    const line = (style, text) => rows.push(`<row r="${rows.length + 1}">${inline(`A${rows.length + 1}`, style, text)}</row>`);
    if (s.title) line({ bold: true, size: 14, color: primary }, s.title);
    if (s.note) line({ color: '#6b7480' }, s.note);
    const head = rows.length ? rows.length + 2 : 1; // an empty row under the title
    const end = head + s.rows.length;
    const last = colName(Math.max(s.columns.length - 1, 0));
    const title = { bold: true, fill: primary, color: inkOn(primary), wrap: true, border: true };
    rows.push(`<row r="${head}">${s.columns.map((c, j) => inline(`${colName(j)}${head}`, title, c.label)).join('')}</row>`);
    s.rows.forEach((row, k) => rows.push(`<row r="${head + 1 + k}">${row.map((v, j) => cell(`${colName(j)}${head + 1 + k}`, v)).join('')}</row>`));
    if (made) rows.push(`<row r="${end + 2}">${inline(`A${end + 2}`, { color: '#6b7480' }, made)}</row>`); // after an empty row, outside the filter
    const below = `A${head + 1}`;
    // A choice cannot hold a comma, and the whole list is limited to 255 characters.
    const picks = s.rows.length ? s.columns.map((c, j) => c.choices && `<dataValidation type="list" allowBlank="1" sqref="${colName(j)}${head + 1}:${colName(j)}${end}"><formula1>${esc(`"${c.choices.join(',')}"`)}</formula1></dataValidation>`).filter(Boolean) : [];
    const lists = picks.length ? `<dataValidations count="${picks.length}">${picks.join('')}</dataValidations>` : '';
    parts[`xl/worksheets/sheet${i + 1}.xml`] = `${XML}<worksheet ${MAIN}><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${last}${made ? end + 2 : end}"/><sheetViews><sheetView showGridLines="0"${i === 0 ? ' tabSelected="1"' : ''} workbookViewId="0"><pane ySplit="${head}" topLeftCell="${below}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="${below}" sqref="${below}"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="13.5"/><cols>${s.columns.map((c, j) => `<col min="${j + 1}" max="${j + 1}" width="${c.width ?? 18}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.join('')}</sheetData>${s.rows.length ? `<autoFilter ref="A${head}:${last}${end}"/>` : ''}${lists}<pageMargins left="0.4" right="0.4" top="0.5" bottom="${made ? 0.7 : 0.5}" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>${made ? `<headerFooter><oddFooter>${esc(`&C&8${made.replace(/&/g, '&&')}`)}</oddFooter></headerFooter>` : ''}</worksheet>`;
    return { name, filter: s.rows.length ? `'${name}'!$A$${head}:$${last}$${end}` : '' };
  });
  const filters = listed.map((s, i) => (s.filter ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${esc(s.filter)}</definedName>` : '')).join('');
  const type = (part, kind) => `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-${kind}+xml"/>`;
  return zipSync({
    '[Content_Types].xml': `${XML}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${type('xl/workbook.xml', 'officedocument.spreadsheetml.sheet.main')}${listed.map((_, i) => type(`xl/worksheets/sheet${i + 1}.xml`, 'officedocument.spreadsheetml.worksheet')).join('')}${type('xl/styles.xml', 'officedocument.spreadsheetml.styles')}${type('docProps/core.xml', 'package.core-properties')}</Types>`,
    '_rels/.rels': `${XML}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${DOC}/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="${PKG}/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    'docProps/core.xml': `${XML}<cp:coreProperties xmlns:cp="${PKG}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>${esc(creator)}</dc:creator></cp:coreProperties>`,
    'xl/workbook.xml': `${XML}<workbook ${MAIN} xmlns:r="${DOC}"><sheets>${listed.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${filters ? `<definedNames>${filters}</definedNames>` : ''}</workbook>`,
    'xl/_rels/workbook.xml.rels': `${XML}<Relationships xmlns="${PKG}/relationships">${listed.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${DOC}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${listed.length + 1}" Type="${DOC}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': st.xml(),
    ...parts,
  });
}
