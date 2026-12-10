import { drawOrientedImage, orientedImageSize } from "./knit-image.mjs?v=1";

// Read digits in the four margins. The geometry of a number sequence
// matters more than any individual glyph, so incidental text is ignored.
const sampleWidth = 8;
const sampleHeight = 12;
let templates;

function foreground({ data, width, height }) {
  const pixels = new Uint8Array(width * height);
  const histogram = new Uint32Array(256);
  for (let i = 0; i < pixels.length; i++) {
    const gray = Math.round(.299 * data[4 * i] + .587 * data[4 * i + 1] + .114 * data[4 * i + 2]);
    pixels[i] = gray;
    histogram[gray]++;
  }
  let background = 0;
  let sum = histogram[0];
  while (sum < pixels.length / 2) sum += histogram[++background];
  for (let i = 0; i < pixels.length; i++) {
    pixels[i] = Number(background >= 128 ? pixels[i] < background - 48 : pixels[i] > background + 48);
  }
  return pixels;
}

function sampleGlyph(pixels, pitch, { left, top, width, height }) {
  const shape = new Float32Array(sampleWidth * sampleHeight);
  for (let y = 0; y < sampleHeight; y++) {
    for (let x = 0; x < sampleWidth; x++) {
      const a = left + Math.floor((x + .25) * width / sampleWidth);
      const b = left + Math.floor((x + .75) * width / sampleWidth);
      const c = pitch * (top + Math.floor((y + .25) * height / sampleHeight));
      const d = pitch * (top + Math.floor((y + .75) * height / sampleHeight));
      shape[y * sampleWidth + x] = (pixels[c + a] + pixels[c + b] + pixels[d + a] + pixels[d + b]) / 4;
    }
  }
  return shape;
}

function components(pixels, width, height) {
  const seen = new Uint8Array(pixels.length);
  const queue = new Int32Array(pixels.length);
  const boxes = [];
  for (let start = 0; start < pixels.length; start++) {
    if (!pixels[start] || seen[start]) continue;
    let end = 1;
    queue[0] = start;
    seen[start] = 1;
    let left = width, right = 0, top = height, bottom = 0;
    for (let head = 0; head < end; head++) {
      const point = queue[head];
      const x = point % width;
      const y = Math.floor(point / width);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      for (let row = Math.max(0, y - 1); row <= Math.min(height - 1, y + 1); row++) {
        for (let col = Math.max(0, x - 1); col <= Math.min(width - 1, x + 1); col++) {
          const neighbor = row * width + col;
          if (!pixels[neighbor] || seen[neighbor]) continue;
          seen[neighbor] = 1;
          queue[end++] = neighbor;
        }
      }
    }
    boxes.push({ left, right, top, bottom, width: right - left + 1, height: bottom - top + 1 });
  }
  return boxes;
}

function digitTemplates() {
  if (templates) return templates;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 42;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  templates = Array.from({ length: 10 }, () => []);
  for (const family of ["Arial", "Tahoma", "Times New Roman", "Verdana", "Courier New"]) {
    for (const weight of [400, 700]) {
      for (const size of [13, 20, 32]) {
        ctx.font = `${weight} ${size}px "${family}"`;
        for (let digit = 0; digit < 10; digit++) {
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, 42, 42);
          ctx.fillStyle = "#000";
          ctx.fillText(String(digit), 4, 35);
          const pixels = foreground(ctx.getImageData(0, 0, 42, 42));
          const box = components(pixels, 42, 42).sort((a, b) => b.height - a.height)[0];
          if (box) templates[digit].push({ shape: sampleGlyph(pixels, 42, box), ratio: box.width / box.height });
        }
      }
    }
  }
  return templates;
}

function readDigit(box, pixels, pitch, glyphs) {
  const shape = sampleGlyph(pixels, pitch, box);
  const ratio = box.width / box.height;
  let digit, best = Infinity, second = Infinity;
  for (const [value, samples] of glyphs.entries()) {
    let distance = Infinity;
    for (const sample of samples) {
      let difference = 0;
      for (let i = 0; i < shape.length; i++) difference += Math.abs(shape[i] - sample.shape[i]);
      const score = difference / shape.length + .16 * Math.abs(Math.log(ratio / sample.ratio));
      distance = Math.min(distance, score);
    }
    if (distance < best) {
      second = best;
      best = distance;
      digit = value;
    } else second = Math.min(second, distance);
  }
  return best <= .27 && (best < .11 || second - best >= .018) ? digit : undefined;
}

