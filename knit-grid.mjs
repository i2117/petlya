import { drawOrientedImage, orientedImageSize } from "./knit-image.mjs?v=1";

const sampleSide = 1600;
const boundedSampleSide = 4096;
const boundedSampleArea = 4_000_000;
const minLineContrast = 10;
const minCell = 3;
const maxRows = 1000;

function luminance({ data, width, height }) {
  const pixels = new Uint8Array(width * height);
  for (let i = 0, channel = 0; i < pixels.length; i++, channel += 4) {
    const light = (54 * data[channel] + 183 * data[channel + 1] + 19 * data[channel + 2]) / 256;
    pixels[i] = 255 - (255 - light) * data[channel + 3] / 255;
  }
  return pixels;
}

function lineAt(pixels, offset, along, across, pos, limit, length) {
  const gap = Math.max(2, Math.min(36, Math.round(length / 23)));
  const minLength = Math.max(11, length * .045);
  const before = Math.min(pos, 4) * across;
  const after = Math.min(limit - pos - 1, 4) * across;
  let best = null;
  let first = 0;
  let last = -Infinity;
  let hits = 0;

  function finish() {
    const span = last - first + 1;
    if (span >= minLength && hits >= span * .60 && hits > (best?.strength ?? 0)) {
      best = { pos: pos + .5, from: first, to: last + 1, strength: hits };
    }
  }

  for (let i = 0, pixel = offset; i < length; i++, pixel += along) {
    const center = pixels[pixel];
    let highBefore = center;
    let highAfter = center;
    for (let d = across; d <= before; d += across) {
      const value = pixels[pixel - d];
      if (value > highBefore) highBefore = value;
    }
    for (let d = across; d <= after; d += across) {
      const value = pixels[pixel + d];
      if (value > highAfter) highAfter = value;
    }
    const high = Math.max(highBefore, highAfter) - center;
    const low = Math.min(highBefore, highAfter) - center;
    const ridge = before && after
      ? low >= minLineContrast || (low > 0 && high >= minLineContrast * 1.4)
      : high >= minLineContrast;
    if (!ridge) continue;
    if (i - last > gap + 1) {
      finish();
      first = i;
      hits = 0;
    }
    last = i;
    hits++;
  }
  finish();
  return best;
}

function sameSpan(a, b) {
  const overlap = Math.min(a.to, b.to) - Math.max(a.from, b.from);
  return overlap >= .6 * Math.max(a.to - a.from, b.to - b.from);
}

function linePeaks(pixels, width, height, vertical) {
  const count = vertical ? width : height;
  const length = vertical ? height : width;
  const along = vertical ? width : 1;
  const across = vertical ? 1 : width;
  const profile = Array.from({ length: count }, (_, pos) =>
    lineAt(pixels, pos * across, along, across, pos, count, length));
  const strongest = Math.max(...profile.map((line) => line?.strength ?? 0));
  const peaks = [];
  let group = [];

  function finish() {
    if (!group.length) return;
    const best = group.reduce((a, b) => a.strength >= b.strength ? a : b);
    const core = group.filter(({ strength }) => strength >= best.strength * .85);
    const weight = core.reduce((sum, line) => sum + line.strength, 0);
    const pos = core.reduce((sum, line) => sum + line.pos * line.strength, 0) / weight;
    peaks.push({ ...best, pos });
    group = [];
  }

  for (const line of profile) {
    if (!line || line.strength < strongest * .18) {
      finish();
      continue;
    }
    if (group.length && !sameSpan(group[0], line)) finish();
    group.push(line);
  }
  finish();
  return peaks;
}

function median(values) {
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return (values[Math.floor((values.length - 1) / 2)] + values[middle]) / 2;
}

