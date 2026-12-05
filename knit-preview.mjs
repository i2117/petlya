import { modelBytes, modelCacheSupported, cachedModelBytes, removeCachedModel } from "./knit-model-cache.mjs?v=1";

const garments = {
  swatch: {
    path: "M 110 95 Q 256 83 402 95 L 414 409 Q 256 429 98 409 Z",
    bounds: [98, 91, 316, 326], scale: 15, prompt: "square hand-knitted fabric swatch",
  },
  scarf: {
    path: "M 195 36 Q 256 29 317 36 L 330 473 Q 256 484 182 473 Z",
    bounds: [182, 34, 148, 442], scale: 11, prompt: "long hand-knitted scarf, laid flat",
  },
  hat: {
    path: "M 103 373 L 107 263 C 112 149 174 100 255 100 C 339 100 401 152 405 263 L 409 373 Q 256 395 103 373 Z",
    bounds: [103, 100, 306, 285], scale: 12, prompt: "hand-knitted beanie hat, laid flat",
  },
  sweater: {
    path: "M 194 97 Q 256 157 318 97 L 381 119 L 472 330 L 407 356 L 365 249 L 365 429 Q 256 448 147 429 L 147 249 L 105 356 L 40 330 L 131 119 Z",
    bounds: [40, 97, 432, 342], scale: 10, prompt: "hand-knitted crew neck sweater, flat lay",
  },
};

const patterns = [
  { title: "Лицевая гладь", rows: ["kk", "kk"], across: 7, down: 8, color: "#ab80ac" },
  { title: "Резинка 2 × 2", rows: ["kkpp", "kkpp"], across: 4, down: 8, color: "#729983" },
  { title: "Жемчужный узор", rows: ["kp", "pk"], across: 8, down: 8, color: "#cd8b73" },
  {
    title: "Диагональный ажур", rows: ["kkkokr", "kkkkkk", "kkokrk", "kkkkkk", "kokrkk", "kkkkkk"],
    across: 3, down: 3, color: "#b98db0",
  },
  {
    title: "Коса 2 × 2", rows: ["ppkkkkpp", "ppkkkkpp", "ppLkkkpp", "ppkkkkpp", "ppkkkkpp", "ppkkkkpp"],
    across: 2, down: 3, color: "#b08ab7",
  },
  {
    title: "Жаккардовые ромбы", rows: ["kkkk", "kckk", "ckck", "kckk"], across: 4, down: 4,
    color: "#7f72a4", contrast: "#f2d9af",
  },
];
const patternSymbols = { k: "knit", p: "purl", o: "yarn-over", r: "k2tog", L: "cable-4-left", c: "knit" };

function makePattern(model, pattern) {
  const width = pattern.rows[0].length;
  const height = pattern.rows.length;
  const chart = model.newChart(pattern.title, height * pattern.down, width * pattern.across);
  chart.repeat = { top: chart.rows - height, bottom: chart.rows - 1, left: 0, right: width - 1 };
  chart.showRepeat = true;
  for (let row = 0; row < chart.rows; row++) {
    for (let col = 0; col < chart.cols;) {
      const code = pattern.rows[row % height][col % width];
      const symbol = model.definitionFor(patternSymbols[code]);
      const color = code === "c" ? pattern.contrast : null;
      model.paint(chart, { row, col }, "brush", symbol, color, true, Boolean(color));
      col += model.widthOf(symbol);
    }
  }
  return chart;
}

const stitches = {
  "": "knit", knit: "knit", purl: "purl", "purl-line": "purl", edge: "knit",
  "yarn-over": "eyelet", k2tog: "right", ssk: "left", centered: "knit",
  m1r: "right", m1l: "left", twisted: "knit", slip: "slip", "no-stitch": "gap",
  "cable-2-left": "cable", "cable-2-right": "cable", "cable-4-left": "cable",
  "cable-4-right": "cable", "cable-6-left": "cable", "cable-6-right": "cable",
};
const curves = {
  knit: new Path2D("M .15 .1 C .18 .48 .34 .8 .5 .94 C .66 .8 .82 .48 .85 .1"),
  purl: new Path2D("M .05 .58 C .24 .27 .72 .27 .95 .58"),
  eyelet: new Path2D("M .13 .65 C .05 -.1 .95 -.1 .87 .65 M .12 .9 Q .5 .67 .88 .9"),
  left: new Path2D("M .04 .09 Q .23 .64 .69 .96 M .37 .07 Q .51 .63 .69 .96"),
  right: new Path2D("M .96 .09 Q .77 .64 .31 .96 M .63 .07 Q .49 .63 .31 .96"),
  slip: new Path2D("M .42 -.1 C .16 .53 .51 .84 .63 1"),
};

