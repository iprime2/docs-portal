// Safe for client code.
/** Rows shown in a table preview (CSV, TSV and each sheet of a workbook); the rest is left to download. */
export const ROW_LIMIT = 1000;

/**
 * Splits CSV (RFC 4180: quoted fields may hold the delimiter, newlines and doubled quotes) into rows of
 * fields, stopping after `limit` rows. `more` says whether rows were left out.
 */
export function parseCsv(text: string, delimiter = ",", limit = ROW_LIMIT): { rows: string[][]; more: boolean } {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const endRow = () => {
    row.push(field);
    rows.push(row);
    row = [];
    field = "";
  };
  for (; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') field += text[++i];
      else quoted = false;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      if (rows.length === limit) return { rows, more: true };
      endRow();
    } else field += c;
  }
  if (field !== "" || row.length > 0) {
    if (rows.length === limit) return { rows, more: true };
    endRow();
  }
  return { rows, more: false };
}