function fitSequence(peaks, start, neighbor) {
  const first = peaks[start];
  const second = peaks[neighbor];
  let step = second.pos - first.pos;
  if (step < minCell || !sameSpan(first, second)) return null;

  const lines = [first, second];
  let end = 1;
  let cursor = neighbor + 1;
  let phase = first.pos;
  let sumIndex = 1;
  let sumIndexSquared = 1;
  let sumPosition = first.pos + second.pos;
  let sumProduct = second.pos;
  for (let index = 2; cursor < peaks.length && index <= maxRows; index++) {
    const target = phase + step * index;
    const tolerance = Math.max(1.25, step * .15);
    while (cursor < peaks.length && peaks[cursor].pos < target - tolerance) cursor++;
    let match = -1;
    let error = Infinity;
    for (let i = cursor; i < peaks.length && peaks[i].pos <= target + tolerance; i++) {
      const distance = Math.abs(peaks[i].pos - target);
      if (distance < error && sameSpan(first, peaks[i]) && sameSpan(lines.at(-1), peaks[i])) {
        error = distance;
        match = i;
      }
    }
    if (match === -1) {
      if (index - end >= 2) break;
      continue;
    }
    const line = peaks[match];
    lines.push(line);
    cursor = match + 1;
    end = index;
    sumIndex += index;
    sumIndexSquared += index * index;
    sumPosition += line.pos;
    sumProduct += index * line.pos;
    // Refit the spacing as more lines arrive, so fractional pixel steps do not drift.
    const n = lines.length;
    step = (n * sumProduct - sumIndex * sumPosition) / (n * sumIndexSquared - sumIndex * sumIndex);
    phase = (sumPosition - step * sumIndex) / n;
  }

  const density = lines.length / (end + 1);
  if (lines.length < 3 || density < .84 || step < minCell) return null;
  const from = median(lines.map((line) => line.from));
  const to = median(lines.map((line) => line.to));
  const last = lines.at(-1).pos;
  return {
    start: first.pos, end: last, from, to, step, intervals: end,
    score: (last - first.pos) * median(lines.map((line) => line.strength)) * density * Math.min(1, lines.length / 6),
  };
}

function axisGrids(peaks) {
  const found = [];
  for (let i = 0; i < peaks.length - 2; i++) {
    for (let j = i + 1; j < Math.min(i + 5, peaks.length - 1); j++) {
      const candidate = fitSequence(peaks, i, j);
      if (candidate) found.push(candidate);
    }
  }

  const distinct = [];
  for (const candidate of found.sort((a, b) => b.score - a.score)) {
    const nested = distinct.some((other) => {
      const overlap = Math.min(candidate.end, other.end) - Math.max(candidate.start, other.start);
      return Math.abs(candidate.step - other.step) < Math.max(.45, other.step * .06)
        && overlap > (candidate.end - candidate.start) * .9 && sameSpan(candidate, other);
    });
    if (!nested) distinct.push(candidate);
    if (distinct.length === 40) break;
  }
  return distinct;
}

function align(candidate, other, limit) {
  const tolerance = Math.max(3, candidate.step * .42);
  let { start, end, intervals } = candidate;
  // A grid cropped to the edge of the image may lack its outermost stroke.
  if (Math.abs(start - other.from) > tolerance) {
    if (other.from > 2 || Math.abs(start - candidate.step) > tolerance) return null;
    start = 0;
    intervals++;
  }
  if (Math.abs(end - other.to) > tolerance) {
    if (other.to < limit - 2 || Math.abs(end + candidate.step - limit) > tolerance) return null;
    end = limit;
    intervals++;
  }
  if (intervals > maxRows) return null;
  return { start, end, intervals };
}

function overlapArea(a, b) {
  const width = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const height = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return width * height;
}

function matchGrid(rowPeaks, columnPeaks, width, height) {
  const rows = axisGrids(rowPeaks);
  const columns = axisGrids(columnPeaks);
  const matches = [];
  for (const row of rows) {
    for (const col of columns) {
      const y = align(row, col, height);
      const x = align(col, row, width);
      if (!x || !y) continue;
      const grid = { rows: y.intervals, cols: x.intervals, top: y.start, bottom: y.end, left: x.start, right: x.end };
      matches.push({ grid, score: Math.sqrt(row.score * col.score) });
    }
  }
  matches.sort((a, b) => b.score - a.score);
  const best = matches[0];
  if (!best) return null;
  const { grid } = best;
  const area = overlapArea(grid, grid);
  const ambiguous = matches.slice(1).some((match) => match.score >= best.score * .8
    && overlapArea(match.grid, grid) < area * .5);
  return { grid: ambiguous ? null : grid };
}

