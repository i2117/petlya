import { exportMarkedPng, initKnitMarks, initKnitPalette } from "./knit-marks.mjs?v=4";
import { recognizeGrid } from "./knit-grid.mjs?v=4";
import {
  chartStitchGrid, chartStitchSymbols, countMatchingStitches, editStitchRange, paintStitchRow, resizeStitchEdits, resizeStitchHistory,
  jumpToKnittingRow, knittingPosition, moveKnittingRow, resizeCompletedRows, rowAtPosition, stepStitchHistory, stitchIsDone, stitchStats,
} from "./knit-stitches.mjs?v=4";

const indexKey = "petlya.follow.index.v1";
const imageKey = (id) => `petlya.follow.image.v1.${id}`;
const marksKey = (id) => `petlya.follow.marks.v1.${id}`;
const symbolsKey = (id) => `petlya.follow.symbols.v1.${id}`;
const preferencesKey = "petlya.follow.mark-preferences.v1";
const stitchPreferencesKey = "petlya.follow.stitch-preferences.v1";
const stitchPaletteTitle = "Палитра отметок петель";
const defaultStitchColor = { color: "#7144ce", transparency: 56 };
const maxFileSize = 25 * 1024 * 1024;
const minSpan = .004;
const minZoom = .25;
const maxZoom = 24;
const cornerZoom = 4;
const reviewStep = 2;
const setupTitles = ["1 из 3 · Левый верхний угол", "2 из 3 · Правый нижний угол", "3 из 3 · Размер сетки"];
const byId = (name) => document.getElementById(`follow-${name}`);
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const numberFormat = new Intl.NumberFormat("ru");
const percentFormat = new Intl.NumberFormat("ru", { style: "percent", maximumFractionDigits: 2 });

export function followBands({ top, bottom, rows, direction, position, done }) {
  const step = (bottom - top) / rows;
  const current = position ?? done;
  const marker = direction === "down" ? top + current * step : bottom - current * step;
  return direction === "down"
    ? { done: [top, marker], current: [marker, marker + step] }
    : { done: [marker, bottom], current: [marker - step, marker] };
}

const rowNumber = (session, position) => (session.rowStart ?? 1) + position * session.step;

