// Cells starting with these characters are run as formulas by Excel/Sheets.
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/** One CSV row: column name to cell value. Any value is stringified; null/undefined become empty. */
export type CsvRow = Record<string, unknown>;

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);

  let text = String(value);
  if (FORMULA_PREFIX.test(text)) {
    text = `'${text}`;
  }
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Converts an array of flat objects to CSV. Column order follows the first row's keys. */
export function toCSV(rows: CsvRow[] | null | undefined): string {
  if (!rows || rows.length === 0) return '';
  const headers = Object.keys(rows[0]);
  const lines = rows.map((row) => headers.map((header) => formatCell(row[header])).join(','));
  return [headers.map(formatCell).join(','), ...lines].join('\n');
}

/** Builds a CSV from rows and starts a browser download. */
export function downloadCSV(rows: CsvRow[] | null | undefined, filename: string): void {
  if (!rows || rows.length === 0) {
    console.warn('No data to export');
    return;
  }
  const blob = new Blob([toCSV(rows)], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
