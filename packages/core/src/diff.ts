import type { CellData, DiffRun, FrameSnapshot } from './types.js';
import { cellsEqual, emptyCell } from './cell.js';

/**
 * Compute the diff between two frame snapshots.
 * Returns an array of DiffRuns, where each run is a contiguous
 * sequence of changed cells on the same row.
 */
export function computeDiff(prev: FrameSnapshot, curr: FrameSnapshot): DiffRun[] {
  const runs: DiffRun[] = [];
  const rows = curr.length;

  for (let r = 0; r < rows; r++) {
    const prevRow = prev[r];
    const currRow = curr[r];
    const cols = currRow.length;
    let c = 0;

    while (c < cols) {
      // Skip unchanged cells
      if (prevRow && cellsEqual(prevRow[c] ?? emptyCell(), currRow[c])) {
        c++;
        continue;
      }

      // Start a new run of changed cells
      const startCol = c;
      const cells: CellData[] = [];

      while (c < cols && !(prevRow && cellsEqual(prevRow[c] ?? emptyCell(), currRow[c]))) {
        cells.push(currRow[c]);
        c++;
      }

      runs.push([r, startCol, ...cells] as DiffRun);
    }
  }

  return runs;
}

/**
 * Apply a diff to a base snapshot, producing a new snapshot.
 * The base snapshot is cloned (shallow row-level copy-on-write).
 */
export function applyDiff(base: FrameSnapshot, diff: DiffRun[]): FrameSnapshot {
  // Shallow clone rows
  const result: FrameSnapshot = base.map(row => [...row]);

  for (const run of diff) {
    const [row, startCol, ...cells] = run;
    if (!result[row]) continue;
    for (let i = 0; i < cells.length; i++) {
      result[row][startCol + i] = cells[i];
    }
  }

  return result;
}

/**
 * Count total changed cells in a diff.
 */
export function diffCellCount(diff: DiffRun[]): number {
  let count = 0;
  for (const run of diff) {
    count += run.length - 2; // subtract row and col
  }
  return count;
}

/**
 * Heuristic: should we emit a full frame instead of a diff?
 * If more than 50% of cells changed, a full frame is more efficient.
 */
export function shouldUseFull(diff: DiffRun[], totalCells: number): boolean {
  return diffCellCount(diff) > totalCells * 0.5;
}