function readLabels(imageData, rowLabels) {
  const { width, height } = imageData;
  const pixels = foreground(imageData);
  const boxes = components(pixels, width, height).filter((box) => box.height >= 6
    && box.height <= 100 && box.width >= 1 && box.width <= box.height * 1.1);
  if (!boxes.length || boxes.length > 4000) return [];
  const glyphs = digitTemplates();
  const groups = [];
  for (const box of boxes.sort((a, b) => a.left - b.left)) {
    const group = groups.find(({ last }) => {
      const gap = box.left - last.right - 1;
      const height = Math.max(box.height, last.height);
      return gap >= 0 && gap <= Math.max(2, height * .27)
        && Math.abs(box.bottom - last.bottom) <= height * .25
        && Math.min(box.height, last.height) >= height * .65;
    });
    const digit = readDigit(box, pixels, width, glyphs);
    if (group) {
      group.last = box;
      group.digits.push(digit);
    } else groups.push({ first: box, last: box, digits: [digit] });
  }
  return groups.flatMap(({ first, last, digits }) => {
    if (digits.length > 4 || digits.some((digit) => digit === undefined)) return [];
    const value = Number(digits.join(""));
    if (value < 1 || value > 2000) return [];
    const center = rowLabels ? (first.top + last.bottom + 1) / 2 : (first.left + last.right + 1) / 2;
    return [{ value, position: center / (rowLabels ? height : width) }];
  });
}

export function countNumberedCells(labels, strides, gridCount) {
  if (labels.length < 3) return;
  labels = labels.slice().sort((a, b) => a.position - b.position);
  const spacing = Math.max(1, Math.floor(labels.length / 20));
  const anchors = labels.filter((_, i) => i % spacing === 0 || i === labels.length - 1);
  const tried = new Set();
  let best;
  for (const [i, first] of anchors.entries()) {
    for (const last of anchors.slice(i + 1)) {
      const distance = last.position - first.position;
      const difference = last.value - first.value;
      if (distance < .28 || !difference) continue;
      for (const stride of strides) {
        if (difference % stride) continue;
        const step = Math.sign(difference) * stride;
        // The endpoints span abs(last - first) / stride + 1 cells. Project
        // their spacing to the whole frame, including any unlabelled edges.
        const cellsBetween = Math.abs(difference) / stride;
        const guess = Math.round(cellsBetween / distance);
        for (const count of [guess - 1, guess, guess + 1]) {
          if (count < 3 || count > 1000) continue;
          const base = first.value - step * Math.floor(first.position * count);
          const key = `${count}/${step}/${base}`;
          if (tried.has(key)) continue;
          tried.add(key);
          const matches = new Map();
          for (const { value, position } of labels) {
            const index = (value - base) / step;
            const error = Math.abs(position * count - index - .5);
            if (Number.isInteger(index) && index >= 0 && index < count && error <= .38
              && error < (matches.get(index) ?? Infinity)) matches.set(index, error);
          }
          if (matches.size < 3) continue;
          const firstIndex = Math.min(...matches.keys());
          const lastIndex = Math.max(...matches.keys());
          const coverage = (lastIndex - firstIndex) / count;
          if (coverage < .28) continue;
          const averageError = [...matches.values()].reduce((sum, error) => sum + error, 0) / matches.size;
          const score = matches.size + coverage - averageError + (count === gridCount ? .25 : 0);
          if (!best || score > best.score) best = { score, count };
        }
      }
    }
  }
  return best?.count;
}

export function recognizeGridNumbers(image, frame, grid, turns = 0) {
  const { width, height } = orientedImageSize(image, turns);
  const left = frame.left * width;
  const right = frame.right * width;
  const top = frame.top * height;
  const bottom = frame.bottom * height;
  const gridWidth = right - left;
  const gridHeight = bottom - top;
  const scale = Math.min(1, 2800 / Math.max(gridWidth, gridHeight));
  const cellWidth = grid.cols ? gridWidth / grid.cols : 0;
  const cellHeight = grid.rows ? gridHeight / grid.rows : 0;
  const depth = Math.min(240 / scale, Math.max(64 / scale, Math.max(cellWidth, cellHeight) * 4));
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  function read(x, y, w, h, rowLabels, turn = 0) {
    if (Math.min(w, h) * scale < 6) return [];
    const drawWidth = Math.round(w * scale);
    const drawHeight = Math.round(h * scale);
    canvas.width = turn ? drawHeight : drawWidth;
    canvas.height = turn ? drawWidth : drawHeight;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (turn) {
      ctx.translate(turn > 0 ? drawHeight : 0, turn < 0 ? drawWidth : 0);
      ctx.rotate(turn * Math.PI / 2);
    }
    drawOrientedImage(ctx, image, turns, { x, y, width: w, height: h }, drawWidth, drawHeight);
    const labels = readLabels(ctx.getImageData(0, 0, canvas.width, canvas.height), rowLabels || Boolean(turn));
    if (turn < 0) for (const label of labels) label.position = 1 - label.position;
    return labels;
  }

  const x = Math.max(0, left - depth);
  const y = Math.max(0, top - depth);
  const rows = [...read(x, top, left - x, gridHeight, true),
    ...read(right, top, Math.min(width - right, depth), gridHeight, true)];
  const cols = [0, -1, 1].flatMap((turn) => [
    ...read(left, y, gridWidth, top - y, false, turn),
    ...read(left, bottom, gridWidth, Math.min(height - bottom, depth), false, turn),
  ]);
  return {
    rows: countNumberedCells(rows, [1, 2], grid.rows),
    cols: countNumberedCells(cols, [1, 2], grid.cols),
  };
}