function yarnPalette(hex) {
  const rgb = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));
  const tone = (amount) => `rgb(${rgb.map((component) => Math.round(amount < 0
    ? component * (1 + amount) : component + (255 - component) * amount)).join(" ")})`;
  return { shadow: tone(-.42), base: tone(-.05), light: tone(.34) };
}

function shadeThread(ctx, path, tones, weight = 1) {
  ctx.strokeStyle = tones.shadow;
  ctx.lineWidth = .25 * weight;
  ctx.stroke(path);
  ctx.translate(-.018, -.028);
  ctx.strokeStyle = tones.base;
  ctx.lineWidth = .19 * weight;
  ctx.stroke(path);
  ctx.translate(-.024, -.015);
  ctx.strokeStyle = tones.light;
  ctx.lineWidth = .055 * weight;
  ctx.stroke(path);
}

function stitchAt(chart, area, logicalRow, col, repeating, evenRule) {
  const omittedAbove = chart.oddRows && repeating ? 1 : 0;
  const index = logicalRow - omittedAbove;
  const row = chart.oddRows ? Math.max(0, Math.floor(index / 2)) : index;
  const cell = chart.cells[area.top + row][area.left + col];
  if (!chart.oddRows || index % 2 === 0) return cell;
  const type = stitches[cell.symbol];
  if (type === "gap") return cell;
  const symbol = evenRule === "pattern" && type === "purl" ? "purl" : "knit";
  return { symbol, color: cell.color, offset: 0 };
}

