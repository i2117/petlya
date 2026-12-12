import { exportMarkedPng, initKnitMarks, initKnitPalette } from "./knit-marks.mjs?v=5";
import { recognizeGrid } from "./knit-grid.mjs?v=5";
import { recognizeGridNumbers } from "./knit-numbers.mjs?v=3";
import { orientedImageSize } from "./knit-image.mjs?v=1";
import {
  chartStitchGrid, chartStitchSymbols, completedRows, countMatchingStitches, countStitchChanges, editStitchRange, jumpToRow,
  paintStitchRow, resizeStitchEdits, resizeStitchHistory, rowIsDone, setRowsDone, stepStitchHistory, stitchIsDone, stitchStats,
} from "./knit-stitches.mjs?v=6";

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
const cornerZoom = 8;
const orientationStep = -1;
const cornerSteps = ["top left", "bottom right"];
const fullImageBounds = { top: 0, bottom: 1, left: 0, right: 1 };
const imageSessionId = ({ newId, turns }) => turns ? `${newId}-r${turns * 90}` : newId;
const projectDetail = (session) => `${completedRows(session)} / ${session.rows}${session.turns ? ` · ${session.turns * 90}°` : ""}`;
const byId = (name) => document.getElementById(`follow-${name}`);
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const numberFormat = new Intl.NumberFormat("ru");
const stitchPlural = new Intl.PluralRules("ru");
const stitchForms = { one: "петля", few: "петли", many: "петель", other: "петли" };
const percentFormat = new Intl.NumberFormat("ru", { style: "percent", maximumFractionDigits: 2 });

