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

export function rowAtPosition(session, position) {
  return session.direction === "down" ? position : session.rows - 1 - position;
}

export function rowIsDone(session, row) {
  return session.completedRows ? Boolean(session.completedRows[row]) : rowAtPosition(session, row) < session.done;
}

export function stitchIsDone(session, row, col) {
  return !session.emptyStitches?.[row]?.includes(col)
    && (session.stitchEdits?.[row]?.[col] ?? rowIsDone(session, row));
}

export function editStitchRange(session, { row, start, end, mark }) {
  const defaultMark = rowIsDone(session, row);
  const empty = new Set(session.emptyStitches?.[row]);
  const current = session.stitchEdits?.[row] ?? {};
  const edits = { ...current };
  const cells = [];
  for (let col = Math.min(start, end); col <= Math.max(start, end); col++) {
    if (empty.has(col) || (current[col] ?? defaultMark) === mark) continue;
    const after = mark === defaultMark ? null : mark;
    if (after === null) delete edits[col];
    else edits[col] = after;
    cells.push({ col, before: current[col] ?? null, after });
  }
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

export function knittingPosition(session) {
  return session.position ?? session.done;
}

export function moveKnittingRow(session, delta) {
  const current = knittingPosition(session);
  const position = Math.max(0, Math.min(session.rows, current + delta));
  if (position === current) return null;
  const row = rowAtPosition(session, Math.min(position, current));
  const completedRows = session.completedRows ? { ...session.completedRows } : {};
  if (!session.completedRows) {
    for (let i = 0; i < session.done; i++) completedRows[rowAtPosition(session, i)] = true;
  }
  if (delta < 0) {
    delete completedRows[row];
    return { position, completedRows, done: Object.keys(completedRows).length };
  }
  completedRows[row] = true;
  const marked = Object.entries(session.stitchEdits?.[row] ?? {}).filter(([, mark]) => mark);
  return {
    position, completedRows, done: Object.keys(completedRows).length,
    stitchEdits: replaceRowEdits(session.stitchEdits, row, Object.fromEntries(marked)),
  };
}

export function jumpToKnittingRow(session, position, keepProgress) {
  if (keepProgress) return { position };
  const completedRows = {};
  for (let row = rowAtPosition(session, position) + 1; row < session.rows; row++) completedRows[row] = true;
  return { position, completedRows, done: Object.keys(completedRows).length, stitchEdits: {}, stitchHistory: null };
}

export function resizeCompletedRows(completedRows, rows) {
  if (completedRows) return Object.fromEntries(Object.entries(completedRows).filter(([row]) => Number(row) < rows));
}

export function resizeStitchEdits(stitchEdits, rows, cols) {
  const resized = {};
  for (const [row, edits] of Object.entries(stitchEdits ?? {})) {
    if (Number(row) >= rows) continue;
    const visible = Object.entries(edits).filter(([col]) => Number(col) < cols);
    if (visible.length) resized[row] = Object.fromEntries(visible);
  }
  return resized;
}

export function resizeStitchHistory(history, rows, cols) {
  if (!history) return;
  const entries = [];
  let applied = 0;
  for (const [index, { row, cells }] of history.entries.entries()) {
    if (row >= rows) continue;
    const visible = cells.filter(({ col }) => col < cols);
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