function drawFabric(canvas, chart, area, options) {
  const { shape, yarn, chartColors, repeating, evenRule } = options;
  const garment = garments[shape];
  const rows = area.bottom - area.top + 1;
  const cols = area.right - area.left + 1;
  const baseRows = chart.oddRows ? 2 * rows - (repeating ? 0 : 1) : rows;
  const [originX, originY, shapeWidth, shapeHeight] = garment.bounds;
  const stitchWidth = Math.min(repeating ? garment.scale : 40, shapeWidth / cols, shapeHeight / baseRows / .8);
  const stitchHeight = stitchWidth * .8;
  const logicalCols = repeating ? Math.ceil(shapeWidth / stitchWidth) : cols;
  const logicalRows = repeating ? Math.ceil(shapeHeight / stitchHeight) : baseRows;
  const displayCols = Math.min(64, logicalCols);
  const displayRows = Math.min(80, logicalRows);
  const compressed = logicalCols > displayCols || logicalRows > displayRows;
  const width = repeating ? shapeWidth : cols * stitchWidth;
  const height = repeating ? shapeHeight : baseRows * stitchHeight;
  const left = originX + (shapeWidth - width) / 2;
  const top = originY + (shapeHeight - height) / 2;
  const cellWidth = width / displayCols;
  const cellHeight = height / displayRows;
  const outline = new Path2D(repeating ? garment.path : undefined);
  if (!repeating) outline.rect(left, top, width, height);
  const ctx = canvas.getContext("2d");
  ctx.save();
  ctx.scale(canvas.width / 512, canvas.height / 512);
  const background = ctx.createLinearGradient(0, 0, 512, 512);
  background.addColorStop(0, "#fbf7f4");
  background.addColorStop(1, "#e5dbe8");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, 512, 512);
  ctx.shadowColor = "#3d254450";
  ctx.shadowBlur = canvas.width / 34;
  ctx.shadowOffsetY = canvas.width / 44;
  ctx.fillStyle = "#eee8ed";
  ctx.fill(outline);
  ctx.shadowColor = "transparent";
  ctx.clip(outline);

  const yarns = new Map();
  function paintStitch(row, col, path, tones, weight) {
    ctx.save();
    ctx.translate(left + col * cellWidth, top + row * cellHeight);
    ctx.scale(cellWidth, cellHeight);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    shadeThread(ctx, path, tones, weight);
    ctx.restore();
  }
  let approximated = false;
  for (let row = 0; row < displayRows; row++) {
    const sourceRow = Math.floor(row * logicalRows / displayRows) % baseRows;
    const frontStrands = [];
    for (let col = 0; col < displayCols; col++) {
      const sourceCol = Math.floor(col * logicalCols / displayCols) % cols;
      const cell = stitchAt(chart, area, sourceRow, sourceCol, repeating, evenRule);
      const kind = stitches[cell.symbol];
      if (!kind) approximated = true;
      if (kind === "gap") continue;
      const hex = chartColors && cell.color ? cell.color : yarn;
      if (!yarns.has(hex)) yarns.set(hex, yarnPalette(hex));
      const tones = yarns.get(hex);
      if (kind === "cable") {
        const half = Number(cell.symbol.split("-")[1]) / 2;
        const start = sourceCol - cell.offset;
        if (!compressed && start >= 0 && start + half * 2 <= cols) {
          const front = (cell.offset >= half) === cell.symbol.endsWith("left");
          const shift = cell.offset < half ? half : -half;
          const cable = new Path2D();
          cable.moveTo(.5, -.16);
          cable.bezierCurveTo(.5, .38, shift + .5, .68, shift + .5, 1.13);
          if (front) frontStrands.push({ col, cable, tones });
          else paintStitch(row, col, cable, tones, 1.25);
          continue;
        }
        approximated = true;
      }
      paintStitch(row, col, curves[kind] ?? curves.knit, tones);
    }
    for (const { col, cable, tones } of frontStrands) {
      paintStitch(row, col, cable, tones, 1.45);
    }
  }
  const light = ctx.createLinearGradient(left, top, left + width, top + height);
  light.addColorStop(0, "#fff7ed2d");
  light.addColorStop(.55, "#faf5eb00");
  light.addColorStop(1, "#25172b35");
  ctx.fillStyle = light;
  ctx.fillRect(left, top, width, height);
  ctx.restore();
  return { approximated, compressed };
}

