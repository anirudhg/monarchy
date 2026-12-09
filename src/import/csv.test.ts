import { describe, expect, it } from 'vitest';
import { parseCsv } from './csv';

function rows(text: string): string[][] {
  const result = parseCsv(text);
  if (!result.ok) throw new Error(result.error);
  return result.rows;
}

describe('parseCsv', () => {
  it('parses simple rows with LF or CRLF endings', () => {
    expect(rows('a,b,c\n1,2,3\n')).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
    ]);
    expect(rows('a,b\r\n1,2\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(rows('a,b\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('handles quoted fields with commas, quotes and newlines', () => {
    expect(rows('"AMAZON, INC","say ""hi""","line1\nline2"\n')).toEqual([
      ['AMAZON, INC', 'say "hi"', 'line1\nline2'],
    ]);
  });

  it('keeps empty fields, including a trailing empty field', () => {
    expect(rows('a,,c,\n')).toEqual([['a', '', 'c', '']]);
  });

  it('strips a byte-order mark and drops blank lines', () => {
    expect(rows('﻿a,b\n\n1,2\n\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('returns no rows for empty input', () => {
    expect(rows('')).toEqual([]);
  });

  it('rejects an unclosed quote', () => {
    expect(parseCsv('a,"b\n1,2').ok).toBe(false);
  });

  it('rejects text after a closing quote', () => {
    expect(parseCsv('"a"b,c').ok).toBe(false);
  });
});
