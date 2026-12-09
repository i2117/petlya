const digitWidth = 12;
const digitHeight = 18;
let templates;

function lightness(data, index) {
  const light = (data[index] + 2 * data[index + 1] + data[index + 2]) / 4;
  return 255 - (255 - light) * data[index + 3] / 255;
}

function runs(start, end, hasInk, gap = 0) {
  const ranges = [];
  for (let i = start; i < end; i++) {
    if (!hasInk(i)) continue;
    const last = ranges.at(-1);
    if (last && i - last[1] <= gap) last[1] = i + 1;
    else ranges.push([i, i + 1]);
  }
  return ranges;
}

function glyph(ink, left, top, right, bottom) {
  const width = right - left;
  const height = bottom - top;
  const mask = new Uint8Array(digitWidth * digitHeight);
  for (let y = 0; y < digitHeight; y++) {
    for (let x = 0; x < digitWidth; x++) {
      mask[y * digitWidth + x] = ink(left + Math.floor((x + .5) * width / digitWidth),
        top + Math.floor((y + .5) * height / digitHeight));
    }
  }
  return { mask, aspect: width / height };
}

function digitTemplates() {
  if (templates) return templates;
  const canvas = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(48, 48) : document.createElement("canvas");
  canvas.width = canvas.height = 48;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  templates = [];
  for (const font of ["Arial", "Verdana", "Times New Roman"]) {
    for (const weight of ["normal", "bold"]) {
      for (const size of [12, 24, 36]) {
        ctx.font = `${weight} ${size}px ${font}`;
        for (let digit = 0; digit <= 9; digit++) {
          ctx.clearRect(0, 0, 48, 48);
          ctx.fillText(String(digit), 4, 40);
          const { data } = ctx.getImageData(0, 0, 48, 48);
          const ink = (x, y) => data[(y * 48 + x) * 4 + 3] >= 104;
          const columns = runs(0, 48, (x) => any(0, 48, (y) => ink(x, y)), 48);
          const rows = runs(0, 48, (y) => any(0, 48, (x) => ink(x, y)), 48);
          if (rows.length && columns.length) {
            templates.push({ digit, ...glyph(ink, columns[0][0], rows[0][0], columns[0][1], rows[0][1]) });
          }
        }
      }
    }
  }
  return templates;
}

function any(start, end, predicate) {
  for (let i = start; i < end; i++) if (predicate(i)) return true;
  return false;
}

function readDigit(ink, left, top, right, bottom) {
  const rows = runs(top, bottom, (y) => any(left, right, (x) => ink(x, y)), bottom - top);
  if (!rows.length || rows[0][1] - rows[0][0] < 6) return null;
  const { mask, aspect } = glyph(ink, left, rows[0][0], right, rows[0][1]);
  const errors = Array(10).fill(Infinity);
  for (const template of digitTemplates()) {
    let different = 0;
    for (let i = 0; i < mask.length; i++) different += mask[i] ^ template.mask[i];
    const error = different / mask.length + .20 * Math.abs(aspect - template.aspect);
    errors[template.digit] = Math.min(errors[template.digit], error);
  }
  const [best, second] = errors.map((error, digit) => ({ error, digit })).sort((a, b) => a.error - b.error);
  return best.error <= .24 && second.error - best.error >= .018 ? best.digit : null;
}

function railInk({ data, width }, left, top, right, bottom) {
  const light = (x, y) => lightness(data, (y * width + x) * 4);
  const histogram = new Uint32Array(256);
  let samples = 0;
  for (let y = top; y < bottom; y += 2) {
    for (let x = left; x < right; x += 2) {
      histogram[Math.round(light(x, y))]++;
      samples++;
    }
  }
  let median = 0;
  let seen = histogram[0];
  while (seen < samples / 2 && median < 255) seen += histogram[++median];
  return median >= 140 ? (x, y) => light(x, y) <= median - 55 : (x, y) => light(x, y) >= median + 55;
}

function readLabel(ink, digits, top, bottom) {
  if (!digits.length || digits.length > 4) return null;
  let value = 0;
  for (const [left, right] of digits) {
    const digit = readDigit(ink, left, top, right, bottom);
    if (digit == null) return null;
    value = value * 10 + digit;
  }
  return value || null;
}

function rowLabels(image, left, top, right, bottom, nearestRight, maxHeight) {
  const ink = railInk(image, left, top, right, bottom);
  const labels = [];
  for (const [y1, y2] of runs(top, bottom, (y) => any(left, right, (x) => ink(x, y)), 1)) {
    const height = y2 - y1;
    if (height < 6 || height > maxHeight) continue;
    const digits = runs(left, right, (x) => any(y1, y2, (y) => ink(x, y)));
    if (!digits.length) continue;
    const group = nearestRight ? digits.slice().reverse() : digits;
    const number = group.slice(0, 1);
    for (const digit of group.slice(1)) {
      const last = number.at(-1);
      const gap = nearestRight ? last[0] - digit[1] : digit[0] - last[1];
      if (gap > Math.max(2, height * .48)) break;
      number.push(digit);
    }
    const value = readLabel(ink, nearestRight ? number.reverse() : number, y1, y2);
    if (value) labels.push({ at: (y1 + y2) / 2, value });
  }
  return labels;
}

