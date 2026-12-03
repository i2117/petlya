"use strict";

(() => {
  const M = ChartModel;
  const D = ChartDrawing;
  const byId = (id) => document.getElementById(id);
  const storageKey = "petlya.chart.v1";
  const colors = [
    [null, "Без заливки"], ["#eae1fa", "Лавандовый"], ["#c7b3ed", "Сиреневый"], ["#7752bd", "Фиолетовый"], ["#36274f", "Чернильный"],
    ["#f1c9d9", "Розовый"], ["#edb19b", "Персиковый"], ["#f5dca1", "Медовый"], ["#c4dfcc", "Шалфейный"], ["#afcfe8", "Голубой"],
  ];
  const hints = {
    brush: "Выберите символ или цвет и проведите по клеткам.",
    erase: "Проведите по клеткам, которые нужно очистить.",
    select: "Проведите от одного угла участка до другого.",
    repeat: "Проведите от одного угла раппорта до другого.",
    pan: "Перетащите схему, чтобы увидеть другие клетки.",
    sample: "Нажмите на клетку, чтобы взять её цвет.",
    paste: "Укажите левую верхнюю клетку для вставки.",
  };
  const canvas = byId("chart");
  const scroller = byId("board-scroll");
  const ctx = canvas.getContext("2d");
  const base = document.createElement("canvas");
  const baseCtx = base.getContext("2d");
  const projectName = byId("project-name");
  const undo = [];
  const redo = [];
  let chart = readSaved();
  let mode = "brush";
  let category = "basic";
  let symbol = "knit";
  let color = null;
  let applySymbol = true;
  let applyColor = false;
  let zoom = 100;
  let layout;
  let scale = 1;
  let baseDirty = true;
  let frame = 0;
  let hover = null;
  let cursor = { row: 0, col: 0 };
  let keyboard = false;
  let selection = null;
  let selectionStart = null;
  let block = null;
  let mirrorX = false;
  let mirrorY = false;
  let gesture = null;
  let toastTimer;

  function readSaved() {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) return M.loadChart(JSON.parse(saved));
    } catch {
      return M.sampleChart();
    }
    return M.sampleChart();
  }

  function save() {
    const status = byId("save-status");
    try {
      localStorage.setItem(storageKey, JSON.stringify(chart));
      status.removeAttribute("data-error");
      byId("save-message").textContent = "Сохранено на устройстве";
    } catch {
      status.setAttribute("data-error", "");
      byId("save-message").textContent = "Сохраните проект в JSON";
    }
  }

  function notify(message) {
    const toast = byId("toast");
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 2850);
  }

  function nameWidth() {
    const measure = document.createElement("span");
    measure.style.cssText = "position:absolute;visibility:hidden;white-space:pre;";
    const style = getComputedStyle(projectName);
    measure.style.font = style.font;
    measure.style.letterSpacing = style.letterSpacing;
    measure.textContent = projectName.value || "Новая схема";
    document.body.append(measure);
    projectName.style.width = `${Math.ceil(measure.getBoundingClientRect().width) + 13}px`;
    measure.remove();
  }

  function renderSymbols() {
    const palette = byId("symbol-palette");
    palette.dataset.category = category;
    const choices = M.symbolList.filter((item) => Boolean(item.width) === (category === "cables"));
    palette.replaceChildren(...choices.map((item) => {
      const button = document.createElement("button");
      button.className = "symbol-button";
      button.type = "button";
      button.dataset.symbol = item.id;
      button.title = item.label;
      button.setAttribute("aria-label", item.label);
      button.append(D.symbolCanvas(item.id, item.width ? 46 : 27, 25));
      return button;
    }));
    for (const tab of byId("symbol-tabs").children) {
      tab.setAttribute("aria-pressed", String(tab.dataset.category === category));
    }
    updateSymbolCaption();
  }

  function updateSymbolCaption() {
    for (const button of byId("symbol-palette").children) {
      button.setAttribute("aria-pressed", String(button.dataset.symbol === symbol));
    }
    byId("symbol-caption").textContent = M.symbols[symbol].label;
  }

  function renderColors() {
    byId("colors").replaceChildren(...colors.map(([value, label]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = value ? "swatch" : "swatch clear";
      button.dataset.color = value ?? "";
      button.title = label;
      button.setAttribute("aria-label", label);
      if (value) button.style.setProperty("--swatch", value);
      return button;
    }));
    updateColor();
  }

  function updateColor() {
    for (const button of byId("colors").children) {
      button.setAttribute("aria-pressed", String((button.dataset.color || null) === color));
    }
    const predefined = colors.find(([value]) => value === color);
    const custom = byId("custom-color").parentElement;
    custom.toggleAttribute("data-active", !predefined);
    custom.style.setProperty("--custom", !predefined ? color : "#f8f5fc");
    if (color) byId("custom-color").value = color;
    byId("color-value").textContent = predefined?.[1] ?? color.toUpperCase();
  }

  function renderLegend() {
    const items = M.legend(chart).map((symbol) => {
      const li = document.createElement("li");
      li.append(D.symbolCanvas(symbol.id, 26, 24), symbol.label);
      return li;
    });
    if (chart.showRepeat && chart.repeat) {
      const li = document.createElement("li");
      const marker = document.createElement("span");
      marker.className = "legend-marker";
      marker.innerHTML = D.icon("repeat");
      li.append(marker, "Раппорт");
      items.push(li);
    }
    if (!items.length) {
      const empty = document.createElement("li");
      empty.className = "empty";
      empty.textContent = "Здесь появятся обозначения из схемы.";
      items.push(empty);
    }
    byId("legend").replaceChildren(...items);
  }

  function updateTools() {
    for (const button of document.querySelectorAll("[data-mode].tool")) {
      button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    }
    byId("eyedropper").setAttribute("aria-pressed", String(mode === "sample"));
    byId("apply-symbol").checked = applySymbol;
    byId("apply-color").checked = applyColor;
    byId("undo").disabled = !undo.length;
    byId("redo").disabled = !redo.length;
    byId("zoom-reset").textContent = `${zoom}%`;
    byId("zoom-out").disabled = zoom <= 40;
    byId("zoom-in").disabled = zoom >= 200;
    byId("copy").disabled = !selection;
    byId("paste").disabled = !block || mode === "paste";
    byId("delete-selection").disabled = !selection;
    byId("mirror-horizontal").disabled = !block;
    byId("mirror-vertical").disabled = !block;
    byId("mirror-horizontal").setAttribute("aria-pressed", String(mirrorX));
    byId("mirror-vertical").setAttribute("aria-pressed", String(mirrorY));
    byId("selection-actions").hidden = mode !== "select" && mode !== "paste";
    canvas.dataset.mode = mode;
    const cable = mode === "brush" && applySymbol && M.symbolWidth(symbol) > 1;
    byId("tool-message").textContent = cable ? "Нажмите на левую клетку, чтобы поставить косу." : hints[mode];
  }

  function syncDocument(resetInputs = true) {
    if (resetInputs) {
      projectName.value = chart.title;
      nameWidth();
      byId("rows").value = chart.rows;
      byId("columns").value = chart.cols;
    }
    byId("odd-rows").checked = chart.oddRows;
    byId("repeat-visible").checked = chart.showRepeat;
    cursor = { row: Math.min(cursor.row, chart.rows - 1), col: Math.min(cursor.col, chart.cols - 1) };
    renderLegend();
    updateTools();
    invalidate();
  }

  function invalidate() {
    baseDirty = true;
    requestPaint();
  }

  function requestPaint() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function draw() {
    frame = 0;
    if (baseDirty) {
      const baseSize = Math.max(13, Math.min(24, Math.floor((scroller.clientWidth - 84) / 18)));
      layout = D.metrics(chart, Math.max(6, Math.round(baseSize * zoom / 100)));
      scale = Math.min(devicePixelRatio || 1, 4096 / Math.max(layout.width, layout.height),
        Math.sqrt(12000000 / (layout.width * layout.height)));
      const width = Math.ceil(layout.width * scale);
      const height = Math.ceil(layout.height * scale);
      if (canvas.width !== width || canvas.height !== height) {
        base.width = canvas.width = width;
        base.height = canvas.height = height;
      }
      canvas.style.width = `${layout.width}px`;
      canvas.style.height = `${layout.height}px`;
      baseCtx.setTransform(scale, 0, 0, scale, 0, 0);
      D.drawChart(baseCtx, chart, layout);
      baseDirty = false;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(base, 0, 0);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    if (selection && mode === "select") D.highlight(ctx, layout, selection, "selection");
    if (selectionStart && mode === "repeat") {
      D.highlight(ctx, layout, M.bounds(selectionStart, hover ?? cursor), "selection");
    }
    const point = hover ?? (keyboard && document.activeElement === canvas ? cursor : null);
    if (point && mode !== "pan" && !gesture) {
      const cols = mode === "paste" && block ? block[0].length : mode === "brush" && applySymbol ? M.symbolWidth(symbol) : 1;
      const rows = mode === "paste" && block ? block.length : 1;
      const valid = point.col + cols <= chart.cols && point.row + rows <= chart.rows;
      D.highlight(ctx, layout, {
        top: point.row, bottom: Math.min(chart.rows - 1, point.row + rows - 1),
        left: point.col, right: Math.min(chart.cols - 1, point.col + cols - 1),
      }, valid ? (mode === "paste" ? "paste" : "hover") : "invalid");
    }
    byId("cell-address").textContent = point ? `Ряд ${D.rowNumber(chart, point.row)} · Петля ${chart.cols - point.col}` : `${chart.cols} × ${chart.rows}`;
  }

  function commit(previous, resetInputs = false) {
    undo.push(previous);
    if (undo.length > 60) undo.shift();
    redo.length = 0;
    save();
    syncDocument(resetInputs);
  }

  function replaceChart(next) {
    const previous = chart;
    chart = next;
    selection = null;
    selectionStart = null;
    hover = null;
    if (mode === "select" || mode === "paste") mode = "brush";
    commit(previous, true);
  }

  function moveThroughHistory(from, to) {
    if (!from.length || gesture) return;
    to.push(chart);
    chart = from.pop();
    selection = null;
    selectionStart = null;
    hover = null;
    save();
    syncDocument();
  }

  function setMode(next) {
    mode = next;
    selectionStart = null;
    if (next !== "select") selection = null;
    updateTools();
    requestPaint();
  }

  function setColor(value) {
    color = value;
    applyColor = true;
    updateColor();
    setMode("brush");
  }

  function setZoom(next) {
    zoom = Math.max(40, Math.min(200, next));
    updateTools();
    invalidate();
  }

  function pointerCell(event, clamp = false) {
    if (!layout) return null;
    const rect = canvas.getBoundingClientRect();
    const col = Math.floor((event.clientX - rect.left - layout.x) / layout.cell);
    const row = Math.floor((event.clientY - rect.top - layout.y) / layout.cell);
    if (clamp) return { row: Math.min(chart.rows - 1, Math.max(0, row)), col: Math.min(chart.cols - 1, Math.max(0, col)) };
    return row >= 0 && row < chart.rows && col >= 0 && col < chart.cols ? { row, col } : null;
  }

  function setRepeat(rect) {
    if (chart.showRepeat && JSON.stringify(chart.repeat) === JSON.stringify(rect)) return;
    const previous = M.cloneChart(chart);
    chart.repeat = rect;
    chart.showRepeat = true;
    commit(previous);
  }

  function pasteAt(point) {
    if (!block) return;
    const previous = M.cloneChart(chart);
    if (!M.insertBlock(chart, M.transformBlock(block, mirrorX, mirrorY), point)) {
      notify("Фрагмент выходит за границы схемы.");
      return;
    }
    commit(previous);
  }

  function copySelection() {
    if (!selection) return;
    block = M.copyBlock(chart, selection);
    mirrorX = false;
    mirrorY = false;
    setMode("paste");
    notify(`Скопировано: ${block[0].length} × ${block.length}`);
  }

  function eraseSelection() {
    if (!selection) return;
    const previous = M.cloneChart(chart);
    if (M.eraseBlock(chart, selection)) commit(previous);
  }

  function brushAt(point) {
    if (M.paint(chart, point, mode, symbol, color, applySymbol, applyColor)) {
      gesture.changed = true;
      invalidate();
    }
  }

  function brushLine(first, last) {
    let { col, row } = first;
    const dx = Math.abs(last.col - col);
    const dy = -Math.abs(last.row - row);
    const stepX = col < last.col ? 1 : -1;
    const stepY = row < last.row ? 1 : -1;
    let error = dx + dy;
    while (col !== last.col || row !== last.row) {
      const twice = 2 * error;
      if (twice >= dy) { error += dy; col += stepX; }
      if (twice <= dx) { error += dx; row += stepY; }
      brushAt({ row, col });
    }
  }

  canvas.addEventListener("pointerdown", (event) => {
    if (gesture || (event.button !== 0 && event.button !== 1)) return;
    const panning = mode === "pan" || event.button === 1;
    const point = pointerCell(event);
    if (!point && !panning) return;
    event.preventDefault();
    keyboard = false;
    canvas.focus({ preventScroll: true });

    if (panning) {
      gesture = { type: "pan", pointer: event.pointerId, x: event.clientX, y: event.clientY, left: scroller.scrollLeft, top: scroller.scrollTop };
      canvas.setAttribute("data-panning", "");
    } else if (mode === "sample") {
      setColor(chart.cells[point.row][point.col].color);
    } else if (mode === "paste") {
      pasteAt(point);
    } else if (mode === "select" || mode === "repeat") {
      gesture = { type: mode, pointer: event.pointerId };
      selectionStart = point;
      if (mode === "select") selection = M.bounds(point, point);
      updateTools();
    } else {
      gesture = { type: "stroke", pointer: event.pointerId, before: M.cloneChart(chart), last: point, changed: false };
      brushAt(point);
    }
    if (gesture) canvas.setPointerCapture(event.pointerId);
    if (point) cursor = point;
    hover = point;
    requestPaint();
  });

  canvas.addEventListener("pointermove", (event) => {
    if (gesture && gesture.pointer !== event.pointerId) return;
    if (gesture?.type === "pan") {
      scroller.scrollLeft = gesture.left - event.clientX + gesture.x;
      scroller.scrollTop = gesture.top - event.clientY + gesture.y;
      return;
    }
    keyboard = false;
    const point = pointerCell(event, Boolean(gesture));
    hover = point;
    if (point) {
      cursor = point;
      if (gesture?.type === "stroke" && (mode === "erase" || !applySymbol || M.symbolWidth(symbol) === 1)) {
        brushLine(gesture.last, point);
        gesture.last = point;
      }
      if (gesture?.type === "select") selection = M.bounds(selectionStart, point);
    }
    requestPaint();
  });

  function finishGesture(event, cancelled = false) {
    if (gesture?.pointer !== event.pointerId) return;
    const complete = gesture;
    gesture = null;
    canvas.removeAttribute("data-panning");
    if (complete.type === "stroke" && complete.changed) commit(complete.before);
    if (complete.type === "repeat" && !cancelled) {
      setRepeat(M.bounds(selectionStart, pointerCell(event, true)));
    }
    if (complete.type === "select" && !cancelled) selection = M.bounds(selectionStart, pointerCell(event, true));
    selectionStart = null;
    hover = cancelled || event.pointerType === "touch" ? null : pointerCell(event);
    updateTools();
    requestPaint();
  }

  canvas.addEventListener("pointerup", finishGesture);
  canvas.addEventListener("pointercancel", (event) => finishGesture(event, true));
  canvas.addEventListener("lostpointercapture", (event) => finishGesture(event, true));
  canvas.addEventListener("pointerleave", () => {
    if (gesture) return;
    hover = null;
    requestPaint();
  });
  canvas.addEventListener("focus", requestPaint);
  canvas.addEventListener("blur", requestPaint);
  new ResizeObserver(invalidate).observe(scroller);

  function scrollToCursor() {
    if (!layout) return;
    const paper = canvas.getBoundingClientRect();
    const area = scroller.getBoundingClientRect();
    const x = paper.left + layout.x + cursor.col * layout.cell;
    const y = paper.top + layout.y + cursor.row * layout.cell;
    if (x < area.left + 8) scroller.scrollLeft -= area.left + 8 - x;
    if (x + layout.cell > area.right - 8) scroller.scrollLeft += x + layout.cell - area.right + 8;
    if (y < area.top + 8) scroller.scrollTop -= area.top + 8 - y;
    if (y + layout.cell > area.bottom - 8) scroller.scrollTop += y + layout.cell - area.bottom + 8;
  }

  function useKeyboardTool() {
    if (mode === "select" || mode === "repeat") {
      if (selectionStart) {
        const rect = M.bounds(selectionStart, cursor);
        if (mode === "repeat") setRepeat(rect);
        selectionStart = null;
      } else {
        selectionStart = cursor;
        if (mode === "select") selection = M.bounds(cursor, cursor);
      }
      updateTools();
    } else if (mode === "paste") {
      pasteAt(cursor);
    } else if (mode === "sample") {
      setColor(chart.cells[cursor.row][cursor.col].color);
    } else if (mode !== "pan") {
      const previous = M.cloneChart(chart);
      if (M.paint(chart, cursor, mode, symbol, color, applySymbol, applyColor)) commit(previous);
    }
    requestPaint();
  }

  const directions = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  canvas.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || gesture) return;
    const direction = directions[event.key];
    if (!direction && event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    keyboard = true;
    hover = null;
    if (direction) {
      cursor = {
        row: Math.max(0, Math.min(chart.rows - 1, cursor.row + direction[0])),
        col: Math.max(0, Math.min(chart.cols - 1, cursor.col + direction[1])),
      };
      if (selectionStart && mode === "select") selection = M.bounds(selectionStart, cursor);
      scrollToCursor();
      requestPaint();
    } else {
      useKeyboardTool();
    }
  });

  const shortcuts = { KeyB: "brush", KeyE: "erase", KeyV: "select", KeyR: "repeat", KeyI: "sample" };
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.target.matches("input, textarea, [contenteditable]") || document.querySelector("dialog[open]") || event.altKey || gesture) return;
    const { code } = event;
    if (event.ctrlKey || event.metaKey) {
      const handlers = {
        KeyZ: event.shiftKey ? () => moveThroughHistory(redo, undo) : () => moveThroughHistory(undo, redo),
        KeyY: () => moveThroughHistory(redo, undo),
        KeyC: selection ? copySelection : null,
        KeyV: block ? () => setMode("paste") : null,
      };
      if (handlers[code]) {
        event.preventDefault();
        handlers[code]();
      }
    } else if (shortcuts[code]) {
      event.preventDefault();
      setMode(shortcuts[code]);
    } else if (event.key === "Escape" && mode !== "brush") {
      setMode("brush");
    } else if (event.key === "Delete" && selection) {
      event.preventDefault();
      eraseSelection();
    }
  });

  for (const element of document.querySelectorAll("[data-icon]")) element.innerHTML = D.icon(element.dataset.icon);
  for (const button of document.querySelectorAll(".tool")) button.addEventListener("click", () => setMode(button.dataset.mode));
  for (const button of document.querySelectorAll("[data-close]")) button.addEventListener("click", () => byId(button.dataset.close).close());
  byId("symbol-tabs").addEventListener("click", (event) => {
    const button = event.target.closest("[data-category]");
    if (!button || button.dataset.category === category) return;
    category = button.dataset.category;
    renderSymbols();
  });
  byId("symbol-palette").addEventListener("click", (event) => {
    const button = event.target.closest("[data-symbol]");
    if (!button) return;
    symbol = button.dataset.symbol;
    applySymbol = true;
    updateSymbolCaption();
    setMode("brush");
  });
  byId("colors").addEventListener("click", (event) => {
    const button = event.target.closest("[data-color]");
    if (button) setColor(button.dataset.color || null);
  });
  byId("custom-color").addEventListener("input", (event) => setColor(event.target.value));
  byId("eyedropper").addEventListener("click", () => setMode(mode === "sample" ? "brush" : "sample"));
  byId("apply-symbol").addEventListener("change", (event) => { applySymbol = event.target.checked; updateTools(); requestPaint(); });
  byId("apply-color").addEventListener("change", (event) => { applyColor = event.target.checked; updateTools(); requestPaint(); });
  byId("zoom-out").addEventListener("click", () => setZoom(zoom - 20));
  byId("zoom-in").addEventListener("click", () => setZoom(zoom + 20));
  byId("zoom-reset").addEventListener("click", () => setZoom(100));
  byId("undo").addEventListener("click", () => moveThroughHistory(undo, redo));
  byId("redo").addEventListener("click", () => moveThroughHistory(redo, undo));
  byId("copy").addEventListener("click", copySelection);
  byId("paste").addEventListener("click", () => setMode("paste"));
  byId("delete-selection").addEventListener("click", eraseSelection);
  byId("cancel-selection").addEventListener("click", () => setMode("brush"));
  byId("mirror-horizontal").addEventListener("click", () => { mirrorX = !mirrorX; setMode("paste"); });
  byId("mirror-vertical").addEventListener("click", () => { mirrorY = !mirrorY; setMode("paste"); });
  byId("rename").addEventListener("click", () => { projectName.focus(); projectName.select(); });
  projectName.addEventListener("input", nameWidth);
  projectName.addEventListener("keydown", (event) => {
    if (event.key === "Escape") { projectName.value = chart.title; projectName.blur(); }
    if (event.key === "Enter") projectName.blur();
  });
  projectName.addEventListener("change", () => {
    const title = projectName.value.trim() || "Новая схема";
    projectName.value = title;
    nameWidth();
    if (title === chart.title) return;
    const previous = M.cloneChart(chart);
    chart.title = title;
    commit(previous);
  });

  byId("dimensions").addEventListener("submit", (event) => {
    event.preventDefault();
    const rows = byId("rows").valueAsNumber;
    const cols = byId("columns").valueAsNumber;
    if (rows === chart.rows && cols === chart.cols) return;
    const resized = M.resize(chart, { top: rows - chart.rows, bottom: 0, left: cols - chart.cols, right: 0 });
    if (resized) replaceChart(resized);
  });
  byId("edges").addEventListener("click", () => {
    byId("edge-form").reset();
    byId("edge-error").textContent = "";
    byId("edge-dialog").showModal();
  });
  byId("edge-form").addEventListener("submit", (event) => {
    if (event.submitter?.value !== "apply") return;
    event.preventDefault();
    const deltas = Object.fromEntries(Array.from(new FormData(event.target), ([side, value]) => [side, Number(value)]));
    const resized = M.resize(chart, deltas);
    if (!resized) {
      byId("edge-error").textContent = "После изменения должно остаться от 1 до 100 рядов и петель.";
      return;
    }
    if (Object.values(deltas).some(Boolean)) replaceChart(resized);
    byId("edge-dialog").close();
  });
  for (const [id, prop] of [["odd-rows", "oddRows"], ["repeat-visible", "showRepeat"]]) {
    byId(id).addEventListener("change", (event) => {
      const previous = M.cloneChart(chart);
      chart[prop] = event.target.checked;
      commit(previous);
      if (prop === "showRepeat" && chart.showRepeat && !chart.repeat) setMode("repeat");
    });
  }

  byId("new-project").addEventListener("click", () => byId("new-dialog").showModal());
  byId("new-form").addEventListener("submit", (event) => {
    if (event.submitter?.value === "cancel") return;
    event.preventDefault();
    const data = new FormData(event.target);
    replaceChart(M.newChart(String(data.get("title")), Number(data.get("rows")), Number(data.get("cols"))));
    byId("new-dialog").close();
    setZoom(100);
  });
  byId("help").addEventListener("click", () => byId("help-dialog").showModal());
  byId("open-project").addEventListener("click", () => byId("import-file").click());
  byId("import-file").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 2000000) { notify("Файл проекта слишком большой."); return; }
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      notify("Не удалось прочитать файл JSON.");
      return;
    }
    try {
      replaceChart(M.loadChart(data));
      setZoom(100);
      notify("Схема открыта.");
    } catch (error) {
      notify(error.message);
    }
  });

  function download(blob, extension) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const title = chart.title.replace(/[^\p{L}\p{N} _.-]/gu, "_").trim();
    link.href = url;
    link.download = `${title || "схема"}.${extension}`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    byId("export-dialog").close();
  }

  byId("export-project").addEventListener("click", () => {
    byId("export-error").textContent = "";
    byId("export-dialog").showModal();
  });
  byId("download-json").addEventListener("click", () => {
    download(new Blob([JSON.stringify(chart, null, 2)], { type: "application/json" }), "json");
  });
  byId("download-png").addEventListener("click", () => {
    D.exportCanvas(chart).toBlob((blob) => {
      if (blob) download(blob, "png");
      else byId("export-error").textContent = "Не удалось создать PNG. Попробуйте ещё раз.";
    }, "image/png");
  });

  renderSymbols();
  renderColors();
  syncDocument();
  save();
})();