export function followBands({ top, bottom, rows, direction, done }) {
  const step = (bottom - top) / rows;
  const marker = direction === "down" ? top + done * step : bottom - done * step;
  return direction === "down"
    ? { done: [top, marker], current: [marker, marker + step] }
    : { done: [marker, bottom], current: [marker - step, marker] };
}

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
  const editGrid = byId("edit-grid");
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
  const cornerHandles = [...gridHandles.querySelectorAll("[data-corner]")];
  const confirmCorner = byId("confirm-corner");
  const previousSetup = byId("previous-setup");
  const pickCorner = byId("pick");
  const saveSetup = byId("save-setup");
  const rotateImage = byId("rotate-image");
  const useOrientation = byId("use-orientation");
  const progress = byId("progress-dialog");
  const progressInput = byId("progress-input");
  const progressForm = byId("progress-form");
  const progressChoice = byId("progress-choice");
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
  const strokeCount = byId("stroke-count");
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
  let setupStep = 0;
  let pick = false;
  let suggestedGrid = null;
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

  function saveIndex(session = selected, { activateOnly = false, symbols } = {}) {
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
    strokeCount.hidden = true;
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
      detail: projectDetail(session),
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
      detail: projectDetail(session),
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

  function showImage(info, turns = 0) {
    const { width, height } = orientedImageSize(info.source, turns);
    if (imageInfo?.url !== info.url) {
      if (imageInfo) URL.revokeObjectURL(imageInfo.url);
      image.width = info.source.naturalWidth;
      image.height = info.source.naturalHeight;
      image.src = info.url;
    }
    imageInfo = { ...info, width, height, turns };
    paper.style.aspectRatio = `${width} / ${height}`;
    image.style.width = `${info.source.naturalWidth / width * 100}%`;
    image.style.setProperty("--follow-rotation", `${turns * 90}deg`);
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
    const width = Math.max(1, Math.round(available * zoom));
    view.toggleAttribute("data-adjusting", Boolean(draft && cornerSteps[setupStep] && zoom > 1));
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
    const showRows = rowsInput.validity.valid && setupStep === 2 && (bottom - top) * height / rows >= 6;
    const showCols = colsInput.validity.valid && setupStep === 2 && (right - left) * width / cols >= 6;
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
    for (const [side, position] of Object.entries({ top, right, bottom, left })) {
      gridHandles.style.setProperty(`--grid-${side}`, `${position * 100}%`);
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
    confirmCorner.disabled = false;
    handle.removeAttribute("data-dragging");
    if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
    if (restore) moveCorner(vertical, horizontal, startX, startY);
  }

  function updateSetupStatus() {
    if (setupStep === orientationStep) {
      const angle = draft.turns * 90;
      byId("setup-tip").textContent = angle ? `Поворот по часовой стрелке на ${angle}°. Проверьте ориентацию схемы.`
        : "Проверьте ориентацию схемы. При необходимости поверните картинку.";
      return;
    }
    const tips = {
      edited: "Проверьте число рядов и петель в ряду. Чтобы рассмотреть номера, увеличьте масштаб.",
      incomplete: "Проверьте предложенные размеры и заполните пустые поля по схеме.",
      separated: "В рамке несколько сеток с промежутками. Обведите одну часть, чтобы оценить её размеры.",
      "missing-columns": "Укажите число петель в ряду, чтобы отмечать петли и видеть статистику.",
    };
    saveSetup.disabled = busy || Boolean(gridCheck);
    const corner = setupStep === 0 ? "Левый верхний угол" : "Правый нижний угол";
    const instruction = pick ? "Нажмите на этот угол сетки." : "Совместите маркер с углом сетки и подтвердите.";
    const sizingTip = gridCheck ? "Проверяем линии сетки и номера на полях…" : tips[draft.gridStatus];
    byId("setup-tip").textContent = setupStep < 2
      ? `Шаг ${setupStep + 1} из 3 · ${corner}. ${instruction}`
      : draft.id ? sizingTip : `Шаг 3 из 3 · ${sizingTip}`;
  }

  function cancelGridCheck() {
    clearTimeout(gridCheck?.timer);
    gridCheck = null;
  }

  function suggestGridSize(dimensions = ["rows", "cols"]) {
    cancelGridCheck();
    const { top, bottom, left, right } = draft;
    const frame = { top, bottom, left, right };
    const previousSizes = Object.entries(frame).every(([side, value]) => suggestedGrid?.[side] === value) ? suggestedGrid : null;
    const automatic = dimensions.filter((dimension) => !(draft.id && suggestedGrid?.[dimension]));
    const { source, turns } = imageInfo;
    const check = {
      timer: setTimeout(async () => {
        const sizes = await recognizeGrid(source, frame, turns).catch(() => null);
        if (gridCheck !== check) return;
        let numbered;
        if (!sizes?.separated && automatic.some((dimension) => !editedGridSizes.has(dimension))) {
          try {
            numbered = recognizeGridNumbers(source, frame, {
              rows: sizes?.rows ?? previousSizes?.rows,
              cols: sizes?.cols ?? previousSizes?.cols,
            }, turns);
          } catch {
            // Grid lines and manual entry are available if the margin cannot be read.
          }
        }
        for (const dimension of automatic) {
          if (editedGridSizes.has(dimension)) continue;
          const lines = sizes?.[dimension] ?? previousSizes?.[dimension];
          const labels = numbered?.[dimension];
          // Sparse repeat labels can describe a much coarser sequence than the cells.
          const estimate = labels && !(lines && labels < lines * .65) ? labels : lines;
          gridSizeInputs[dimension].value = sizes?.separated ? "" : estimate ?? "";
        }
        draft.gridStatus = sizes?.separated ? "separated"
          : Object.values(gridSizeInputs).every((input) => input.value) ? "edited" : "incomplete";
        gridCheck = null;
        paintGridGuides();
        updateSetupStatus();
      }, 180),
    };
    gridCheck = check;
    updateSetupStatus();
  }

  function center(y, x) {
    if (page.hidden || reader.hidden || !imageInfo) return;
    const outer = view.getBoundingClientRect();
    const rect = paper.getBoundingClientRect();
    view.scrollTop += rect.top - outer.top + y * rect.height - view.clientHeight / 2;
    if (x !== undefined) view.scrollLeft += rect.left - outer.left + x * rect.width - view.clientWidth / 2;
  }

  function currentCenter() {
    if (draft) {
      const corner = !pick && cornerSteps[setupStep];
      if (corner) {
        const [vertical, horizontal] = corner.split(" ");
        center(draft[vertical], draft[horizontal]);
      } else center(.5, .5);
      return;
    }
    const data = selected;
    if (!data) return;
    const { current } = followBands({ ...data, done: Math.min(data.done, data.rows - 1) });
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
    editGrid.disabled = busy;
    rotateImage.disabled = useOrientation.disabled = busy;
    saveSetup.disabled = busy || Boolean(gridCheck);
    byId("save").disabled = busy || exporting || !selected || Boolean(draft);
    stitchPalette.disabled = stitchTool.disabled = byId("statistics").disabled = busy;
    stitchCount.disabled = busy || !selectedSymbols;
    updateHomeActions();
    syncStitchHistory();
  }

  function render() {
    const data = draft || selected;
    byId("empty").hidden = Boolean(data);
    reader.hidden = !data;
    setup.hidden = !draft;
    editGrid.hidden = selected?.kind !== "image" || Boolean(draft);
    byId("footer").hidden = !data;
    byId("row-actions").hidden = !selected || Boolean(draft);
    byId("statistics").hidden = !selected || Boolean(draft);
    fullscreen.hidden = Boolean(draft);
    stitchCount.hidden = byId("modes").hidden = byId("progress").hidden = !selected || Boolean(draft);
    stitchCount.title = selectedSymbols ? stitchCountLabel : `${stitchCountLabel} доступен для схем с обозначениями из редактора или JSON`;
    stitchCount.setAttribute("aria-pressed", String(countStitches && Boolean(selectedSymbols)));
    stitchCountTip.hidden = true;
    const corner = draft && cornerSteps[setupStep];
    gridHandles.hidden = !corner || pick;
    for (const handle of cornerHandles) handle.hidden = handle.dataset.corner !== corner;
    paper.toggleAttribute("data-picking", Boolean(draft && pick));
    view.setAttribute("aria-label", draft ? "Предпросмотр схемы"
      : "Схема вязания. Пробел отмечает ряд, Shift и пробел возвращают на предыдущий ряд.");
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
      const orienting = setupStep === orientationStep;
      const sizing = setupStep === 2;
      rotateImage.hidden = useOrientation.hidden = !orienting;
      if (orienting) {
        const id = imageSessionId(draft);
        useOrientation.textContent = sessions.some((session) => session.id === id) ? "Продолжить вязание" : "Указать границы";
      }
      saveSetup.textContent = draft.id ? "Сохранить настройки" : "Подтвердить и начать";
      byId("setup-settings").hidden = saveSetup.hidden = !sizing;
      rowsInput.disabled = colsInput.disabled = !sizing;
      previousSetup.hidden = orienting || (setupStep === 0 && !draft.newId);
      previousSetup.textContent = sizing && draft.id ? "Изменить границы" : "Назад";
      confirmCorner.hidden = !corner;
      pickCorner.hidden = !corner;
      pickCorner.textContent = pick ? "Вернуться к углу" : "Выбрать на всей картинке";
      pickCorner.setAttribute("aria-pressed", String(pick));
      confirmCorner.disabled = pick || Boolean(cornerDrag);
      updateSetupStatus();
      if (orienting) gridFrame.hidden = true;
      else paintGridFrame();
      band.hidden = true;
      byId("shade-top").hidden = byId("shade-bottom").hidden = true;
    } else {
      gridFrame.hidden = true;
      band.style.left = `${(data.left ?? 0) * 100}%`;
      band.style.right = `${(1 - (data.right ?? 1)) * 100}%`;
      const completed = data.done >= data.rows;
      const focus = data.mode === "focus";
      const { current } = followBands(data);
      paintBand(band, completed ? 0 : current[0], completed ? 0 : current[1]);
      paintBand(byId("shade-top"), 0, focus && !completed ? current[0] : 0);
      paintBand(byId("shade-bottom"), focus && !completed ? current[1] : 1, 1);
      byId("overview").setAttribute("aria-pressed", String(!focus));
      byId("focus").setAttribute("aria-pressed", String(focus));
      const worked = completedRows(data);
      byId("current").textContent = !completed ? `Ряд ${1 + data.done * data.step}`
        : worked < data.rows ? "Есть непровязанные петли" : "Схема провязана";
      byId("count").textContent = `${worked} / ${data.rows}`;
      byId("count").setAttribute("aria-label", `Провязано рядов: ${worked} из ${data.rows}`);
      next.disabled = completed;
      undo.disabled = data.done === 0;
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
    pick = false;
    if (info !== imageInfo) showImage(info, session.turns);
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
    await saveIndex(selected, { activateOnly: !chartGrid, symbols });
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
    pick = false;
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
    const done = clamp(selected.done + delta, 0, selected.rows);
    if (done === selected.done) return;
    const focused = document.activeElement;
    cancelStitchDrag();
    update(setRowsDone(selected, done), true);
    if (focused === next && next.disabled) undo.focus({ preventScroll: true });
    if (focused === undo && undo.disabled) next.focus({ preventScroll: true });
  }

  function startSetup(data, gridStatus = "edited") {
    chooser.close();
    finishCornerDrag();
    cancelGridCheck();
    editedGridSizes.clear();
    setStitchTool(false);
    draft = { ...fullImageBounds, ...data, gridStatus };
    const { top, bottom, left, right, rows, cols } = draft;
    suggestedGrid = data.newId ? null : { top, bottom, left, right, rows, cols };
    marks.setProject(null);
    rowsInput.value = data.rows ?? "";
    colsInput.value = data.cols ?? "";
    byId("direction").value = data.direction;
    setSetupStep(data.newId ? orientationStep : 2);
    if (gridStatus === "missing-columns" && !page.hidden) colsInput.focus({ preventScroll: true });
  }

  function setSetupStep(step) {
    finishCornerDrag(true);
    cancelGridCheck();
    setupStep = step;
    pick = false;
    zoom = cornerSteps[step] ? cornerZoom : 1;
    render();
    currentCenter();
    const target = cornerHandles[step] ?? (step === orientationStep ? useOrientation : previousSetup);
    if (!page.hidden) (target.disabled ? view : target).focus({ preventScroll: true });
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
  new ResizeObserver(sizePaper).observe(view);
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
    showImage(await decode(file));
    startSetup({
      newId: id, blob: file, kind: "image", name: file.name.replace(/\.[^.]+$/, "") || "Картинка",
      direction: "up", step: 1, turns: 0, done: 0, mode: "overview",
    });
  });

  rotateImage.addEventListener("click", () => {
    if (!draft || setupStep !== orientationStep || busy) return;
    const turns = (draft.turns + 1) % 4;
    Object.assign(draft, fullImageBounds, { turns, rows: undefined, cols: undefined });
    suggestedGrid = null;
    editedGridSizes.clear();
    rowsInput.value = colsInput.value = "";
    showImage(imageInfo, turns);
    render();
    currentCenter();
  });
  useOrientation.addEventListener("click", () => task(async () => {
    if (!draft || setupStep !== orientationStep) return;
    const id = imageSessionId(draft);
    const existing = sessions.find((session) => session.id === id);
    if (existing) return openSaved(existing);
    if (!suggestedGrid) {
      notice("Распознаём сетку…");
      const grid = await recognizeGrid(imageInfo.source, undefined, imageInfo.turns).catch(() => null);
      suggestedGrid = grid ?? fullImageBounds;
      Object.assign(draft, suggestedGrid);
      rowsInput.value = draft.rows ?? "";
      colsInput.value = draft.cols ?? "";
      notice();
    }
    setSetupStep(0);
  }));

  function editSavedGrid() {
    if (selected?.kind === "image" && !draft && !busy) startSetup(selected);
  }

  editGrid.addEventListener("click", editSavedGrid);
  byId("align").addEventListener("click", editSavedGrid);
  for (const [dimension, input] of Object.entries(gridSizeInputs)) {
    input.addEventListener("input", () => {
      editedGridSizes.add(dimension);
      paintGridGuides();
    });
  }
  gridHandles.addEventListener("pointerdown", (event) => {
    const handle = event.target.closest("[data-corner]");
    if (!handle || !draft || handle.dataset.corner !== cornerSteps[setupStep] || pick || cornerDrag || event.button !== 0) return;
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
    confirmCorner.disabled = true;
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
    if (!handle || !draft || handle.dataset.corner !== cornerSteps[setupStep] || pick) return;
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
    handle.scrollIntoView({ block: "nearest", inline: "nearest" });
  });

  confirmCorner.addEventListener("click", () => {
    if (!draft || pick || cornerDrag || setupStep >= 2) return;
    setSetupStep(setupStep + 1);
    if (setupStep === 2) suggestGridSize();
  });
  previousSetup.addEventListener("click", () => setSetupStep(draft.id && setupStep === 2 ? 0 : setupStep - 1));
  pickCorner.addEventListener("click", () => {
    finishCornerDrag(true);
    pick = !pick;
    zoom = pick ? 1 : cornerZoom;
    render();
    currentCenter();
  });
  paper.addEventListener("click", (event) => {
    if (!draft || !pick) return;
    const rect = paper.getBoundingClientRect();
    const [vertical, horizontal] = cornerSteps[setupStep].split(" ");
    moveCorner(vertical, horizontal, (event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
    setSetupStep(setupStep);
  });
  byId("cancel-setup").addEventListener("click", () => task(async () => {
    if (selected && draft?.id === selected.id) {
      showSession(selected, imageInfo, sessionMarkHistory.get(selected.id), selectedSymbols);
      if (!page.hidden) view.focus({ preventScroll: true });
    } else if (selected) await loadSession(selected);
    else {
      clearImage();
      render();
    }
  }));
  setup.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!draft || setupStep !== 2 || gridCheck) return;
    task(async () => {
      const { id, newId, blob, gridStatus, ...data } = draft;
      data.rows = rowsInput.valueAsNumber;
      data.cols = colsInput.valueAsNumber;
      data.direction = byId("direction").value;
      data.done = Math.min(data.done, data.rows);
      if (id) {
        // Keep numbered rows anchored to the edge where knitting started.
        const rowOffset = selected.direction === "up" ? data.rows - selected.rows : 0;
        if (selected.workedRows || data.direction !== selected.direction) {
          data.workedRows = Array.from({ length: data.rows }, (_, row) => {
            const previous = row - rowOffset;
            return previous >= 0 && previous < selected.rows && rowIsDone(selected, previous);
          });
        }
        data.stitchEdits = resizeStitchEdits(data.stitchEdits, data.rows, data.cols, rowOffset);
        data.stitchHistory = resizeStitchHistory(data.stitchHistory, data.rows, data.cols, rowOffset);
        const session = { id, ...data };
        await saveIndex(session);
        sessions = sessions.map((saved) => saved.id === id ? session : saved);
        showSession(session, imageInfo, sessionMarkHistory.get(id), selectedSymbols);
      } else {
        await register({ id: imageSessionId({ newId, turns: data.turns }), ...data }, blob, imageInfo);
      }
      if (!page.hidden) view.focus({ preventScroll: true });
    });
  });

  function requireStitchGrid() {
    if (!selected || draft || busy) return false;
    if (selected.cols) return true;
    startSetup(selected, "missing-columns");
    suggestGridSize(["cols"]);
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
    strokeCount.hidden = true;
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
    if (stitchDrag) return;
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

  function showStrokeCount(range) {
    const count = countStitchChanges(selected, range);
    const stitches = `${numberFormat.format(count)} ${stitchForms[stitchPlural.select(count)]}`;
    const text = range.mark ? `${stitches} за мазок` : `Снятие отметок · ${stitches}`;
    if (strokeCount.textContent !== text) strokeCount.textContent = text;
    strokeCount.hidden = false;
  }

  paper.addEventListener("pointerdown", (event) => {
    if (!paper.hasAttribute("data-stitching") || busy || stitchDrag || event.button !== 0) return;
    const { row, col } = stitchPoint(event);
    if (row < 0 || row >= selected.rows || col < 0 || col >= selected.cols) return;
    stitchDrag = { pointer: event.pointerId, row, start: col, end: col, mark: !stitchIsDone(selected, row, col) };
    paper.setPointerCapture(event.pointerId);
    view.focus({ preventScroll: true });
    event.preventDefault();
    stitchCountTip.hidden = true;
    showStrokeCount(stitchDrag);
    paintStitchRow(stitchContext, selected, row, stitchDrag);
    syncStitchHistory();
  });
  paper.addEventListener("pointermove", (event) => {
    if (stitchDrag?.pointer !== event.pointerId) return;
    const end = clamp(stitchPoint(event).col, 0, selected.cols - 1);
    if (end === stitchDrag.end) return;
    stitchDrag.end = end;
    showStrokeCount(stitchDrag);
    paintStitchRow(stitchContext, selected, stitchDrag.row, stitchDrag);
  });
  paper.addEventListener("pointerup", (event) => {
    if (stitchDrag?.pointer !== event.pointerId) return;
    const range = stitchDrag;
    range.end = clamp(stitchPoint(event).col, 0, selected.cols - 1);
    const changes = editStitchRange(selected, range);
    cancelStitchDrag();
    showStrokeCount(range);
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

  byId("set-progress").addEventListener("click", () => {
    progressForm.hidden = false;
    progressChoice.hidden = true;
    progressInput.max = 1 + (selected.rows - 1) * selected.step;
    progressInput.step = selected.step;
    progressInput.value = Math.min(1 + selected.done * selected.step, Number(progressInput.max));
    progress.showModal();
    progressInput.select();
  });
  function goToRow(preserveProgress) {
    const position = (progressInput.valueAsNumber - 1) / selected.step;
    const delta = position - selected.done;
    progress.close();
    cancelStitchDrag();
    if (Math.abs(delta) > 1) update(jumpToRow(selected, position, preserveProgress), true);
    else if (delta) move(delta);
    (next.disabled ? undo : next).focus({ preventScroll: true });
  }
  progressForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const row = progressInput.valueAsNumber;
    if (Math.abs((row - 1) / selected.step - selected.done) <= 1) {
      goToRow(true);
      return;
    }
    progressForm.hidden = true;
    progressChoice.hidden = false;
    byId("progress-question").textContent = `Сохранить текущие отметки при переходе к ряду ${row}? Действие «Отметить ряды ниже» заменит текущий прогресс.`;
    byId("keep-progress").focus();
  });
  byId("keep-progress").addEventListener("click", () => goToRow(true));
  byId("reset-progress").addEventListener("click", () => goToRow(false));

  byId("save").addEventListener("click", async () => {
    exporting = true;
    updateActions();
    notice();
    const title = selected.name.replace(/[^\p{L}\p{N} _.-]/gu, "_").trim().replace(/^\.+|\.+$/g, "");
    try {
      const blob = await exportMarkedPng(imageInfo.source, marks.getStrokes(), imageInfo.turns);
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
