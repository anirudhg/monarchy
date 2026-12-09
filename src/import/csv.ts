export type CsvResult = { ok: true; rows: string[][] } | { ok: false; error: string };

/**
 * Parse CSV text (RFC 4180): quoted fields, doubled quotes ("") inside quotes,
 * commas and newlines inside quotes, CRLF or LF line endings, and a leading
 * byte-order mark. Blank lines are dropped. Whitespace is kept as written;
 * callers trim.
 */
export function parseCsv(text: string): CsvResult {
  const input = text.startsWith('﻿') ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let fieldStarted = false;
  let line = 1;

  const endField = () => {
    row.push(field);
    field = '';
    fieldStarted = false;
  };
  const endRow = () => {
    endField();
    if (!(row.length === 1 && row[0] === '')) rows.push(row);
    row = [];
  };

  for (let i = 0; i < input.length; i++) {
    const char = input.charAt(i);
    if (inQuotes) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
          const next = input[i + 1];
          if (next !== undefined && next !== ',' && next !== '\n' && next !== '\r') {
            return {
              ok: false,
              error: `Unexpected text after a closing quote on line ${String(line)}`,
            };
          }
        }
      } else {
        if (char === '\n') line++;
        field += char;
      }
      continue;
    }

    if (char === '"' && !fieldStarted) {
      inQuotes = true;
      fieldStarted = true;
    } else if (char === ',') {
      endField();
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[i + 1] === '\n') i++;
      endRow();
      line++;
    } else {
      field += char;
      fieldStarted = true;
    }
  }

  if (inQuotes) {
    return {
      ok: false,
      error: `A quoted field is never closed (starts before line ${String(line)})`,
    };
  }
  if (field !== '' || row.length > 0) endRow();
  return { ok: true, rows };
}