function candidateFrames(rowPeaks, columnPeaks) {
  function strongest(peaks) {
    return peaks.slice().sort((a, b) => b.strength - a.strength).slice(0, 12);
  }
  const rows = strongest(rowPeaks).sort((a, b) => a.pos - b.pos);
  const columns = strongest(columnPeaks).sort((a, b) => a.pos - b.pos);
  const frames = [];
  for (const top of rows) {
    for (const bottom of rows) {
      const height = bottom.pos - top.pos;
      if (height < 24 || !sameSpan(top, bottom)) continue;
      const leftEdge = (top.from + bottom.from) / 2;
      const rightEdge = (top.to + bottom.to) / 2;
      const xTolerance = Math.max(3, (rightEdge - leftEdge) * .06);
      const yTolerance = Math.max(3, height * .05);
      const sides = columns.filter((line) => Math.abs(line.from - top.pos) <= yTolerance
        && Math.abs(line.to - bottom.pos) <= yTolerance);
      for (const left of sides) {
        if (Math.abs(left.pos - leftEdge) > xTolerance) continue;
        for (const right of sides) {
          if (right.pos - left.pos < 24 || Math.abs(right.pos - rightEdge) > xTolerance) continue;
          const score = Math.min(left.strength, right.strength) * Math.min(top.strength, bottom.strength);
          frames.push({ left: left.pos, right: right.pos, top: top.pos, bottom: bottom.pos, score });
        }
      }
    }
  }
  return frames.sort((a, b) => b.score - a.score).slice(0, 5);
}

function countInsideFrame(pixels, width, height, frame, vertical, minCells = 4) {
  const [start, end, limit, from, to, along, across] = vertical
    ? [frame.left, frame.right, width, frame.top, frame.bottom, width, 1]
    : [frame.top, frame.bottom, height, frame.left, frame.right, 1, width];
  const first = Math.max(2, Math.floor(start));
  const last = Math.min(limit - 2, Math.ceil(end));
  const length = to - from;
  const scores = new Float32Array(limit);
  for (let pos = first; pos < last; pos++) {
    let count = 0;
    for (let i = Math.ceil(from) + 2; i < Math.floor(to) - 2; i++) {
      const point = pos * across + i * along;
      const a = pixels[point - 2 * across];
      const b = pixels[point];
      const c = pixels[point + 2 * across];
      if (Math.max(a, b, c) - Math.min(a, b, c) >= minLineContrast) count++;
    }
    scores[pos] = count / length;
  }

  const span = end - start;
  let best = null;
  for (let cells = minCells; cells <= Math.min(maxRows, span / 7); cells++) {
    const spacing = span / cells;
    const edge = cells >= 12 ? Math.floor(cells * .2) : 0;
    let hits = 0;
    let innerHits = 0;
    let evidence = 0;
    for (let i = 1; i < cells; i++) {
      const position = start + i * spacing - .5;
      const middle = Math.round(position);
      const line = Math.max(scores[middle - 1], scores[middle], scores[middle + 1]);
      const nearby = (scores[Math.round(position - spacing / 3)] + scores[Math.round(position + spacing / 3)]) / 2;
      if (line < .32 || line - nearby < .12) continue;
      hits++;
      if (i > edge && i < cells - edge) innerHits++;
      evidence += line - nearby;
    }
    const regular = hits >= (cells - 1) * .85;
    // Scalloped edges can leave too little of the outer grid lines to detect.
    const shaped = edge && hits >= (cells - 1) * .68 && innerHits >= (cells - 1 - 2 * edge) * .88;
    if ((regular || shaped) && evidence > (best?.evidence ?? 0)) best = { cells, evidence };
  }
  return best?.cells;
}

function analyzeGrid(pixels, width, height) {
  const rowPeaks = linePeaks(pixels, width, height, false);
  const columnPeaks = linePeaks(pixels, width, height, true);
  const regular = matchGrid(rowPeaks, columnPeaks, width, height);
  if (regular) return regular;
  // Contrast can reverse across colored cells. A visible outer frame lets both kinds
  // of contrast contribute to the periodic pattern inside it.
  for (const { score, ...frame } of candidateFrames(rowPeaks, columnPeaks)) {
    const rows = countInsideFrame(pixels, width, height, frame, false);
    const cols = countInsideFrame(pixels, width, height, frame, true);
    if (rows && cols) return { grid: { ...frame, rows, cols } };
  }
  return null;
}

