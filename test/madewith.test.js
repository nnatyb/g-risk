// The line that says which application made a report: in every format and language, and gone when Branding turns it off.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startApp } from './helpers/app.js';
import { readXlsx, unzip } from '../src/server/xlsx.js';

const LINE = { en: 'Produced with CYPHER-Risk', fr: 'Produit avec CYPHER-Risk' };
let app;
let reg;
before(async () => {
  app = await startApp();
  reg = (await app.admin('POST', '/api/registers/demo', { company: 'saas' })).data;
});
after(() => app.stop());

/** The reports as text; SAVE_REPORTS=folder also keeps them, to look at them. */
async function reports(lang, keep = process.env.SAVE_REPORTS) {
  const out = {};
  for (const [name, url] of Object.entries({ html: `/report?lang=${lang}`, docx: `/report?format=docx&lang=${lang}`, xlsx: `/export?format=xlsx&lang=${lang}`, soa: `/compliance/export?lang=${lang}` })) {
    const r = await app.admin('GET', `/api/registers/${reg.id}${url}`);
    assert.equal(r.status, 200, name);
    if (keep) fs.writeFileSync(path.join(keep, `${name}-${lang}.${name === 'soa' ? 'xlsx' : name}`), r.buffer);
    out[name] = r.buffer;
  }
  return out;
}
const part = (buf, name) => unzip(buf).get(name)?.toString('utf8') ?? '';

test('every report says at the bottom which application made it', async () => {
  for (const [lang, line] of Object.entries(LINE)) {
    const r = await reports(lang);
    const html = r.html.toString('utf8');
    assert.ok(html.includes(`@bottom-center { content: "${line}"`), 'on each printed page');
    assert.ok(html.trimEnd().endsWith(`${line}</div>\n</body></html>`), 'after the annexes');
    assert.ok(part(r.docx, 'word/footer1.xml').includes(line), 'in the footer of the Word document');
    assert.ok(unzip(r.docx).has('word/media/mark.png') && part(r.docx, 'word/_rels/footer1.xml.rels').includes('media/mark.png'));
    for (const book of [r.xlsx, r.soa]) {
      for (const [name, xml] of unzip(book)) if (/worksheets\/sheet/.test(name)) assert.ok(xml.toString('utf8').includes(`<oddFooter>&amp;C&amp;8${line}</oddFooter>`), name);
      assert.equal(readXlsx(book).at(-1)[0], line, 'under the table');
    }
  }
});

test('Administration → Branding can turn the line off', async () => {
  const branding = (await app.admin('GET', '/api/settings/branding')).data;
  assert.equal((await app.admin('PUT', '/api/settings/branding', { ...branding, showPoweredBy: false })).status, 200);
  const r = await reports('en', '').finally(() => app.admin('PUT', '/api/settings/branding', branding));
  assert.ok(!r.html.toString('utf8').includes(LINE.en));
  assert.ok(!part(r.docx, 'word/footer1.xml').includes(LINE.en));
  assert.ok(!unzip(r.docx).has('word/media/mark.png'));
  for (const book of [r.xlsx, r.soa]) assert.notEqual(readXlsx(book).at(-1)[0], LINE.en);
});
