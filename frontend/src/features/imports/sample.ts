import type { SourceRecord } from '@shared/import-readers';
import { cellText, compileMapping, type ImportDataset, type ImportMapping, type MappedRow, type RowIssue } from '@shared/imports';

export interface SampleProblem {
  field: string;
  message: string;
  level: RowIssue['level'];
  count: number;
  example?: string;
}

export interface SampleCheck {
  ok: number;
  rejected: number;
  skipped: number;
  /** The first rows that can be imported, as they will be stored. */
  rows: { rowNo: number; row: MappedRow }[];
  /** Problems found, most frequent first. */
  problems: SampleProblem[];
  /** Locations of the rows that can be imported. */
  points: [number, number][];
}

/**
 * Runs the import's own row check over the sample, so every change to the mapping shows at once what would be
 * imported – the same compiled function later checks every row of the file in the worker and again on the server.
 */
export function checkSample(
  dataset: ImportDataset,
  mapping: ImportMapping,
  records: readonly SourceRecord[],
  rowNumbers?: readonly number[],
  keepRows = 40,
): SampleCheck {
  const check = compileMapping(dataset, mapping);
  const out: SampleCheck = { ok: 0, rejected: 0, skipped: 0, rows: [], problems: [], points: [] };
  const problems = new Map<string, SampleProblem>();
  const note = (issue: RowIssue) => {
    const key = `${issue.level}|${issue.field}|${issue.message}`;
    const p = problems.get(key);
    if (p) p.count++;
    else problems.set(key, { field: issue.field, message: issue.message, level: issue.level, count: 1, example: issue.value || undefined });
  };
  records.forEach((record, i) => {
    const rowNo = rowNumbers?.[i] ?? i + 1;
    const result = check(record, rowNo);
    if (result.kind === 'skipped') out.skipped++;
    else if (result.kind === 'rejected') {
      out.rejected++;
      for (const issue of result.issues) if (issue.level === 'error') note(issue);
    } else {
      out.ok++;
      for (const issue of result.warnings) note(issue);
      if (out.rows.length < keepRows) out.rows.push({ rowNo, row: result.row });
      const { latitude, longitude } = result.row;
      if (typeof latitude === 'number' && typeof longitude === 'number') out.points.push([latitude, longitude]);
    }
  });
  out.problems = [...problems.values()].sort((a, b) => (a.level === b.level ? b.count - a.count : a.level === 'error' ? -1 : 1));
  return out;
}

/** The values of a column (the first non-empty of several), most frequent first. */
export function distinctValues(records: readonly SourceRecord[], columns: readonly string[], limit = 40): { value: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of records) {
    let value: string | null = null;
    for (const c of columns) {
      value = cellText(r[c]);
      if (value !== null) break;
    }
    if (value !== null) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([value, count]) => ({ value, count }));
}

/** A short example of a column's values, for the column choices. */
export function exampleOf(records: readonly SourceRecord[], column: string): string | null {
  for (const r of records.slice(0, 200)) {
    const v = cellText(r[column]);
    if (v !== null) return v.length > 36 ? `${v.slice(0, 34)}…` : v;
  }
  return null;
}
