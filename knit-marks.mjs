import { drawOrientedImage, orientedImageSize } from "./knit-image.mjs?v=1";

const defaultColor = { color: "#7144ce", transparency: 60 };
const maxCanvasSide = 4096;
const defaultThickness = 15;
const byId = (name) => document.getElementById(`follow-${name}`);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function canvasSize(width, height) {
  const scale = Math.min(1, maxCanvasSide / Math.max(width, height));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}

function paint(canvas, strokes, pending) {
  const { width, height } = canvas;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, width, height);
  ctx.lineCap = ctx.lineJoin = "round";
  function draw({ color, transparency, erase, size, points }) {
    const diameter = size * height;
    const x = points[0] * width;
    const y = points[1] * height;
    ctx.globalAlpha = erase ? 1 : 1 - transparency / 100;
    ctx.globalCompositeOperation = erase ? "destination-out" : "source-over";
    ctx.fillStyle = ctx.strokeStyle = color;
    ctx.lineWidth = diameter;
    ctx.beginPath();
    if (points.length === 2) {
      ctx.arc(x, y, diameter / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.moveTo(x, y);
      for (let i = 2; i < points.length; i += 2) {
        ctx.lineTo(points[i] * width, points[i + 1] * height);
      }
      ctx.stroke();
    }
  }
  for (const stroke of strokes) draw(stroke);
  if (pending) draw(pending);
}

export function exportMarkedPng(image, strokes, turns = 0) {
  const { width, height } = orientedImageSize(image, turns);
  const result = document.createElement("canvas");
  [result.width, result.height] = canvasSize(width, height);
  const ctx = result.getContext("2d");
  drawOrientedImage(ctx, image, turns);
  if (strokes.length) {
    const layer = document.createElement("canvas");
    layer.width = result.width;
    layer.height = result.height;
    paint(layer, strokes);
    ctx.drawImage(layer, 0, 0);
    layer.width = 0;
  }
  return new Promise((resolve, reject) => result.toBlob((blob) => {
    if (blob) resolve(blob);
    else reject(new Error("Не удалось создать изображение PNG."));
  }, "image/png"));
}

export function initKnitPalette() {
  const dialog = byId("palette-dialog");
  const colorInput = byId("color");
  const transparencyInput = byId("transparency");
  const savedColors = byId("palette-colors");
  const removeColors = byId("remove-colors");
  let selected, colors, onChange;
  let removing = false;

  function showSwatch(element, { color, transparency }) {
    element.style.backgroundColor = color;
    element.style.opacity = String(1 - transparency / 100);
  }

  function colorName({ color, transparency }) {
    return `${color.toUpperCase()}, прозрачность ${transparency}%`;
  }

  function sameColor(a, b) {
    return a.color === b.color && a.transparency === b.transparency;
  }

  function updateTransparency() {
    byId("transparency-value").textContent = `${transparencyInput.value}%`;
  }

  function select(entry) {
    if (!colors.some((color) => sameColor(color, entry))) colors = [...colors, entry];
    onChange({ selected: entry, colors });
    dialog.close();
  }

  function renderColors() {
    removeColors.disabled = !colors.length;
    removeColors.setAttribute("aria-pressed", String(removing));
    savedColors.toggleAttribute("data-removing", removing);
    savedColors.replaceChildren(...colors.map((entry, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "icon-button";
      button.title = removing ? `Удалить цвет ${colorName(entry)}` : colorName(entry);
      button.setAttribute("aria-label", button.title);
      if (!removing) button.setAttribute("aria-pressed", String(sameColor(entry, selected)));
      const swatch = document.createElement("span");
      swatch.className = "follow-swatch";
      const fill = document.createElement("span");
      showSwatch(fill, entry);
      swatch.append(fill);
      button.append(swatch);
      button.addEventListener("click", () => {
        if (!removing) return select(entry);
        colors = colors.filter((color) => !sameColor(color, entry));
        // A tool can keep its current ink even with no saved swatches.
        if (sameColor(entry, selected) && colors.length) selected = colors[Math.min(index, colors.length - 1)];
        onChange({ selected, colors }, false);
        removing = colors.length > 0;
        showSelected();
        renderColors();
        (savedColors.children[Math.min(index, colors.length - 1)] ?? colorInput).focus();
      });
      return button;
    }));
  }

  function showSelected() {
    colorInput.value = selected.color;
    transparencyInput.value = selected.transparency;
    updateTransparency();
  }

  removeColors.addEventListener("click", () => {
    removing = !removing;
    renderColors();
  });
  transparencyInput.addEventListener("input", updateTransparency);
  byId("color-form").addEventListener("submit", (event) => {
    event.preventDefault();
    select({ color: colorInput.value, transparency: transparencyInput.valueAsNumber });
  });

  return {
    updateButton(button, swatch, title, entry) {
      showSwatch(swatch, entry);
      button.title = `${title} · ${colorName(entry)}`;
    },
    open(title, preferences, onSelect) {
      ({ selected, colors } = preferences);
      onChange = onSelect;
      removing = false;
      byId("palette-title").textContent = title;
      showSelected();
      renderColors();
      dialog.showModal();
    },
  };
}