export function setup(openInEditor) {
  const byId = (id) => document.getElementById(id);
  const gallery = byId("patterns-dialog");
  const dialog = byId("knit-preview-dialog");
  const canvas = byId("knit-preview-image");
  const shape = byId("knit-preview-shape");
  const region = byId("knit-preview-region");
  const even = byId("knit-preview-even");
  const color = byId("knit-preview-color");
  const chartColors = byId("knit-preview-chart-colors");
  const notes = byId("knit-preview-notes");
  const generate = byId("knit-ai-generate");
  const cancel = byId("knit-ai-cancel");
  const aiNote = byId("knit-ai-note");
  const status = byId("knit-ai-status");
  const result = byId("knit-ai-result");
  const image = byId("knit-ai-image");
  const cacheControls = byId("knit-cache-controls");
  const cacheSave = byId("knit-cache-save");
  const cacheRemove = byId("knit-cache-remove");
  const cacheStatus = byId("knit-cache-status");
  const cachePreference = "petlya.model-cache";
  const cacheAvailable = modelCacheSupported();
  const sizeFormat = new Intl.NumberFormat("ru", { maximumFractionDigits: 0, style: "unit", unit: "megabyte" });
  const formatSize = (bytes) => sizeFormat.format(bytes / 1_000_000);
  let chart, selection, returnToGallery, worker, imageUrl;
  let cacheNotice = "";
  let cacheRevision = 0;
  let removingCache = false;
  const controls = [shape, region, even, color, chartColors];
  const gpuAvailable = Boolean(isSecureContext && navigator.gpu && window.Worker && window.Float16Array);

  function setCachePreference(save) {
    cacheSave.checked = save;
    try {
      localStorage.setItem(cachePreference, save ? "1" : "0");
    } catch {
      // The preference still works until the page closes.
    }
  }

  async function refreshCacheStatus() {
    if (!cacheAvailable || !dialog.open) return;
    const revision = ++cacheRevision;
    let bytes = 0;
    let message = "";
    try {
      bytes = await cachedModelBytes();
      if (bytes > 0) message = bytes === modelBytes
        ? `Модель сохранена · ${formatSize(bytes)}`
        : `Сохранено ${formatSize(bytes)} из ${formatSize(modelBytes)}`;
    } catch {
      message = "Хранилище модели сейчас недоступно.";
    }
    if (!dialog.open || revision !== cacheRevision) return;
    cacheRemove.hidden = bytes === 0;
    cacheStatus.textContent = [cacheNotice, message].filter(Boolean).join(" ");
  }

  function syncAIControls() {
    const busy = Boolean(worker) || removingCache;
    cacheSave.disabled = busy || !gpuAvailable;
    cacheRemove.disabled = busy;
    generate.disabled = busy || !gpuAvailable;
  }

  function resetResult() {
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    imageUrl = undefined;
    image.removeAttribute("src");
    result.hidden = true;
  }

  function render() {
    const source = region.value === "selection" && selection?.cells ? selection : chart;
    const full = { top: 0, bottom: source.rows - 1, left: 0, right: source.cols - 1 };
    const area = { chart: full, repeat: chart.repeat, selection: source === chart ? selection : full }[region.value];
    const { approximated, compressed } = drawFabric(canvas, source, area, {
      shape: shape.value, yarn: color.value, chartColors: chartColors.checked,
      repeating: region.value === "repeat" || shape.value !== "swatch", evenRule: even.value,
    });
    const hints = [];
    if (approximated) hints.push("Нераспознанные знаки и неполные перекрещивания показаны лицевыми петлями.");
    if (compressed) hints.push("Мелкие детали лучше видны в предпросмотре выделения.");
    notes.textContent = hints.join(" ");
    notes.hidden = !hints.length;
    canvas.setAttribute("aria-label", `${shape.selectedOptions[0].textContent} по схеме «${chart.title}»`);
    resetResult();
    status.textContent = "";
  }

  function openPreview(next, selected = null, pattern = null) {
    chart = next;
    selection = selected;
    returnToGallery = Boolean(pattern);
    region.options[1].disabled = !chart.repeat;
    region.options[2].disabled = !selection;
    region.value = selection ? "selection" : chart.repeat ? "repeat" : "chart";
    byId("knit-preview-even-field").hidden = !chart.oddRows;
    even.value = "stockinette";
    shape.value = "swatch";
    color.value = pattern?.color ?? "#ab80ac";
    chartColors.checked = Boolean(pattern?.contrast);
    aiNote.textContent = gpuAvailable
      ? `Для генерации нужно около ${formatSize(modelBytes)} весов. Эскиз создаётся на устройстве и может изменить детали узора.`
      : "Для ИИ-эскиза нужен браузер с WebGPU и поддержкой 16-битных вычислений.";
    cacheControls.hidden = !cacheAvailable;
    cacheNotice = "";
    cacheStatus.textContent = "";
    cacheRemove.hidden = true;
    try {
      cacheSave.checked = localStorage.getItem(cachePreference) === "1";
    } catch {
      // Keep a previously selected preference on this page.
    }
    syncAIControls();
    render();
    dialog.showModal();
    refreshCacheStatus();
  }

  function stopGeneration() {
    worker?.terminate();
    worker = undefined;
    for (const control of controls) control.disabled = false;
    cancel.hidden = true;
    syncAIControls();
    refreshCacheStatus();
  }

  cacheSave.addEventListener("change", () => {
    setCachePreference(cacheSave.checked);
    cacheNotice = "";
    refreshCacheStatus();
  });
  cacheRemove.addEventListener("click", async () => {
    removingCache = true;
    cacheNotice = "Удаляем модель…";
    syncAIControls();
    refreshCacheStatus();
    try {
      if (await removeCachedModel()) {
        setCachePreference(false);
        cacheNotice = "Модель удалена.";
      } else {
        cacheNotice = "Модель используется в другой вкладке. Попробуйте после окончания генерации.";
      }
    } catch {
      cacheNotice = "Не удалось удалить модель. Попробуйте ещё раз.";
    } finally {
      removingCache = false;
      syncAIControls();
      refreshCacheStatus();
    }
  });
  window.addEventListener("storage", (event) => {
    if (event.key !== cachePreference) return;
    cacheSave.checked = event.newValue === "1";
    refreshCacheStatus();
  });
  for (const control of controls) control.addEventListener("change", render);
  cancel.addEventListener("click", () => {
    stopGeneration();
    status.textContent = "Генерация отменена.";
    generate.focus();
  });
  dialog.addEventListener("close", () => {
    stopGeneration();
    resetResult();
    chart = selection = null;
    if (returnToGallery) gallery.showModal();
  });

  generate.addEventListener("click", () => {
    if (worker || removingCache) return;
    resetResult();
    cacheNotice = "";
    refreshCacheStatus();
    status.textContent = "Проверяем графический процессор…";
    try {
      const job = new Worker(new URL("./knit-ai.mjs?v=2", import.meta.url), { type: "module" });
      worker = job;
      for (const control of controls) control.disabled = true;
      syncAIControls();
      cancel.hidden = false;
      job.onmessage = ({ data }) => {
        if (worker !== job) return;
        if (data.error) console.warn("Petlya image generation:", data.error);
        if (data.message) status.textContent = data.message;
        if (data.cacheWarning) {
          cacheNotice = data.cacheWarning;
          refreshCacheStatus();
        }
        if (data.blob) {
          imageUrl = URL.createObjectURL(data.blob);
          image.src = imageUrl;
          result.hidden = false;
        }
        if (data.done) stopGeneration();
      };
      job.onerror = () => {
        if (worker !== job) return;
        stopGeneration();
        status.textContent = "Не удалось запустить генерацию в этом браузере.";
      };
      const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
      job.postMessage({ pixels, subject: garments[shape.value].prompt, saveModel: cacheAvailable && cacheSave.checked }, [pixels.data.buffer]);
    } catch {
      stopGeneration();
      status.textContent = "Не удалось запустить генерацию в этом браузере.";
    }
  });

  function openPatterns() {
    const list = byId("pattern-list");
    if (!list.childElementCount) {
      for (const pattern of patterns) {
        const item = document.createElement("li");
        const thumb = document.createElement("canvas");
        thumb.width = thumb.height = 96;
        thumb.setAttribute("aria-hidden", "true");
        const text = document.createElement("div");
        const title = document.createElement("strong");
        title.className = "pattern-title";
        title.textContent = pattern.title;
        const actions = document.createElement("div");
        actions.className = "pattern-actions";
        const edit = document.createElement("button");
        edit.className = "button secondary";
        edit.type = "button";
        edit.textContent = "Открыть схему";
        edit.setAttribute("aria-label", `Открыть схему «${pattern.title}»`);
        edit.addEventListener("click", () => {
          const next = makePattern(ChartModel, pattern);
          gallery.close();
          openInEditor(next);
        });
        const preview = document.createElement("button");
        preview.className = "button quiet";
        preview.type = "button";
        preview.textContent = "Предпросмотр";
        preview.setAttribute("aria-label", `Предпросмотр схемы «${pattern.title}»`);
        preview.addEventListener("click", () => {
          const next = makePattern(ChartModel, pattern);
          gallery.close();
          openPreview(next, null, pattern);
        });
        actions.append(edit, preview);
        text.append(title, actions);
        item.append(thumb, text);
        list.append(item);
        const chart = makePattern(ChartModel, pattern);
        drawFabric(thumb, chart, chart.repeat, {
          shape: "swatch", yarn: pattern.color, chartColors: Boolean(pattern.contrast), repeating: true,
        });
      }
    }
    gallery.showModal();
  }

  return { openPreview, openPatterns };
}
