import { parse } from "csv-parse/sync";

export async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: {
      "user-agent": "flight-routes-backend/1.0"
    }
  });

  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }

  return res.text();
}

export function parseCsv<T extends Record<string, unknown>>(input: string): T[] {
  return parse(input, {
    columns: true,
    skip_empty_lines: true,
    relax_quotes: true,
    relax_column_count: true,
    trim: true
  }) as T[];
}

export function parseDelimitedRows(input: string): string[][] {
  return parse(input, {
    columns: false,
    skip_empty_lines: true,
    relax_quotes: true,
    relax_column_count: true,
    trim: true
  }) as string[][];
}