export function findGrid(imageData) {
  const { width, height } = imageData;
  if (width < 18 || height < 18) return null;
  const pixels = luminance(imageData);
  let result = analyzeGrid(pixels, width, height);
  if (!result) {
    for (let i = 0; i < pixels.length; i++) pixels[i] = 255 - pixels[i];
    result = analyzeGrid(pixels, width, height);
  }
  if (!result?.grid) return null;
  const { rows, cols, top, bottom, left, right } = result.grid;
  return { rows, cols, top: top / height, bottom: bottom / height, left: left / width, right: right / width };
}

function hasSeparatedGrids(pixels, width, height, vertical) {
  const length = vertical ? width : height;
  const depth = vertical ? height : width;
  const along = vertical ? 1 : width;
  const across = vertical ? width : 1;
  const minGap = Math.max(5, length * .005);
  const minSection = Math.max(24, length * .08);
  let start = 0;
  let lastInk = -1;
  let lines = 0;
  let previousLine = false;
  let sections = 0;

  for (let pos = 0; pos < length; pos++) {
    let dark = 0;
    for (let i = 0; i < depth; i++) {
      if (pixels[pos * along + i * across] < 215) dark++;
    }
    const coverage = dark / depth;
    if (coverage < .008) continue;
    if (pos - lastInk - 1 >= minGap) {
      if (lines >= 4 && lastInk - start + 1 >= minSection) sections++;
      if (sections === 2) return true;
      start = pos;
      lines = 0;
      previousLine = false;
    }
    const line = coverage >= .35;
    if (line && (!previousLine || pos > lastInk + 1)) lines++;
    previousLine = line;
    lastInk = pos;
  }
  return sections > 0 && lines >= 4 && lastInk - start + 1 >= minSection;
}

export function findGridSize(imageData) {
  const { width, height } = imageData;
  const pixels = luminance(imageData);
  if (hasSeparatedGrids(pixels, width, height, true) || hasSeparatedGrids(pixels, width, height, false)) {
    return { separated: true };
  }
  const grid = findGrid(imageData);
  const frame = { left: 0, right: width, top: 0, bottom: height };

  function count(vertical) {
    const [start, end, cells] = vertical
      ? [grid?.left, grid?.right, grid?.cols]
      : [grid?.top, grid?.bottom, grid?.rows];
    if (cells) {
      const tolerance = (end - start) / cells * .4;
      if (start <= tolerance && 1 - end <= tolerance) return cells;
    }
    return countInsideFrame(pixels, width, height, frame, vertical, 2);
  }

  return { rows: count(false), cols: count(true) };
}

export async function recognizeGrid(image, frame, turns = 0) {
  const { left = 0, right = 1, top = 0, bottom = 1 } = frame ?? {};
  const size = orientedImageSize(image, turns);
  const x = left * size.width;
  const y = top * size.height;
  const width = (right - left) * size.width;
  const height = (bottom - top) * size.height;
  const scale = frame
    ? Math.min(1, boundedSampleSide / Math.max(width, height), Math.sqrt(boundedSampleArea / (width * height)))
    : Math.min(1, sampleSide / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  drawOrientedImage(ctx, image, turns, { x, y, width, height });
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let worker;
  try {
    worker = new Worker(import.meta.url, { type: "module" });
    return await new Promise((resolve, reject) => {
      worker.onmessage = (event) => resolve(event.data);
      worker.onerror = worker.onmessageerror = reject;
      worker.postMessage({ data, bounded: Boolean(frame) });
    });
  } catch {
    return frame ? findGridSize(data) : findGrid(data);
  } finally {
    worker?.terminate();
  }
}

if (typeof WorkerGlobalScope !== "undefined" && globalThis instanceof WorkerGlobalScope) {
  globalThis.onmessage = ({ data: { data, bounded } }) =>
    globalThis.postMessage(bounded ? findGridSize(data) : findGrid(data));
}