export function initKnitMarks({ paper, palette, onHistory, onPreferences }) {
  const canvas = byId("mark-layer");
  const toggle = byId("marks");
  const paletteButton = byId("palette");
  const paletteTitle = "Палитра пометок";
  const thickness = byId("mark-width");
  const undo = byId("mark-undo");
  const redo = byId("mark-redo");
  let preferences = { selected: defaultColor, colors: [defaultColor], thickness: defaultThickness };
  let chart = null;
  let strokes = [];
  let applied = 0;
  let tool = null;
  let pending = null;
  let frame = 0;

  function draw() {
    frame = 0;
    paint(canvas, getStrokes(), pending);
  }

  function redraw() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function resize(width, height) {
    if (!chart || !width || !height) return;
    const [w, h] = canvasSize(width * devicePixelRatio, height * devicePixelRatio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      redraw();
    }
  }

  function setTool(value) {
    if (pending) {
      pending = null;
      redraw();
    }
    tool = value;
    if (tool) paper.dataset.marking = tool;
    else delete paper.dataset.marking;
    toggle.setAttribute("aria-pressed", String(Boolean(tool)));
    byId("mark-tools").hidden = !tool;
    byId("pen").setAttribute("aria-pressed", String(tool === "pen"));
    byId("eraser").setAttribute("aria-pressed", String(tool === "eraser"));
    syncHistoryButtons();
  }

  function setProject(value, saved) {
    chart = value;
    const history = Array.isArray(saved) ? { strokes: saved } : saved;
    strokes = Array.isArray(history?.strokes) ? history.strokes : [];
    applied = Number.isInteger(history?.applied) ? clamp(history.applied, 0, strokes.length) : strokes.length;
    setTool(null);
    canvas.hidden = !chart;
    redraw();
  }

  function getStrokes() {
    return applied === strokes.length ? strokes : strokes.slice(0, applied);
  }

  function syncHistoryButtons() {
    undo.disabled = !chart || Boolean(pending) || applied === 0;
    redo.disabled = !chart || Boolean(pending) || applied === strokes.length;
  }

  function recordHistory() {
    syncHistoryButtons();
    redraw();
    onHistory(chart.id, { strokes, applied });
  }

  function stepHistory(delta) {
    if (!chart || pending) return;
    const next = applied + delta;
    if (next < 0 || next > strokes.length) return;
    const focused = document.activeElement;
    applied = next;
    recordHistory();
    if (focused === undo && undo.disabled) redo.focus({ preventScroll: true });
    if (focused === redo && redo.disabled) undo.focus({ preventScroll: true });
  }

  function rowHeight() {
    return (chart.bottom - chart.top) / chart.rows;
  }

  function strokeWidth(height) {
    const max = 2 * rowHeight();
    const min = Math.min(1 / height, max);
    return min + (max - min) * preferences.thickness / 100;
  }

  function updateWidthLabel() {
    const height = paper.getBoundingClientRect().height;
    if (!chart || !height) return;
    const rows = strokeWidth(height) / rowHeight();
    const value = preferences.thickness === 0
      ? "Как контур ряда"
      : `Ширина в рядах: ${rows.toLocaleString("ru", { maximumFractionDigits: 2 })}`;
    thickness.setAttribute("aria-valuetext", value);
  }

  function point(event, rect) {
    return [
      Math.round(clamp((event.clientX - rect.left) / rect.width, 0, 1) * 100000) / 100000,
      Math.round(clamp((event.clientY - rect.top) / rect.height, 0, 1) * 100000) / 100000,
    ];
  }

  function appendPoint(event, rect) {
    const [x, y] = point(event, rect);
    const points = pending.points;
    if (x !== points.at(-2) || y !== points.at(-1)) points.push(x, y);
  }

  paper.addEventListener("pointerdown", (event) => {
    if (!tool || !chart || pending || event.button !== 0) return;
    const rect = paper.getBoundingClientRect();
    pending = {
      pointer: event.pointerId, ...preferences.selected, erase: tool === "eraser",
      size: strokeWidth(rect.height), points: point(event, rect),
    };
    paper.setPointerCapture(event.pointerId);
    event.preventDefault();
    syncHistoryButtons();
    redraw();
  });
  paper.addEventListener("pointermove", (event) => {
    if (pending?.pointer !== event.pointerId) return;
    const rect = paper.getBoundingClientRect();
    for (const sample of event.getCoalescedEvents?.() || []) appendPoint(sample, rect);
    appendPoint(event, rect);
    redraw();
  });
  paper.addEventListener("pointerup", (event) => {
    if (pending?.pointer !== event.pointerId) return;
    appendPoint(event, paper.getBoundingClientRect());
    const { pointer, ...stroke } = pending;
    pending = null;
    strokes = [...getStrokes(), stroke];
    applied = strokes.length;
    recordHistory();
  });
  for (const type of ["pointercancel", "lostpointercapture"]) {
    paper.addEventListener(type, (event) => {
      if (pending?.pointer !== event.pointerId) return;
      pending = null;
      syncHistoryButtons();
      redraw();
    });
  }

  function renderPreferences() {
    palette.updateButton(paletteButton, byId("swatch-color"), paletteTitle, preferences.selected);
    thickness.value = preferences.thickness;
    updateWidthLabel();
  }

  function selectColor(value, activatePen = true) {
    preferences = { ...preferences, ...value };
    renderPreferences();
    onPreferences(preferences);
    if (activatePen && tool === "eraser") setTool("pen");
  }

  toggle.addEventListener("click", () => {
    setTool(tool ? null : "pen");
    updateWidthLabel();
  });
  byId("pen").addEventListener("click", () => setTool("pen"));
  byId("eraser").addEventListener("click", () => setTool("eraser"));
  undo.addEventListener("click", () => stepHistory(-1));
  redo.addEventListener("click", () => stepHistory(1));
  thickness.addEventListener("input", () => {
    preferences = { ...preferences, thickness: thickness.valueAsNumber };
    updateWidthLabel();
  });
  thickness.addEventListener("change", () => onPreferences(preferences));

  paletteButton.addEventListener("click", () => palette.open(paletteTitle, preferences, selectColor));

  renderPreferences();
  return {
    setProject, setTool,
    resize(width, height) {
      resize(width, height);
      updateWidthLabel();
    },
    restore(saved) {
      if (saved?.selected && Array.isArray(saved.colors)) {
        preferences = { ...preferences, ...saved };
        renderPreferences();
      }
    },
    getStrokes,
  };
}