function columnLabels(image, left, top, right, bottom, nearBottom, cells) {
  const ink = railInk(image, left, top, right, bottom);
  const bands = runs(top, bottom, (y) => any(left, right, (x) => ink(x, y)), 1);
  const band = (nearBottom ? bands.reverse() : bands).find(([a, b]) => b - a >= 6 && b - a <= 44);
  if (!band) return [];
  const [y1, y2] = band;
  const digits = runs(left, right, (x) => any(y1, y2, (y) => ink(x, y)));
  const groups = new Map();
  let end = -Infinity;
  let label = -1;
  for (const digit of digits) {
    const middle = (digit[0] + digit[1]) / 2;
    if (digit[0] - end > Math.max(2, (y2 - y1) * .48)) label++;
    const key = cells ? Math.floor((middle - left) / (right - left) * cells)
      : label;
    end = digit[1];
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(digit);
  }
  return [...groups.values()].flatMap((number) => {
    const value = readLabel(ink, number, y1, y2);
    return value ? [{ at: (number[0][0] + number.at(-1)[1]) / 2, value }] : [];
  });
}

export function inferNumbering(labels, start, end, gridCount, steps) {
  const span = end - start;
  const ordered = labels.slice().sort((a, b) => a.at - b.at);
  const candidates = new Map();
  for (const [i, a] of ordered.entries()) {
    for (const b of ordered.slice(i + 1, i + 5)) {
      if (b.at - a.at < 5 || b.value === a.value) continue;
      for (const size of steps) {
        const step = Math.sign(b.value - a.value) * size;
        // Compare the implied spacing of the cells with their positions across the whole frame.
        const intervals = (b.value - a.value) / step;
        if (!Number.isInteger(intervals)) continue;
        const count = Math.round(span * intervals / (b.at - a.at));
        for (const n of [count, gridCount]) {
          if (n >= 2 && n <= 1000 && span / n >= 5) candidates.set(`${n}:${step}`, { count: n, step });
        }
      }
    }
  }
  let best;
  for (const { count, step } of candidates.values()) {
    const origins = new Map();
    const occupied = new Set();
    for (const { at, value } of ordered) {
      const index = (at - start) / span * count - .5;
      const cell = Math.round(index);
      const error = Math.abs(index - cell);
      const first = value - cell * step;
      if (error > .38 || cell < 0 || cell >= count) continue;
      occupied.add(cell);
      if (Math.min(first, first + (count - 1) * step) < 1) continue;
      if (!origins.has(first)) origins.set(first, new Map());
      const matches = origins.get(first);
      matches.set(cell, Math.min(error, matches.get(cell) ?? 1));
    }
    for (const [first, matches] of origins) {
      if (matches.size < (count === gridCount ? 2 : 3) || matches.size < occupied.size * .65) continue;
      const cells = [...matches.keys()];
      const coverage = (Math.max(...cells) - Math.min(...cells)) / (count - 1);
      if (coverage < .22) continue;
      const error = [...matches.values()].reduce((sum, value) => sum + value, 0) / matches.size;
      const score = matches.size + coverage - error + (count === gridCount ? 1.5 : 0) + matches.size / count * .4;
      if (score > (best?.score ?? 0)) best = { score, count, first, last: first + (count - 1) * step, step };
    }
  }
  if (best) return { count: best.count, first: best.first, last: best.last, step: best.step };
}

export function readGridNumbering(image, frame, sizes) {
  const { width, height } = image;
  const left = Math.round(frame.left * width);
  const right = Math.round(frame.right * width);
  const top = Math.round(frame.top * height);
  const bottom = Math.round(frame.bottom * height);
  const rowPitch = (bottom - top) / (sizes.rows || 18);
  const colPitch = (right - left) / (sizes.cols || 18);
  const rowDepth = Math.min(110, Math.max(24, rowPitch * 2.5));
  const colDepth = Math.min(70, Math.max(18, colPitch * 1.5));
  const rowMaxHeight = Math.min(48, Math.max(13, sizes.rows ? rowPitch * 1.3 : 38));
  const rowNumbers = inferNumbering([
    ...rowLabels(image, Math.max(0, Math.floor(left - rowDepth)), top, left - 2, bottom, true, rowMaxHeight),
    ...rowLabels(image, right + 2, top, Math.min(width, Math.ceil(right + rowDepth)), bottom, false, rowMaxHeight),
  ], frame.top * height, frame.bottom * height, sizes.rows, [1, 2]);
  const colNumbers = inferNumbering([
    ...columnLabels(image, left, Math.max(0, Math.floor(top - colDepth)), right, top - 2, true, sizes.cols),
    ...columnLabels(image, left, bottom + 2, right, Math.min(height, Math.ceil(bottom + colDepth)), false, sizes.cols),
  ], frame.left * width, frame.right * width, sizes.cols, [1]);
  return { rows: rowNumbers?.count ?? sizes.rows, cols: colNumbers?.count ?? sizes.cols, rowNumbers };
}
