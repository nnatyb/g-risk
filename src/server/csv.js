// CSV files for spreadsheets.

/**
 * One cell. Text that a spreadsheet would run as a formula gets an apostrophe in front, at the start of the
 * cell and also after a comma, semicolon, tab or line break: a spreadsheet set to another separator than the
 * file's starts a new cell there.
 */
function cell(v) {
  const s = String(v ?? '')
    .replace(/^(?=[=+\-@\t\r])/, "'")
    .replace(/([;,\t\r\n]"*)(?=[=+@]|-\S)/g, "$1'");
  return /[",;\t\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** A CSV file with the separator that spreadsheets expect in this language, so a double click opens it in columns. */
export function csvFile(rows, t) {
  const sep = t.lang === 'fr' ? ';' : ',';
  return `\ufeff${rows.map((r) => r.map(cell).join(sep)).join('\r\n')}\r\n`;
}