async function sourceId(kind, data) {
  if (!globalThis.crypto?.subtle) return `${kind}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const digest = await crypto.subtle.digest("SHA-256", data);
  const hex = Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, "0")).join("");
  return `${kind}-${hex}`;
}

function paintBand(element, start, end) {
  element.hidden = !(end > start);
  if (!element.hidden) {
    element.style.top = `${start * 100}%`;
    element.style.height = `${(end - start) * 100}%`;
  }
}

async function decode(blob) {
  const url = URL.createObjectURL(blob);
  const source = new Image();
  source.src = url;
  try {
    await source.decode();
    return { url, source, width: source.naturalWidth, height: source.naturalHeight };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error("Не удалось открыть изображение. Попробуйте другой файл.");
  }
}

export function initKnitFollow({
  storage, getChart, findEditorChart, serializeChart, loadChart, emptyCellSymbol, exportCanvas, icon, download, savedProjectRow, confirmProjectDeletion,
}) {
  const page = document.getElementById("knit-follow");
  const home = document.getElementById("home-page");
  const homeProjects = document.getElementById("home-follow-projects");
  const homeError = document.getElementById("home-follow-error");
  const chooser = byId("open-dialog");
  const closeChooser = chooser.querySelector("[data-close]");
  const reader = byId("reader");
  const view = byId("viewport");
  const paper = byId("paper");
  const image = byId("image");
  const setup = byId("setup");
  const rowsInput = byId("rows");
  const colsInput = byId("cols");
  const gridSizeInputs = { rows: rowsInput, cols: colsInput };
  const editedGridSizes = new Set();
  const gridFrame = byId("grid-frame");
  const gridHandles = byId("grid-handles");
  const cornerHandles = [...gridHandles.querySelectorAll("button")];
  const progress = byId("progress-dialog");
  const progressInput = byId("progress-input");
  const statistics = byId("statistics-dialog");
  const stitchTool = byId("stitches");
  const stitchTools = byId("stitch-tools");
  const stitchPalette = byId("stitch-palette");
  const stitchUndo = byId("stitch-undo");
  const stitchRedo = byId("stitch-redo");
  const stitchLayer = byId("stitch-layer");
  const stitchContext = stitchLayer.getContext("2d");
  const stitchCount = byId("stitch-count");
  const stitchCountTip = byId("stitch-count-tip");
  const stitchCountLabel = stitchCount.getAttribute("aria-label");
  const fullscreen = byId("fullscreen");
  const awake = byId("awake");
  const next = byId("next");
  const undo = byId("undo");
  const sessionImages = new Map();
  const sessionMarkHistory = new Map();
  const temporarySymbols = new Map();
  let sessions = [];
  let selected = null;
  let selectedSymbols = null;
  let countStitches = true;
  let draft = null;
  let zoom = 1;
  let imageInfo = null;
  let queue = Promise.resolve();
  let loaded = false;
  let busy = false;
  let exporting = false;
  let setupStep = reviewStep;
  let suggestedNumbering = null;
  let cornerDrag = null;
  let gridCheck = null;
  let stitchDrag = null;
  let stitchPreferences = { selected: defaultStitchColor, colors: [defaultStitchColor] };
  let lock = null;
  let requestingLock = false;
  let active = false;

  function notice(message = "") {
    for (const id of ["notice", "open-notice"]) {
      const element = byId(id);
      element.textContent = message;
      element.hidden = !message;
    }
  }

  function enqueue(action, failure) {
    queue = queue.then(action).catch(() => notice(failure));
    return queue;
  }

  function saveIndex(activateOnly = false, symbols) {
    const session = selected;
    if (session.temporary) return;
    return enqueue(() => storage.update(indexKey, (previous) => {
      if (!previous?.sessions?.some(({ id }) => id === session.id)) throw new Error("Схема уже удалена.");
      const sessions = activateOnly ? previous.sessions : previous.sessions.map((saved) => saved.id === session.id ? session : saved);
      return { value: { sessions, active: session.id }, writes: symbols ? [[symbolsKey(session.id), symbols]] : [] };
    }), "Не удалось сохранить прогресс в браузере. Текущий сеанс остаётся открыт.");
  }

  const palette = initKnitPalette();
  const marks = initKnitMarks({
    paper, palette,
    onHistory(id, history) {
      sessionMarkHistory.set(id, history);
      if (!selected.temporary) enqueue(() => storage.update(indexKey, (previous) => {
        if (!previous?.sessions?.some((session) => session.id === id)) throw new Error("Схема уже удалена.");
        return { value: previous, writes: [[marksKey(id), history]] };
      }), "Не удалось сохранить пометки в браузере.");
    },
    onPreferences: (value) => enqueue(() => storage.write(preferencesKey, value), "Не удалось сохранить палитру пометок в браузере."),
  });

  function paintStitches(data) {
    stitchLayer.hidden = !data?.cols;
    if (!data?.cols) return;
    const { left = 0, right = 1, top, bottom, rows, cols } = data;
    if (stitchLayer.width !== cols) stitchLayer.width = cols;
    if (stitchLayer.height !== rows) stitchLayer.height = rows;
    Object.assign(stitchLayer.style, {
      left: `${left * 100}%`, top: `${top * 100}%`, width: `${(right - left) * 100}%`, height: `${(bottom - top) * 100}%`,
    });
    const { color, transparency } = stitchPreferences.selected;
    stitchContext.fillStyle = color;
    stitchContext.globalAlpha = 1 - transparency / 100;
    for (let row = 0; row < rows; row++) paintStitchRow(stitchContext, data, row, stitchDrag);
  }

  function renderStitchPalette() {
    palette.updateButton(stitchPalette, byId("stitch-swatch-color"), stitchPaletteTitle, stitchPreferences.selected);
  }

  function syncStitchHistory() {
    const history = selected?.stitchHistory;
    const disabled = busy || Boolean(draft || stitchDrag);
    stitchUndo.disabled = disabled || !history?.applied;
    stitchRedo.disabled = disabled || !history || history.applied >= history.entries.length;
  }

  function cancelStitchDrag() {
    if (!stitchDrag) return;
    const { pointer, row } = stitchDrag;
    stitchDrag = null;
    paintStitchRow(stitchContext, selected, row);
    if (paper.hasPointerCapture(pointer)) paper.releasePointerCapture(pointer);
    syncStitchHistory();
  }

  function setStitchTool(active) {
    cancelStitchDrag();
    if (active) marks.setTool(null);
    paper.toggleAttribute("data-stitching", active);
    stitchTool.setAttribute("aria-pressed", String(active));
    stitchTools.hidden = !active;
  }

  function renderProjects() {
    const items = sessions.slice().reverse().map((session) => savedProjectRow({
      name: session.name,
      detail: `${session.done} / ${session.rows}`,
      active: session.id === selected?.id && !draft,
      openProject: () => task(() => openSaved(session)),
      deleteProject: async () => {
        const confirmed = await confirmProjectDeletion(chooser, session.name, "Прогресс вязания и пометки для этой схемы тоже будут удалены.");
        if (!confirmed) return;
        const focused = document.activeElement;
        await task(() => deleteSaved(session), "Не удалось удалить схему. Попробуйте ещё раз.");
        if (chooser.open) {
          const target = focused?.isConnected ? focused : byId("projects").querySelector("button") ?? byId("from-chart");
          target.focus();
        }
      },
    }));
    byId("projects").replaceChildren(...items);
    byId("saved-empty").hidden = Boolean(items.length);
    byId("align").hidden = selected?.kind !== "image" || Boolean(draft);
  }

  function renderHomeProjects() {
    const items = sessions.filter((session) => !session.temporary).reverse().map((session) => savedProjectRow({
      name: session.name,
      detail: `${session.done} / ${session.rows}`,
      active: session.id === selected?.id && !draft,
      openProject: () => task(async () => {
        await openSaved(session);
        if (!home.hidden) location.hash = "knitting";
      }, "Не удалось открыть сохранённую схему.", homeError),
    }));
    homeProjects.replaceChildren(...items);
    document.getElementById("home-follow-empty").hidden = Boolean(items.length);
    updateHomeActions();
  }

  function updateHomeActions() {
    for (const button of homeProjects.querySelectorAll("button")) button.disabled = busy;
  }

  function showImage(info) {
    if (imageInfo) URL.revokeObjectURL(imageInfo.url);
    imageInfo = info;
    image.width = info.width;
    image.height = info.height;
    image.src = info.url;
    zoom = 1;
    view.scrollLeft = 0;
    view.scrollTop = 0;
  }

  function sizePaper() {
    if (!imageInfo || page.hidden || reader.hidden) return;
    stitchCountTip.hidden = true;
    const availableWidth = Math.max(1, view.clientWidth - 16);
    const previewWidth = Math.max(1, view.clientHeight - 16) * imageInfo.width / imageInfo.height;
    const available = draft ? Math.min(availableWidth, previewWidth) : availableWidth;
    if (draft && setupStep < reviewStep) {
      reader.style.setProperty("--corner-padding-x", `${view.clientWidth / 2}px`);
      reader.style.setProperty("--corner-padding-y", `${view.clientHeight / 2}px`);
    }
    const width = Math.max(1, Math.round(available * zoom));
    paper.style.width = `${width}px`;
    const height = paper.getBoundingClientRect().height;
    marks.resize(width, height);
    if (draft) paintGridGuides(width, height);
    byId("fit").textContent = `${Math.round(zoom * 100)}%`;
    byId("zoom-out").disabled = zoom <= minZoom;
    byId("zoom-in").disabled = zoom >= maxZoom;
  }

  function paintGridGuides(width = paper.clientWidth, height = paper.clientHeight) {
    if (!draft) return;
    const { left = 0, right = 1, top, bottom } = draft;
    const rows = rowsInput.valueAsNumber;
    const cols = colsInput.valueAsNumber;
    const showRows = rowsInput.validity.valid && (bottom - top) * height / rows >= 6;
    const showCols = colsInput.validity.valid && (right - left) * width / cols >= 6;
    gridFrame.toggleAttribute("data-show-rows", showRows);
    gridFrame.toggleAttribute("data-show-cols", showCols);
    if (showRows) gridFrame.style.setProperty("--follow-row-step", `${100 / rows}%`);
    if (showCols) gridFrame.style.setProperty("--follow-col-step", `${100 / cols}%`);
  }

  function paintGridFrame() {
    const { left = 0, right = 1, top, bottom } = draft;
    gridFrame.style.left = `${left * 100}%`;
    gridFrame.style.right = `${(1 - right) * 100}%`;
    paintBand(gridFrame, top, bottom);
    for (const handle of cornerHandles) {
      const [vertical, horizontal] = handle.dataset.corner.split(" ");
      handle.style.setProperty("--corner-y", `${draft[vertical] * 100}%`);
      handle.style.setProperty("--corner-x", `${draft[horizontal] * 100}%`);
    }
    paintGridGuides();
  }

  function moveCorner(vertical, horizontal, x, y) {
    const { left = 0, right = 1, top, bottom } = draft;
    draft[horizontal] = horizontal === "left" ? clamp(x, 0, right - minSpan) : clamp(x, left + minSpan, 1);
    draft[vertical] = vertical === "top" ? clamp(y, 0, bottom - minSpan) : clamp(y, top + minSpan, 1);
    paintGridFrame();
  }

  function finishCornerDrag(restore = false) {
    if (!cornerDrag) return;
    const { handle, pointer, vertical, horizontal, startX, startY } = cornerDrag;
    cornerDrag = null;
    handle.removeAttribute("data-dragging");
    if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
    if (restore) moveCorner(vertical, horizontal, startX, startY);
  }

  function updateSetupStatus() {
    const calibrating = setupStep < reviewStep;
    const tip = byId("setup-tip");
    byId("save-setup").disabled = Boolean(gridCheck);
    if (calibrating) {
      tip.textContent = "Перетащите маркер на угол сетки или коснитесь нужной точки. Стрелки сдвигают маркер, Shift ускоряет сдвиг.";
    } else if (gridCheck) {
      tip.textContent = "Подсчитываем размеры по линиям сетки и её нумерации…";
    } else if (suggestedNumbering && rowsInput.valueAsNumber === suggestedNumbering.count) {
      const { first, last, step } = suggestedNumbering;
      tip.textContent = `На сетке распознаны ряды ${Math.min(first, last)}–${Math.max(first, last)} с шагом ${Math.abs(step)}. Проверьте размеры.`;
    } else {
      tip.textContent = rowsInput.value && colsInput.value
        ? "Проверьте размеры. Картинку можно прокручивать и приближать."
        : "Заполните размеры по сетке. Картинку можно прокручивать и приближать.";
    }
  }

  function cancelGridCheck() {
    clearTimeout(gridCheck?.timer);
    gridCheck = null;
  }

  function suggestGridSize() {
    cancelGridCheck();
    const { top, bottom, left, right } = draft;
    const source = imageInfo.source;
    const check = {
      timer: setTimeout(async () => {
        const sizes = await recognizeGrid(source, { top, bottom, left, right }).catch(() => null);
        if (gridCheck !== check) return;
        const automatic = Object.keys(gridSizeInputs).filter((dimension) => !editedGridSizes.has(dimension));
        for (const dimension of automatic) gridSizeInputs[dimension].value = sizes?.[dimension] ?? draft[dimension] ?? "";
        suggestedNumbering = sizes?.rowNumbers ?? null;
        gridCheck = null;
        paintGridGuides();
        updateSetupStatus();
      }, 0),
    };
    gridCheck = check;
    updateSetupStatus();
  }

  function center(y, x) {
    if (page.hidden || reader.hidden || !imageInfo) return;
    const outer = view.getBoundingClientRect();
    const rect = paper.getBoundingClientRect();
    if (x != null) view.scrollLeft += rect.left - outer.left + x * rect.width - view.clientWidth / 2;
    view.scrollTop += rect.top - outer.top + y * rect.height - view.clientHeight / 2;
  }

  function currentCenter() {
    const data = draft || selected;
    if (!data) return;
    if (draft) {
      if (setupStep === 0) center(draft.top, draft.left);
      else if (setupStep === 1) center(draft.bottom, draft.right);
      else center((draft.top + draft.bottom) / 2, (draft.left + draft.right) / 2);
      return;
    }
    const { current } = followBands({ ...data, position: Math.min(knittingPosition(data), data.rows - 1) });
    center((current[0] + current[1]) / 2);
  }

  function setZoom(value) {
    const outer = view.getBoundingClientRect();
    const before = paper.getBoundingClientRect();
    const horizontal = clamp((outer.left + view.clientWidth / 2 - before.left) / Math.max(1, before.width), 0, 1);
    const vertical = clamp((outer.top + view.clientHeight / 2 - before.top) / Math.max(1, before.height), 0, 1);
    zoom = clamp(value, minZoom, maxZoom);
    sizePaper();
    const after = paper.getBoundingClientRect();
    view.scrollLeft += after.left - outer.left + horizontal * after.width - view.clientWidth / 2;
    if (draft) center(vertical);
    else currentCenter();
  }

  function updateActions() {
    byId("open").disabled = busy;
    byId("open-options").disabled = busy;
    closeChooser.disabled = busy;
    byId("save").disabled = busy || exporting || !selected || Boolean(draft);
    stitchPalette.disabled = stitchTool.disabled = byId("statistics").disabled = busy;
    stitchCount.disabled = busy || !selectedSymbols;
    updateHomeActions();
    syncStitchHistory();
  }

  function render() {
    const data = draft || selected;
    const calibrating = Boolean(draft && setupStep < reviewStep);
    byId("empty").hidden = Boolean(data);
    reader.hidden = !data;
    setup.hidden = !draft;
    byId("footer").hidden = !data;
    byId("row-actions").hidden = !selected || Boolean(draft);
    byId("statistics").hidden = !selected || Boolean(draft);
    fullscreen.hidden = Boolean(draft);
    stitchCount.hidden = byId("modes").hidden = byId("progress").hidden = !selected || Boolean(draft);
    stitchCount.title = selectedSymbols ? stitchCountLabel : `${stitchCountLabel} доступен для схем с обозначениями из редактора или JSON`;
    stitchCount.setAttribute("aria-pressed", String(countStitches && Boolean(selectedSymbols)));
    stitchCountTip.hidden = true;
    gridHandles.hidden = !calibrating;
    reader.toggleAttribute("data-calibrating", calibrating);
    for (const [step, handle] of cornerHandles.entries()) handle.hidden = step !== setupStep;
    const fitLabel = draft ? "Вписать картинку целиком" : "Вписать схему по ширине";
    byId("fit").title = fitLabel;
    byId("fit").setAttribute("aria-label", fitLabel);
    updateActions();
    byId("title").textContent = draft ? "Настройка картинки" : data?.name ?? "Вязание";
    paintStitches(draft ? null : selected);
    if (!data) return;
    image.alt = `Схема вязания «${data.name}»`;
    const band = byId("active-band");
    if (draft) {
      byId("setup-step").textContent = setupTitles[setupStep];
      byId("setup-settings").hidden = calibrating;
      for (const input of setup.querySelectorAll("input, select")) input.disabled = calibrating;
      byId("setup-next").hidden = !calibrating;
      byId("setup-back").hidden = setupStep === 0;
      byId("save-setup").hidden = calibrating;
      byId("save-setup").textContent = draft.id ? "Сохранить настройки" : "Подтвердить и начать";
      updateSetupStatus();
      paintGridFrame();
      band.hidden = true;
      byId("shade-top").hidden = byId("shade-bottom").hidden = true;
    } else {
      gridFrame.hidden = true;
      band.style.left = `${(data.left ?? 0) * 100}%`;
      band.style.right = `${(1 - (data.right ?? 1)) * 100}%`;
      const position = knittingPosition(data);
      const atEnd = position >= data.rows;
      const focus = data.mode === "focus";
      const { current } = followBands(data);
      paintBand(band, atEnd ? 0 : current[0], atEnd ? 0 : current[1]);
      paintBand(byId("shade-top"), 0, focus && !atEnd ? current[0] : 0);
      paintBand(byId("shade-bottom"), focus && !atEnd ? current[1] : 1, 1);
      byId("overview").setAttribute("aria-pressed", String(!focus));
      byId("focus").setAttribute("aria-pressed", String(focus));
      const hasUnmarked = atEnd && Object.values(data.stitchEdits ?? {}).some((row) => Object.values(row).includes(false));
      byId("current").textContent = !atEnd ? `Ряд ${rowNumber(data, position)}`
        : data.done < data.rows ? "Есть непровязанные ряды" : hasUnmarked ? "Есть непровязанные петли" : "Схема провязана";
      byId("count").textContent = `${data.done} / ${data.rows}`;
      byId("count").setAttribute("aria-label", `Пройдено рядов: ${data.done} из ${data.rows}`);
      next.disabled = atEnd;
      undo.disabled = position === 0;
    }
    sizePaper();
  }

  function showSession(session, info, history, symbols) {
    finishCornerDrag();
    cancelGridCheck();
    cancelStitchDrag();
    if (draft) zoom = 1;
    selected = session;
    selectedSymbols = symbols ?? null;
    draft = null;
    if (info !== imageInfo) showImage(info);
    sessionMarkHistory.set(session.id, history);
    marks.setProject(selected, history);
    setStitchTool(Boolean(selected.cols));
    render();
    currentCenter();
  }

  const chartSourceId = (chart) => sourceId("chart", new TextEncoder().encode(JSON.stringify(serializeChart(chart))));

  async function readStitchSymbols(session) {
    if (session.kind !== "chart") return null;
    if (session.temporary) return temporarySymbols.get(session.id);
    if (selected?.id === session.id && selectedSymbols) return selectedSymbols;
    const saved = await storage.read(symbolsKey(session.id));
    if (saved) return saved;
    // Earlier versions saved the rendered PNG. Recover symbols when the exact editor project still exists.
    const original = await findEditorChart(session.name, async (chart) => await chartSourceId(chart) === session.id);
    return original && chartStitchSymbols(original, emptyCellSymbol);
  }

  async function loadSession(session, chartGrid, suppliedSymbols) {
    const [blob, history, symbols] = await Promise.all([
      sessionImages.get(session.id) ?? (storage.supportsBlobs && storage.read(imageKey(session.id))),
      sessionMarkHistory.get(session.id) ?? (!session.temporary && storage.read(marksKey(session.id))),
      suppliedSymbols ?? readStitchSymbols(session).catch(() => null),
    ]);
    if (!(blob instanceof Blob)) throw new Error("Картинка этой схемы недоступна. Загрузите её ещё раз.");
    const info = await decode(blob);
    if (chartGrid) session = { ...session, ...chartGrid };
    else if (session.kind === "chart" && !session.cols) {
      // The original editor exports used square cells and saved the exact bounds of the grid.
      const gridWidth = ((session.right ?? 1) - (session.left ?? 0)) * info.width;
      const gridHeight = (session.bottom - session.top) * info.height;
      session = { ...session, cols: clamp(Math.round(session.rows * gridWidth / gridHeight), 1, 500) };
    }
    sessions = sessions.map((saved) => saved.id === session.id ? session : saved);
    showSession(session, info, history, symbols);
  }

  async function openSaved(session, chartGrid, symbols) {
    await loadSession(session, chartGrid, symbols);
    chooser.close();
    if (session.temporary && symbols) temporarySymbols.set(session.id, symbols);
    await saveIndex(!chartGrid, symbols);
  }

  async function deleteSaved(session) {
    const remaining = sessions.filter(({ id }) => id !== session.id);
    const isActive = selected?.id === session.id;
    if (!session.temporary) {
      await queue;
      await storage.update(indexKey, (previous) => ({
        value: {
          sessions: (previous?.sessions ?? []).filter(({ id }) => id !== session.id),
          active: previous?.active === session.id ? null : previous?.active,
        },
        removals: [imageKey(session.id), marksKey(session.id), symbolsKey(session.id)],
      }));
    }
    sessions = remaining;
    sessionImages.delete(session.id);
    sessionMarkHistory.delete(session.id);
    temporarySymbols.delete(session.id);
    if (isActive) {
      setStitchTool(false);
      selected = null;
      selectedSymbols = null;
      marks.setProject(null);
      if (!draft || draft.id === session.id) clearImage();
    }
    render();
    renderProjects();
  }

  function clearImage() {
    finishCornerDrag();
    cancelGridCheck();
    if (imageInfo) URL.revokeObjectURL(imageInfo.url);
    imageInfo = draft = null;
    image.removeAttribute("src");
  }

  async function task(action, failure, errorTarget) {
    if (busy) return;
    busy = true;
    updateActions();
    notice();
    if (errorTarget) errorTarget.textContent = "";
    try {
      await action();
    } catch (error) {
      const message = failure || error.message || "Не удалось открыть схему.";
      if (errorTarget) errorTarget.textContent = message;
      else notice(message);
    } finally {
      busy = false;
      updateActions();
    }
  }

  async function register(session, blob, info, symbols) {
    let matchingSession;
    try {
      if (!storage.supportsBlobs) throw new Error();
      await queue;
      await storage.update(indexKey, (previous) => {
        const saved = previous?.sessions ?? [];
        matchingSession = saved.find(({ id }) => id === session.id);
        if (matchingSession) return { value: { sessions: saved, active: session.id } };
        return {
          value: { sessions: [...saved, session], active: session.id },
          writes: [[imageKey(session.id), blob], ...(symbols ? [[symbolsKey(session.id), symbols]] : [])],
        };
      });
    } catch {
      matchingSession = null;
      sessionImages.set(session.id, blob);
      if (symbols) temporarySymbols.set(session.id, symbols);
      session.temporary = true;
      notice("Браузер не смог сохранить схему. Она доступна до перезагрузки страницы.");
    }
    if (matchingSession) {
      if (info !== imageInfo) URL.revokeObjectURL(info.url);
      sessions.push(matchingSession);
      const chartGrid = session.kind === "chart" && !matchingSession.emptyStitches
        ? { cols: session.cols, emptyStitches: session.emptyStitches } : undefined;
      return openSaved(matchingSession, chartGrid, symbols);
    }
    sessions.push(session);
    showSession(session, info, undefined, symbols);
    chooser.close();
  }

  function update(changes, recenter = false) {
    const nextState = { ...selected, ...changes };
    sessions = sessions.map((session) => session.id === nextState.id ? nextState : session);
    selected = nextState;
    render();
    if (recenter) currentCenter();
    return saveIndex();
  }

  function move(delta) {
    if (!selected || draft || busy) return;
    const changes = moveKnittingRow(selected, delta);
    if (!changes) return;
    const focused = document.activeElement;
    cancelStitchDrag();
    update(changes, true);
    if (focused === next && next.disabled) undo.focus({ preventScroll: true });
    if (focused === undo && undo.disabled) next.focus({ preventScroll: true });
  }

  function showSetupStep(step) {
    finishCornerDrag();
    cancelGridCheck();
    setupStep = step;
    zoom = step === reviewStep ? 1 : cornerZoom;
    render();
    currentCenter();
    if (step === reviewStep) suggestGridSize();
    if (!page.hidden) (cornerHandles[step] ?? byId("setup-step")).focus({ preventScroll: true });
  }

  function startSetup(data, step = 0) {
    chooser.close();
    finishCornerDrag();
    cancelGridCheck();
    editedGridSizes.clear();
    setStitchTool(false);
    draft = { left: 0, right: 1, ...data };
    suggestedNumbering = null;
    marks.setProject(null);
    rowsInput.value = data.rows ?? "";
    colsInput.value = data.cols ?? "";
    byId("direction").value = data.direction;
    showSetupStep(step);
  }

  function releaseLock() {
    if (lock) lock.release().catch(() => {});
    lock = null;
  }

  async function refreshLock() {
    const wantsLock = () => awake.getAttribute("aria-pressed") === "true" && !page.hidden && document.visibilityState === "visible";
    if (!wantsLock()) {
      releaseLock();
      return;
    }
    if (lock || requestingLock) return;
    requestingLock = true;
    try {
      const acquired = await navigator.wakeLock.request("screen");
      lock = acquired;
      acquired.addEventListener("release", () => { if (lock === acquired) lock = null; });
      if (!wantsLock()) releaseLock();
    } catch {
      awake.setAttribute("aria-pressed", "false");
      notice("Браузер не смог удержать экран включённым.");
    } finally {
      requestingLock = false;
    }
  }

  function syncFullscreen() {
    const expanded = document.fullscreenElement === reader || reader.hasAttribute("data-expanded");
    const label = expanded ? "Выйти из полноэкранного режима" : "Полноэкранный режим";
    fullscreen.setAttribute("aria-pressed", String(expanded));
    fullscreen.setAttribute("aria-label", label);
    fullscreen.title = label;
    fullscreen.firstElementChild.innerHTML = icon(expanded ? "exit-fullscreen" : "fullscreen");
    sizePaper();
    if (selected) currentCenter();
  }

  function exitExpanded() {
    reader.removeAttribute("data-expanded");
    syncFullscreen();
  }

  async function refreshPage() {
    if (active === !page.hidden) return;
    active = !page.hidden;
    if (!active) {
      stitchCountTip.hidden = true;
      finishCornerDrag(true);
      marks.setTool(null);
      setStitchTool(false);
      if (document.fullscreenElement === reader) document.exitFullscreen().catch(() => {});
      if (reader.hasAttribute("data-expanded")) exitExpanded();
      releaseLock();
      return;
    }
    setStitchTool(Boolean(selected?.cols && !draft));
    render();
    currentCenter();
    byId("title").focus({ preventScroll: true });
    refreshLock();
    if (loaded || busy) return;
    loaded = true;
    await task(async () => {
      const saved = await initialized;
      if (selected || page.hidden) return;
      const last = saved?.active === null ? null : sessions.find(({ id }) => id === saved?.active) ?? sessions.at(-1);
      if (last) await loadSession(last);
    });
  }

  window.addEventListener("hashchange", () => {
    if (!home.hidden) {
      homeError.textContent = "";
      renderHomeProjects();
    }
    refreshPage();
  });
  image.addEventListener("load", () => {
    sizePaper();
    currentCenter();
  });
  new ResizeObserver(() => {
    sizePaper();
    if (draft && setupStep < reviewStep) currentCenter();
  }).observe(view);
  if (navigator.wakeLock) {
    awake.hidden = false;
    awake.addEventListener("click", () => {
      awake.setAttribute("aria-pressed", String(awake.getAttribute("aria-pressed") !== "true"));
      refreshLock();
    });
    document.addEventListener("visibilitychange", refreshLock);
  }

  byId("open").addEventListener("click", () => {
    renderProjects();
    chooser.showModal();
  });
  chooser.addEventListener("close", () => {
    if (!page.hidden && !draft && byId("open").disabled) view.focus({ preventScroll: true });
  });
  chooser.addEventListener("cancel", (event) => {
    if (busy) event.preventDefault();
  });

  async function openChart(chart) {
    const id = await chartSourceId(chart);
    const existing = sessions.find((session) => session.id === id);
    const symbols = chartStitchSymbols(chart, emptyCellSymbol);
    if (existing?.emptyStitches) return openSaved(existing, undefined, symbols);
    const chartGrid = chartStitchGrid(chart, emptyCellSymbol);
    if (existing) return openSaved(existing, chartGrid, symbols);
    let bounds;
    const canvas = await exportCanvas(chart, (value) => { bounds = value; });
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob || !bounds) throw new Error("Не удалось подготовить схему.");
    return register({
      id, kind: "chart", name: chart.title, rows: chart.rows, direction: "up",
      step: chart.oddRows ? 2 : 1, ...bounds, ...chartGrid, done: 0, mode: "overview",
    }, blob, await decode(blob), symbols);
  }

  byId("from-chart").addEventListener("click", () => task(() => openChart(getChart())));

  function onFile(button, input, load) {
    byId(button).addEventListener("click", () => byId(input).click());
    byId(input).addEventListener("change", (event) => {
      const file = event.target.files[0];
      event.target.value = "";
      if (file) task(() => load(file));
    });
  }

  onFile("upload-json", "file-json", async (file) => {
    if (file.size > 64000000) throw new Error("Файл проекта слишком большой.");
    let data;
    try { data = JSON.parse(await file.text()); }
    catch { throw new Error("Не удалось прочитать файл JSON."); }
    await openChart(loadChart(data));
  });

  onFile("upload", "file", async (file) => {
    if (file.size > maxFileSize) throw new Error("Картинка слишком большая. Выберите файл до 25 МБ.");
    if (!/\.(png|jpe?g|webp|avif)$/i.test(file.name) && !/^image\/(png|jpeg|webp|avif)$/.test(file.type)) {
      throw new Error("Выберите картинку PNG, JPG, WebP или AVIF.");
    }
    const id = await sourceId("image", await file.arrayBuffer());
    const existing = sessions.find((session) => session.id === id);
    if (existing) return openSaved(existing);
    const info = await decode(file);
    notice("Распознаём сетку…");
    const grid = await recognizeGrid(info.source).catch(() => null);
    notice();
    showImage(info);
    startSetup({
      newId: id, blob: file, kind: "image", name: file.name.replace(/\.[^.]+$/, "") || "Картинка",
      direction: "up", step: 1, top: 0, bottom: 1, left: 0, right: 1, done: 0, mode: "overview",
      ...grid,
    });
  });

  byId("align").addEventListener("click", () => startSetup(selected));
  for (const [dimension, input] of Object.entries(gridSizeInputs)) {
    input.addEventListener("input", () => {
      editedGridSizes.add(dimension);
      paintGridGuides();
      updateSetupStatus();
    });
  }
  gridHandles.addEventListener("pointerdown", (event) => {
    const handle = event.target.closest("[data-corner]");
    if (!handle || !draft || setupStep === reviewStep || cornerDrag || event.button !== 0) return;
    const [vertical, horizontal] = handle.dataset.corner.split(" ");
    const rect = paper.getBoundingClientRect();
    const startX = draft[horizontal] ?? (horizontal === "left" ? 0 : 1);
    const startY = draft[vertical];
    cornerDrag = {
      handle, pointer: event.pointerId, vertical, horizontal, startX, startY,
      offsetX: startX - (event.clientX - rect.left) / rect.width,
      offsetY: startY - (event.clientY - rect.top) / rect.height,
    };
    handle.setPointerCapture(event.pointerId);
    handle.setAttribute("data-dragging", "");
    handle.focus({ preventScroll: true });
    event.preventDefault();
  });

  function dragCorner(event) {
    const { vertical, horizontal, offsetX, offsetY } = cornerDrag;
    const rect = paper.getBoundingClientRect();
    moveCorner(vertical, horizontal,
      (event.clientX - rect.left) / rect.width + offsetX,
      (event.clientY - rect.top) / rect.height + offsetY);
  }

  gridHandles.addEventListener("pointermove", (event) => {
    if (cornerDrag?.pointer === event.pointerId) dragCorner(event);
  });
  gridHandles.addEventListener("pointerup", (event) => {
    if (cornerDrag?.pointer !== event.pointerId) return;
    dragCorner(event);
    finishCornerDrag();
  });
  for (const type of ["pointercancel", "lostpointercapture"]) {
    gridHandles.addEventListener(type, (event) => {
      if (cornerDrag?.pointer === event.pointerId) finishCornerDrag(true);
    });
  }
  gridHandles.addEventListener("keydown", (event) => {
    const handle = event.target.closest("[data-corner]");
    if (!handle || !draft || setupStep === reviewStep) return;
    if (cornerDrag) {
      if (event.key === "Escape") finishCornerDrag(true);
      return;
    }
    const step = event.shiftKey ? 10 : 1;
    const dx = { ArrowLeft: -step, ArrowRight: step }[event.key] ?? 0;
    const dy = { ArrowUp: -step, ArrowDown: step }[event.key] ?? 0;
    if (!dx && !dy) return;
    event.preventDefault();
    const [vertical, horizontal] = handle.dataset.corner.split(" ");
    const x = draft[horizontal] ?? (horizontal === "left" ? 0 : 1);
    const y = draft[vertical];
    moveCorner(vertical, horizontal, x + dx / imageInfo.width, y + dy / imageInfo.height);
  });

  byId("setup-next").addEventListener("click", () => showSetupStep(setupStep + 1));
  byId("setup-back").addEventListener("click", () => showSetupStep(setupStep - 1));
  paper.addEventListener("click", (event) => {
    if (!draft || setupStep === reviewStep || event.target.closest("[data-corner]")) return;
    const rect = paper.getBoundingClientRect();
    const x = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const y = clamp((event.clientY - rect.top) / rect.height, 0, 1);
    const handle = cornerHandles[setupStep];
    const [vertical, horizontal] = handle.dataset.corner.split(" ");
    moveCorner(vertical, horizontal, x, y);
    handle.focus({ preventScroll: true });
  });
  byId("cancel-setup").addEventListener("click", () => task(async () => {
    if (selected) await loadSession(selected);
    else {
      clearImage();
      render();
    }
  }));
  setup.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!draft || setupStep !== reviewStep || gridCheck) return;
    task(async () => {
      const { id, newId, blob, ...data } = draft;
      data.rows = rowsInput.valueAsNumber;
      data.cols = colsInput.valueAsNumber;
      data.direction = byId("direction").value;
      if (suggestedNumbering?.count === data.rows) {
        const { first, last, step } = suggestedNumbering;
        data.rowStart = data.direction === "down" ? first : last;
        data.step = data.direction === "down" ? step : -step;
      } else if (data.rowStart != null && draft.rows === data.rows) {
        if (draft.direction !== data.direction) {
          data.rowStart = rowNumber(draft, draft.rows - 1);
          data.step = -draft.step;
        }
      } else {
        data.rowStart = undefined;
        data.step = 1;
      }
      data.completedRows = resizeCompletedRows(data.completedRows, data.rows);
      data.done = data.completedRows ? Object.keys(data.completedRows).length : Math.min(data.done, data.rows);
      if (data.position != null) {
        const row = Math.min(rowAtPosition(draft, data.position), data.rows - 1);
        data.position = data.position >= draft.rows ? data.rows : rowAtPosition(data, row);
      }
      if (id) {
        data.stitchEdits = resizeStitchEdits(data.stitchEdits, data.rows, data.cols);
        data.stitchHistory = resizeStitchHistory(data.stitchHistory, data.rows, data.cols);
        draft = null;
        zoom = 1;
        marks.setProject({ id, ...data }, sessionMarkHistory.get(id));
        setStitchTool(true);
        await update(data, true);
      } else {
        await register({ id: newId, ...data }, blob, imageInfo);
      }
      if (!page.hidden) view.focus({ preventScroll: true });
    });
  });

  function requireStitchGrid() {
    if (!selected || draft || busy) return false;
    if (selected.cols) return true;
    startSetup(selected, reviewStep);
    editedGridSizes.add("rows");
    if (!page.hidden) colsInput.focus({ preventScroll: true });
    return false;
  }

  stitchTool.addEventListener("click", () => {
    if (requireStitchGrid()) setStitchTool(!paper.hasAttribute("data-stitching"));
  });
  renderStitchPalette();
  stitchPalette.addEventListener("click", () => {
    palette.open(stitchPaletteTitle, stitchPreferences, (value) => {
      stitchPreferences = value;
      renderStitchPalette();
      paintStitches(draft ? null : selected);
      enqueue(() => storage.write(stitchPreferencesKey, value), "Не удалось сохранить палитру отметок петель в браузере.");
    });
  });
  function moveStitchHistory(delta) {
    if (!selected || draft || busy || stitchDrag) return;
    const changes = stepStitchHistory(selected, delta);
    if (!changes) return;
    const focused = document.activeElement;
    update(changes);
    if (focused === stitchUndo && stitchUndo.disabled) stitchRedo.focus({ preventScroll: true });
    if (focused === stitchRedo && stitchRedo.disabled) stitchUndo.focus({ preventScroll: true });
  }
  stitchUndo.addEventListener("click", () => moveStitchHistory(-1));
  stitchRedo.addEventListener("click", () => moveStitchHistory(1));
  document.addEventListener("keydown", (event) => {
    if (page.hidden || stitchTools.hidden || event.defaultPrevented || !event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    const button = event.code === "KeyZ" ? stitchUndo : event.code === "KeyY" ? stitchRedo : null;
    if (!button || button.disabled || document.querySelector("dialog[open]")) return;
    if (event.target.isContentEditable || event.target.closest?.("input, select, textarea")) return;
    event.preventDefault();
    button.click();
  });
  byId("marks").addEventListener("click", () => setStitchTool(false));
  byId("statistics").addEventListener("click", () => {
    if (!requireStitchGrid()) return;
    const { total, worked } = stitchStats(selected);
    const share = total ? worked / total : 0;
    byId("total-stitches").textContent = numberFormat.format(total);
    byId("worked-stitches").textContent = numberFormat.format(worked);
    byId("worked-percent").textContent = percentFormat.format(share < 1 ? Math.min(share, .9999) : share);
    statistics.showModal();
  });

  function stitchPoint(event) {
    const rect = stitchLayer.getBoundingClientRect();
    return {
      row: Math.floor((event.clientY - rect.top) / rect.height * selected.rows),
      col: Math.floor((event.clientX - rect.left) / rect.width * selected.cols),
    };
  }

  stitchCount.addEventListener("click", () => {
    countStitches = !countStitches;
    stitchCount.setAttribute("aria-pressed", String(countStitches));
    stitchCountTip.hidden = true;
  });

  function showStitchCount(event) {
    let count = 0;
    if (countStitches && !stitchCount.disabled && !draft && event.pointerType !== "touch") {
      const { row, col } = stitchPoint(event);
      count = countMatchingStitches(selectedSymbols, row, col);
    }
    stitchCountTip.hidden = !count;
    if (!count) return;
    stitchCountTip.textContent = numberFormat.format(count);
    const { clientX: x, clientY: y } = event;
    const { clientWidth: width, clientHeight: height } = document.documentElement;
    const tipWidth = stitchCountTip.offsetWidth;
    const tipHeight = stitchCountTip.offsetHeight;
    stitchCountTip.style.left = `${x + 12 + tipWidth > width ? Math.max(0, x - tipWidth - 8) : x + 12}px`;
    stitchCountTip.style.top = `${y + 16 + tipHeight > height ? Math.max(0, y - tipHeight - 8) : y + 16}px`;
  }

  paper.addEventListener("pointerenter", showStitchCount);
  paper.addEventListener("pointermove", showStitchCount);
  paper.addEventListener("pointerleave", () => { stitchCountTip.hidden = true; });
  view.addEventListener("scroll", () => { stitchCountTip.hidden = true; });

  paper.addEventListener("pointerdown", (event) => {
    if (!paper.hasAttribute("data-stitching") || busy || stitchDrag || event.button !== 0) return;
    const { row, col } = stitchPoint(event);
    if (row < 0 || row >= selected.rows || col < 0 || col >= selected.cols) return;
    stitchDrag = { pointer: event.pointerId, row, start: col, end: col, mark: !stitchIsDone(selected, row, col) };
    paper.setPointerCapture(event.pointerId);
    view.focus({ preventScroll: true });
    event.preventDefault();
    paintStitchRow(stitchContext, selected, row, stitchDrag);
    syncStitchHistory();
  });
  paper.addEventListener("pointermove", (event) => {
    if (stitchDrag?.pointer !== event.pointerId) return;
    const end = clamp(stitchPoint(event).col, 0, selected.cols - 1);
    if (end === stitchDrag.end) return;
    stitchDrag.end = end;
    paintStitchRow(stitchContext, selected, stitchDrag.row, stitchDrag);
  });
  paper.addEventListener("pointerup", (event) => {
    if (stitchDrag?.pointer !== event.pointerId) return;
    stitchDrag.end = clamp(stitchPoint(event).col, 0, selected.cols - 1);
    const changes = editStitchRange(selected, stitchDrag);
    cancelStitchDrag();
    if (changes) update(changes);
  });
  for (const type of ["pointercancel", "lostpointercapture"]) {
    paper.addEventListener(type, (event) => {
      if (stitchDrag?.pointer === event.pointerId) cancelStitchDrag();
    });
  }

  byId("overview").addEventListener("click", () => update({ mode: "overview" }));
  byId("focus").addEventListener("click", () => update({ mode: "focus" }, true));
  byId("center").addEventListener("click", currentCenter);
  byId("zoom-out").addEventListener("click", () => setZoom(zoom / 1.5));
  byId("zoom-in").addEventListener("click", () => setZoom(zoom * 1.5));
  byId("fit").addEventListener("click", () => setZoom(1));
  next.addEventListener("click", () => move(1));
  undo.addEventListener("click", () => move(-1));
  view.addEventListener("keydown", (event) => {
    if (event.key !== " " || draft || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (!event.repeat) move(event.shiftKey ? -1 : 1);
  });

  const progressForm = byId("progress-form");
  const progressChoice = byId("progress-choice");
  function showProgressChoice(show) {
    progressForm.hidden = show;
    progressChoice.hidden = !show;
    byId("progress-title").textContent = show ? "Сохранить текущий прогресс?" : "Перейти к ряду";
    progress.setAttribute("aria-describedby", show ? "follow-progress-summary" : "follow-progress-range");
  }

  byId("set-progress").addEventListener("click", () => {
    const first = rowNumber(selected, 0);
    const last = rowNumber(selected, selected.rows - 1);
    progressInput.min = Math.min(first, last);
    progressInput.max = Math.max(first, last);
    progressInput.step = Math.abs(selected.step);
    progressInput.value = rowNumber(selected, Math.min(knittingPosition(selected), selected.rows - 1));
    byId("progress-range").textContent = `Ряды ${progressInput.min}–${progressInput.max} с шагом ${progressInput.step}.`;
    showProgressChoice(false);
    progress.showModal();
    progressInput.select();
  });

  const targetPosition = () => (progressInput.valueAsNumber - rowNumber(selected, 0)) / selected.step;
  progressForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const position = targetPosition();
    const delta = position - knittingPosition(selected);
    if (Math.abs(delta) >= 2) {
      const row = rowNumber(selected, position);
      byId("progress-summary").textContent = `При переходе к ряду ${row} можно оставить текущие отметки. При пересчёте провязанными станут только ряды ниже ряда ${row} на схеме.`;
      showProgressChoice(true);
      byId("progress-keep").focus();
      return;
    }
    progress.close();
    if (delta) move(delta);
    view.focus({ preventScroll: true });
  });
  byId("progress-back").addEventListener("click", () => {
    showProgressChoice(false);
    progressInput.select();
  });
  for (const [action, keep] of [["progress-keep", true], ["progress-reset", false]]) {
    byId(action).addEventListener("click", () => {
      const position = targetPosition();
      progress.close();
      cancelStitchDrag();
      update(jumpToKnittingRow(selected, position, keep), true);
      view.focus({ preventScroll: true });
    });
  }

  byId("save").addEventListener("click", async () => {
    exporting = true;
    updateActions();
    notice();
    const title = selected.name.replace(/[^\p{L}\p{N} _.-]/gu, "_").trim().replace(/^\.+|\.+$/g, "");
    try {
      const blob = await exportMarkedPng(imageInfo.source, marks.getStrokes());
      download(blob, `${title || "схема"}.png`);
    } catch {
      notice("Не удалось сохранить PNG. Попробуйте ещё раз.");
    } finally {
      exporting = false;
      updateActions();
    }
  });

  fullscreen.addEventListener("click", async () => {
    if (document.fullscreenElement === reader) {
      await document.exitFullscreen();
      return;
    }
    if (reader.hasAttribute("data-expanded")) {
      exitExpanded();
      return;
    }
    try {
      if (!reader.requestFullscreen) throw new Error();
      await reader.requestFullscreen();
    } catch {
      if (page.hidden) return;
      reader.setAttribute("data-expanded", "");
      syncFullscreen();
    }
  });
  document.addEventListener("fullscreenchange", syncFullscreen);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && reader.hasAttribute("data-expanded") && !reader.querySelector("dialog[open]")) {
      exitExpanded();
      fullscreen.focus();
    }
  });
  async function initialize() {
    const [saved, preferences, stitchColors] = await Promise.all([indexKey, preferencesKey, stitchPreferencesKey]
      .map((key) => Promise.resolve().then(() => storage.read(key)).catch(() => null)));
    marks.restore(preferences);
    if (stitchColors?.selected && Array.isArray(stitchColors.colors)) {
      stitchPreferences = stitchColors;
      renderStitchPalette();
    }
    sessions = Array.isArray(saved?.sessions) ? saved.sessions.filter((session) => !session.temporary) : [];
    renderHomeProjects();
    return saved;
  }

  const initialized = initialize();
  refreshPage();
}
