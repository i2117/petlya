const maxStitchHistory = 100;

export function chartStitchGrid(chart, emptyCellSymbol) {
  const emptyStitches = {};
  for (const [row, cells] of chart.cells.entries()) {
    const empty = [];
    for (const [col, cell] of cells.entries()) {
      if (cell.symbol === emptyCellSymbol) empty.push(col);
    }
    if (empty.length) emptyStitches[row] = empty;
  }
  return { cols: chart.cols, emptyStitches };
}

export function chartStitchSymbols(chart, emptyCellSymbol) {
  return chart.cells.map((row) => row.map(({ symbol, flipX, flipY }) => {
    if (symbol === emptyCellSymbol) return null;
    return `${symbol}:${flipX ? 1 : 0}${flipY ? 1 : 0}`;
  }));
}

export function countMatchingStitches(symbols, row, col) {
  const cells = symbols[row];
  const symbol = cells?.[col];
  if (symbol == null) return 0;
  let start = col;
  let end = col;
  while (start > 0 && cells[start - 1] === symbol) start--;
  while (end + 1 < cells.length && cells[end + 1] === symbol) end++;
  return end - start + 1;
}

function physicalRow(session, position) {
  return session.direction === "down" ? position : session.rows - 1 - position;
}

export function rowIsDone(session, row) {
  return session.workedRows ? Boolean(session.workedRows[row]) : physicalRow(session, row) < session.done;
}

export function jumpToRow(session, done, preserveProgress) {
  if (preserveProgress) {
    // Older sessions use the current position as the baseline for stitch edits.
    const workedRows = session.workedRows ?? Array.from({ length: session.rows }, (_, row) => rowIsDone(session, row));
    return { done, workedRows };
  }
  const target = physicalRow(session, done);
  const workedRows = session.direction === "down"
    ? Array.from({ length: session.rows }, (_, row) => row > target)
    : undefined;
  return { done, workedRows, stitchEdits: {}, stitchHistory: undefined };
}

export function stitchIsDone(session, row, col) {
  return !session.emptyStitches?.[row]?.includes(col)
    && (session.stitchEdits?.[row]?.[col] ?? rowIsDone(session, row));
}

function visitStitchChanges(session, { row, start, end, mark }, visit) {
  const defaultMark = rowIsDone(session, row);
  const empty = new Set(session.emptyStitches?.[row]);
  const current = session.stitchEdits?.[row] ?? {};
  const after = mark === defaultMark ? null : mark;
  for (let col = Math.min(start, end); col <= Math.max(start, end); col++) {
    if (empty.has(col) || (current[col] ?? defaultMark) === mark) continue;
    visit(col, current[col] ?? null, after);
  }
}

export function countStitchChanges(session, range) {
  let count = 0;
  visitStitchChanges(session, range, () => { count++; });
  return count;
}

export function editStitchRange(session, range) {
  const { row } = range;
  const edits = { ...session.stitchEdits?.[row] };
  const cells = [];
  visitStitchChanges(session, range, (col, before, after) => {
    if (after === null) delete edits[col];
    else edits[col] = after;
    cells.push({ col, before, after });
  });
  if (!cells.length) return null;
  const history = session.stitchHistory;
  const entries = [...(history?.entries.slice(0, history.applied) ?? []), { row, cells }].slice(-maxStitchHistory);
  return {
    stitchEdits: replaceRowEdits(session.stitchEdits, row, edits),
    stitchHistory: { entries, applied: entries.length },
  };
}

function replaceRowEdits(previous, row, edits) {
  const stitchEdits = { ...previous };
  if (Object.keys(edits).length) stitchEdits[row] = edits;
  else delete stitchEdits[row];
  return stitchEdits;
}

export function stepStitchHistory(session, delta) {
  if (!session.stitchHistory) return null;
  const { entries, applied } = session.stitchHistory;
  const entry = entries[delta < 0 ? applied - 1 : applied];
  if (!entry) return null;
  const { row, cells } = entry;
  const edits = { ...session.stitchEdits?.[row] };
  for (const { col, before, after } of cells) {
    const mark = delta < 0 ? before : after;
    if (mark === null) delete edits[col];
    else edits[col] = mark;
  }
  return {
    stitchEdits: replaceRowEdits(session.stitchEdits, row, edits),
    stitchHistory: { entries, applied: applied + delta },
  };
}

export function setRowsDone(session, done) {
  const changes = { done };
  const row = physicalRow(session, Math.min(done, session.done));
  if (session.workedRows) {
    changes.workedRows = session.workedRows.slice();
    changes.workedRows[row] = done > session.done;
  }
  const edits = session.stitchEdits?.[row];
  if (done > session.done && edits) {
    changes.stitchEdits = replaceRowEdits(session.stitchEdits, row,
      Object.fromEntries(Object.entries(edits).filter(([, mark]) => mark)));
  }
  return changes;
}

export function completedRows(session) {
  let completed = 0;
  for (let row = 0; row < session.rows; row++) {
    const baseline = rowIsDone(session, row);
    const edits = Object.values(session.stitchEdits?.[row] ?? {});
    const stitches = session.cols - (session.emptyStitches?.[row]?.length ?? 0);
    if (baseline ? !edits.includes(false) : stitches > 0 && edits.filter(Boolean).length === stitches) {
      completed++;
    }
  }
  return completed;
}

export function resizeStitchEdits(stitchEdits, rows, cols, rowOffset = 0) {
  const resized = {};
  for (const [index, edits] of Object.entries(stitchEdits ?? {})) {
    const row = Number(index) + rowOffset;
    if (row < 0 || row >= rows) continue;
    const visible = Object.entries(edits).filter(([col]) => Number(col) < cols);
    if (visible.length) resized[row] = Object.fromEntries(visible);
  }
  return resized;
}

export function resizeStitchHistory(history, rows, cols, rowOffset = 0) {
  if (!history) return;
  const entries = [];
  let applied = 0;
  for (const [index, entry] of history.entries.entries()) {
    const row = entry.row + rowOffset;
    if (row < 0 || row >= rows) continue;
    const visible = entry.cells.filter(({ col }) => col < cols);
    if (!visible.length) continue;
    entries.push({ row, cells: visible });
    if (index < history.applied) applied++;
  }
  return { entries, applied };
}

function forEachMarkedRun(session, row, visit, pending) {
  const rowDone = rowIsDone(session, row);
  const empty = session.emptyStitches?.[row];
  const edits = session.stitchEdits?.[row];
  const preview = pending?.row === row ? pending : null;
  if (!empty && !edits && !preview) {
    if (rowDone) visit(0, session.cols);
    return;
  }
  const excluded = new Set(empty);
  const left = preview ? Math.min(preview.start, preview.end) : -1;
  const right = preview ? Math.max(preview.start, preview.end) : -1;
  let start = 0;
  for (let col = 0; col < session.cols; col++) {
    const mark = col >= left && col <= right ? preview.mark : edits?.[col] ?? rowDone;
    if (mark && !excluded.has(col)) continue;
    if (col > start) visit(start, col - start);
    start = col + 1;
  }
  if (session.cols > start) visit(start, session.cols - start);
}

export function stitchStats(session) {
  let total = session.rows * session.cols;
  let worked = 0;
  for (let row = 0; row < session.rows; row++) {
    total -= session.emptyStitches?.[row]?.length ?? 0;
    forEachMarkedRun(session, row, (_col, length) => { worked += length; });
  }
  return { total, worked };
}

export function paintStitchRow(ctx, session, row, pending) {
  ctx.clearRect(0, row, session.cols, 1);
  forEachMarkedRun(session, row, (col, length) => ctx.fillRect(col, row, length, 1), pending);
}
