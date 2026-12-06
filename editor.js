"use strict";

(async () => {
  const M = ChartModel;
  const D = ChartDrawing;
  const byId = (id) => document.getElementById(id);
  const minZoom = .25;
  const maxZoom = 24;
  const zoomStep = 1.5;
  const referenceCell = 24;
  const storageKey = "petlya.chart.v1";
  const projectsKey = "petlya.editor.projects.v1";
  const projectKey = (id) => `petlya.editor.project.v1.${id}`;
  const newProjectId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const libraryKey = "petlya.library.v1";
  const defaultColors = [
    [null, "Без заливки"], ["#eae1fa", "Лавандовый"], ["#c7b3ed", "Сиреневый"], ["#7752bd", "Фиолетовый"], ["#36274f", "Чернильный"],
    ["#f1c9d9", "Розовый"], ["#edb19b", "Персиковый"], ["#f5dca1", "Медовый"], ["#c4dfcc", "Шалфейный"], ["#afcfe8", "Голубой"],
  ];
  const hints = {
    brush: "Проведите по ряду или столбцу и отпустите кнопку.",
    erase: "Проведите ластиком по ряду или столбцу и отпустите кнопку.",
    select: "Shift + стрелка расширяет выделение на клетку, Ctrl + Shift + стрелка — до края.",
    repeat: "Проведите от одного угла раппорта до другого.",
    pan: "Перетащите схему, чтобы увидеть другие клетки.",
    sample: "Нажмите на клетку, чтобы добавить её цвет в палитру.",
    paste: "Укажите левую верхнюю клетку для вставки.",
  };
  const canvas = byId("chart");
  const scroller = byId("board-scroll");
  const paper = canvas.parentElement;
  const stage = paper.parentElement;
  const ctx = canvas.getContext("2d");
  const base = document.createElement("canvas");
  const baseCtx = base.getContext("2d");
  const projectName = byId("project-name");
  const symbolPalette = byId("symbol-palette");
  const selectionActions = byId("selection-actions");
  const selectionMenu = byId("selection-menu");
  const undo = [];
  const redo = [];
  const storage = await openStorage();
  const library = await readLibrary();
  const saved = await readSaved();
  let chart = saved.chart;
  let chartId = saved.active ?? newProjectId();
  let projects = saved.projects;
  const knownProjects = new Set(projects.map(({ id }) => id));
  let migrateChart = saved.migrate;
  let chartSaved = true;
  let librarySaved = true;
  let mode = "brush";
  let category = "basic";
  let symbol = visibleSymbols()[0]?.id ?? "";
  let editingSymbols = false;
  let draggedTile = null;
  let dropTarget = null;
  let editingColors = false;
  let activeBlock = null;
  let color = null;
  let applySymbol = true;
  let applyColor = false;
  let zoom = 1;
  let zoomAnchor;
  let layout;
  let layoutScale = 1;
  let scale = 1;
  let view;
  let rulers;
  let baseDirty = true;
  let frame = 0;
  let hover = null;
  let pointer = null;
  let cursor = { row: 0, col: 0 };
  let keyboard = false;
  let selection = null;
  let selectionStart = null;
  let keyboardSelectionAnchor = null;
  let selectedAxis = null;
  let block = null;
  let mirrorX = false;
  let mirrorY = false;
  let gesture = null;
  let strokeFeedback = null;
  const countPlural = new Intl.PluralRules("ru");
  const countFormat = new Intl.NumberFormat("ru");
  const stitchForms = { one: "петля", few: "петли", many: "петель", other: "петли" };
  let toastTimer;

  async function openStorage() {
    const legacy = {
      read: (key) => JSON.parse(localStorage.getItem(key)),
      write: (key, value) => localStorage.setItem(key, JSON.stringify(value)),
      writeBatch(entries, removals = []) {
        const changed = [];
        function change(key, value) {
          const previous = localStorage.getItem(key);
          if (value === null) localStorage.removeItem(key);
          else localStorage.setItem(key, value);
          changed.push([key, previous]);
        }
        try {
          for (const [key, value] of entries) change(key, JSON.stringify(value));
          for (const key of removals) change(key, null);
        } catch (error) {
          for (const [key, value] of changed.reverse()) {
            if (value === null) localStorage.removeItem(key);
            else localStorage.setItem(key, value);
          }
          throw error;
        }
      },
      update(key, change) {
        const { value, writes = [], removals } = change(legacy.read(key));
        legacy.writeBatch([...writes, [key, value]], removals);
        return value;
      },
    };
    try {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("petlya", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("documents");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });

      function transact(mode, operation) {
        return new Promise((resolve, reject) => {
          const transaction = db.transaction("documents", mode);
          let request;
          try {
            request = operation(transaction.objectStore("documents"));
          } catch (error) {
            transaction.abort();
            reject(error);
            return;
          }
          transaction.oncomplete = () => resolve(request?.result);
          transaction.onabort = () => reject(transaction.error ?? request?.error);
        });
      }

      return {
        supportsBlobs: true,
        // The first read on an upgraded browser preserves the existing localStorage data.
        read: async (key) => (await transact("readonly", (store) => store.get(key))) ?? legacy.read(key),
        write: (key, value) => transact("readwrite", (store) => store.put(value, key)),
        async update(key, change) {
          let result;
          let failure;
          await transact("readwrite", (store) => {
            const request = store.get(key);
            request.onsuccess = () => {
              try {
                let previous = request.result;
                if (previous == null) {
                  try { previous = legacy.read(key); } catch { /* IndexedDB can still be used. */ }
                }
                result = change(previous);
                for (const [name, value] of result.writes ?? []) store.put(value, name);
                for (const name of result.removals ?? []) store.delete(name);
                store.put(result.value, key);
              } catch (error) {
                failure = error;
                store.transaction.abort();
              }
            };
          }).catch((error) => {
            throw failure ?? error;
          });
          for (const name of result.removals ?? []) {
            try { localStorage.removeItem(name); } catch { /* localStorage may be unavailable. */ }
          }
          return result.value;
        },
      };
    } catch {
      return legacy;
    }
  }

  async function readSaved() {
    let projects = [];
    try {
      const index = await storage.read(projectsKey);
      if (Array.isArray(index?.projects)) {
        projects = index.projects;
        const active = projects.find(({ id }) => id === index.active)?.id;
        const chart = active ? M.loadChart(await storage.read(projectKey(active))) : M.newChart("Новая схема", 14, 18);
        return { projects, active, chart };
      }
      const previous = await storage.read(storageKey);
      if (previous) return { projects, chart: M.loadChart(previous), migrate: true };
      return { projects, chart: M.sampleChart(), initialize: true };
    } catch { /* Keep the editor available if a saved project cannot be read. */ }
    return { projects, chart: M.sampleChart() };
  }

  async function readLibrary() {
    const defaults = { colors: defaultColors, symbols: [], blocks: [], hiddenSymbols: [], symbolOrder: {}, showColors: true };
    try {
      const data = await storage.read(libraryKey);
      if (!data) return defaults;
      const colors = Array.isArray(data.colors)
        ? [[null, "Без заливки"], ...data.colors.filter(([value]) => M.validColor(value))]
        : defaultColors;
      const symbols = Array.isArray(data.symbols) ? data.symbols.map(M.readDefinition).filter(Boolean) : [];
      const blocks = Array.isArray(data.blocks) ? data.blocks.flatMap((item) => {
        const block = M.loadBlock(item);
        return block && typeof item.id === "string" ? [{ ...block, id: item.id }] : [];
      }) : [];
      const symbolOrder = {};
      for (const group of ["basic", "cables", "mine"]) {
        const order = data.symbolOrder?.[group];
        if (Array.isArray(order)) symbolOrder[group] = order.filter((id) => typeof id === "string");
      }
      return {
        colors, symbols, blocks, symbolOrder,
        hiddenSymbols: Array.isArray(data.hiddenSymbols) ? data.hiddenSymbols : [],
        showColors: data.showColors !== false,
      };
    } catch {
      return defaults;
    }
  }

  function updateSaveStatus() {
    const saved = chartSaved && librarySaved;
    byId("save-status").toggleAttribute("data-error", !saved);
    byId("save-message").textContent = saved ? "Сохранено на устройстве" : "Хранилище браузера недоступно";
  }

  async function save() {
    const id = chartId;
    const project = { id, name: chart.title };
    const data = M.serializeChart(M.cloneChart(chart));
    try {
      const index = await storage.update(projectsKey, (previous) => {
        const existing = Array.isArray(previous?.projects) ? previous.projects : [];
        const others = existing.filter((item) => item.id !== id);
        if (knownProjects.has(id) && others.length === existing.length) {
          throw new Error("Схема уже удалена.");
        }
        return {
          value: { active: id, projects: [...others, project] },
          writes: [[projectKey(id), data]],
          removals: migrateChart ? [storageKey] : [],
        };
      });
      knownProjects.add(id);
      projects = index.projects;
      migrateChart = false;
      chartSaved = true;
    } catch {
      chartSaved = false;
    }
    updateSaveStatus();
  }

  async function saveLibrary() {
    try {
      await storage.write(libraryKey, { ...library, blocks: library.blocks.map(M.serializeBlock) });
      librarySaved = true;
    } catch {
      librarySaved = false;
      notify("Браузер не смог сохранить библиотеку. Проверьте доступное место.");
    }
    updateSaveStatus();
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

  function visibleSymbols() {
    return [...M.symbolList.filter((item) => !library.hiddenSymbols.includes(item.id)), ...library.symbols];
  }

  function activeSymbol() {
    return visibleSymbols().find(({ id }) => id === symbol);
  }

  function symbolLabel(item) {
    const width = M.widthOf(item);
    const height = M.heightOf(item);
    return item.label || (width > 1 || height > 1 ? `Обозначение ${width} × ${height}` : "Обозначение");
  }

  function blockLabel(block) {
    return `Фрагмент ${block.cells[0].length} × ${block.cells.length}`;
  }

  function paletteTile(item, isBlock = false) {
    const button = document.createElement("button");
    button.className = "symbol-button";
    button.type = "button";
    if (isBlock) button.dataset.block = item.id;
    else button.dataset.symbol = item.id;
    const baseLabel = isBlock ? blockLabel(item) : symbolLabel(item);
    const label = editingSymbols ? `Удалить: ${baseLabel}` : baseLabel;
    button.title = label;
    button.setAttribute("aria-label", label);
    button.draggable = !editingSymbols;
    if (button.draggable) button.setAttribute("aria-keyshortcuts", "Shift+ArrowLeft Shift+ArrowRight");
    button.toggleAttribute("data-removing", editingSymbols);
    button.append(isBlock ? D.blockCanvas(item, 30, 16) : D.symbolCanvas(item, 14, 14));
    return button;
  }

  function paletteTileId(tile) {
    return tile.dataset.symbol ?? tile.dataset.block;
  }

  function renderSymbols() {
    endPaletteDrag();
    symbolPalette.dataset.category = category;
    symbolPalette.toggleAttribute("data-editing", editingSymbols);
    const choices = visibleSymbols().filter((item) => item.category === category);
    const buttons = choices.map((item) => paletteTile(item));
    if (category === "mine") buttons.push(...library.blocks.map((item) => paletteTile(item, true)));
    const order = library.symbolOrder[category] ?? [];
    const ranks = new Map(order.map((id, index) => [id, index]));
    const rank = (tile) => ranks.get(paletteTileId(tile)) ?? order.length;
    buttons.sort((first, second) => rank(first) - rank(second));
    if (!buttons.length) {
      const empty = document.createElement("span");
      empty.className = "empty-palette";
      empty.textContent = category === "mine" ? "Добавьте изображение или сохраните выделенный участок." : "Добавьте обозначение.";
      buttons.push(empty);
    }
    symbolPalette.replaceChildren(...buttons);
    for (const tab of byId("symbol-tabs").children) {
      tab.setAttribute("aria-pressed", String(tab.dataset.category === category));
    }
    byId("edit-symbols").setAttribute("aria-pressed", String(editingSymbols));
    updateSymbolCaption();
  }

  function updateSymbolCaption() {
    for (const button of symbolPalette.querySelectorAll("button")) {
      const pressed = button.dataset.symbol ? button.dataset.symbol === symbol && mode !== "paste"
        : button.dataset.block === activeBlock && mode === "paste";
      button.setAttribute("aria-pressed", String(pressed));
    }
    const active = activeSymbol();
    const caption = byId("symbol-caption");
    caption.textContent = editingSymbols ? "Нажмите на элемент, чтобы удалить его из палитры."
      : mode === "paste" && block ? blockLabel(block)
      : active?.category === category ? active.label : "";
    caption.title = caption.textContent;
  }

  function clearPaletteDrop() {
    dropTarget?.removeAttribute("data-drop");
    dropTarget = null;
  }

  function endPaletteDrag() {
    draggedTile?.removeAttribute("data-dragging");
    draggedTile = null;
    clearPaletteDrop();
  }

  function movePaletteTile(tile, target, after) {
    const reference = after ? target.nextElementSibling : target;
    if (tile === reference || tile.nextElementSibling === reference) return;
    symbolPalette.insertBefore(tile, reference);
    library.symbolOrder[category] = Array.from(symbolPalette.children, paletteTileId);
    saveLibrary();
  }

  function renderColors() {
    const palette = byId("colors");
    palette.toggleAttribute("data-editing", editingColors);
    palette.replaceChildren(...library.colors.map(([value, label]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = value ? "swatch" : "swatch clear";
      button.dataset.color = value ?? "";
      button.title = editingColors && value ? `Удалить цвет ${label}` : label;
      button.setAttribute("aria-label", button.title);
      button.disabled = editingColors && !value;
      button.toggleAttribute("data-removing", editingColors && Boolean(value));
      if (value) button.style.setProperty("--swatch", value);
      return button;
    }));
    byId("edit-colors").setAttribute("aria-pressed", String(editingColors));
    updateColor();
  }

  function updateColor() {
    for (const button of byId("colors").children) {
      button.setAttribute("aria-pressed", String((button.dataset.color || null) === color));
    }
    const selected = library.colors.find(([value]) => value === color);
    const caption = byId("color-value");
    caption.textContent = editingColors ? "Выберите цвет для удаления." : selected?.[1] ?? color?.toUpperCase() ?? "Без заливки";
    caption.title = caption.textContent;
  }

  function showColorPanel() {
    const toggle = byId("toggle-colors");
    const label = library.showColors ? "Скрыть панель «Цвет клетки»" : "Показать панель «Цвет клетки»";
    toggle.setAttribute("aria-pressed", String(library.showColors));
    toggle.setAttribute("aria-label", label);
    toggle.title = label;
    toggle.firstElementChild.innerHTML = D.icon(library.showColors ? "eye" : "eye-off");
    byId("color-panel").hidden = !library.showColors;
    byId("library").toggleAttribute("data-colors-hidden", !library.showColors);
  }

  function renderLegend() {
    const legend = byId("legend");
    legend.hidden = !chart.showLegend;
    byId("legend-visible").checked = chart.showLegend;
    byId("png-description").textContent = chart.showLegend ? "Сетка, нумерация и легенда для печати" : "Сетка и нумерация для печати";
    if (!chart.showLegend) return;
    const items = M.legend(chart).map((definition) => {
      const li = document.createElement("li");
      if (!definition.label) li.setAttribute("aria-label", symbolLabel(definition));
      li.append(D.symbolCanvas(definition, 26, 24), definition.label);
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
    legend.replaceChildren(...items);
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
    byId("pin-labels").setAttribute("aria-pressed", String(chart.pinLabels));
    byId("zoom-reset").textContent = `${Math.round(zoom * 100)}%`;
    byId("zoom-out").disabled = zoom <= minZoom;
    byId("zoom-in").disabled = zoom >= maxZoom;
    const selecting = mode === "select";
    byId("copy-selection").hidden = !selecting;
    byId("copy-content").disabled = !selection;
    byId("copy").disabled = !selection;
    byId("fill-selection").hidden = !selecting;
    byId("delete-selection").hidden = !selecting;
    byId("paste").hidden = !selecting;
    byId("save-block").hidden = !selecting && Boolean(activeBlock);
    byId("mirror-horizontal").hidden = mode !== "paste";
    byId("mirror-vertical").hidden = mode !== "paste";
    const definition = activeSymbol();
    const fillSymbol = applySymbol && Boolean(definition);
    const fill = byId("fill-selection");
    fill.disabled = !selection || (!fillSymbol && !applyColor);
    labelAction(fill, fillSymbol
      ? (applyColor ? "Заполнить символом и цветом" : "Заполнить символом")
      : (applyColor ? "Заполнить цветом" : "Заполнить"));
    byId("save-block").disabled = !selection && (!block || Boolean(activeBlock));
    byId("paste").disabled = !block || mode === "paste";
    byId("delete-selection").disabled = !selection;
    byId("mirror-horizontal").disabled = !block;
    byId("mirror-vertical").disabled = !block;
    byId("mirror-horizontal").setAttribute("aria-pressed", String(mirrorX));
    byId("mirror-vertical").setAttribute("aria-pressed", String(mirrorY));
    const showSelectionActions = selecting || mode === "paste";
    selectionActions.hidden = !showSelectionActions;
    selectionMenu.disabled = !showSelectionActions;
    if (!showSelectionActions) closeSelectionMenu();
    const insertLine = byId("insert-line");
    insertLine.hidden = !selectedAxis;
    const isRow = selectedAxis?.axis === "row";
    const deleteColumn = byId("delete-column");
    deleteColumn.hidden = selectedAxis?.axis !== "col";
    deleteColumn.disabled = selectedAxis?.indices.size === chart.cols;
    labelAction(deleteColumn, selectedAxis?.indices.size > 1 ? "Удалить выделенные столбцы" : "Удалить столбец");
    const atLimit = selectedAxis && (isRow ? chart.rows : chart.cols) >= M.maxSize;
    if (selectedAxis) {
      insertLine.dataset.axis = isRow ? "row" : "column";
      labelAction(byId("insert-before"), isRow ? "Вставить ряд выше" : "Вставить столбец слева");
      labelAction(byId("insert-after"), isRow ? "Вставить ряд ниже" : "Вставить столбец справа");
      byId("insert-before").disabled = atLimit;
      byId("insert-after").disabled = atLimit;
    }
    canvas.dataset.mode = mode;
    const stamp = mode === "brush" && applySymbol && (M.widthOf(definition) > 1 || M.heightOf(definition) > 1);
    let hint = hints[mode];
    if (stamp) hint = "Укажите левую верхнюю клетку для обозначения.";
    if (mode === "paste" && block?.content === "symbols") hint = "Укажите левую верхнюю клетку для вставки символов.";
    if (mode === "paste" && block?.content === "colors") hint = "Укажите левую верхнюю клетку для вставки цвета.";
    if (atLimit) hint = isRow ? `Максимум ${M.maxSize} рядов.` : `Максимум ${M.maxSize} столбцов.`;
    byId("tool-message").textContent = hint;
    updateSymbolCaption();
  }

  function labelAction(button, label) {
    button.title = label;
    button.setAttribute("aria-label", label);
  }

  function closeSelectionMenu(restoreFocus = false) {
    if (selectionMenu.getAttribute("aria-expanded") !== "true") return false;
    selectionMenu.setAttribute("aria-expanded", "false");
    if (restoreFocus) {
      const target = selectionMenu.offsetWidth && !selectionMenu.disabled ? selectionMenu : canvas;
      target.focus({ preventScroll: true });
    }
    return true;
  }

  function syncDocument(resetInputs = true) {
    if (resetInputs) {
      projectName.value = chart.title;
      nameWidth();
      byId("rows").value = chart.rows;
      byId("columns").value = chart.cols;
    }
    byId("odd-rows").checked = chart.oddRows;
    byId("row-label-mode").value = chart.rowLabelMode;
    byId("repeat-visible").checked = chart.showRepeat;
    byId("repeat-controls").hidden = !chart.repeat;
    byId("repeat-unset").hidden = Boolean(chart.repeat);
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

  function sizePaper() {
    const padding = getComputedStyle(stage);
    const width = Math.max(1, scroller.offsetWidth - parseFloat(padding.paddingLeft) - parseFloat(padding.paddingRight));
    const height = Math.max(1, scroller.offsetHeight - parseFloat(padding.paddingTop) - parseFloat(padding.paddingBottom));
    const reference = D.metrics(chart, referenceCell, baseCtx);
    const cell = referenceCell * Math.min(width / reference.width, height / reference.height) * zoom;
    // Shrink the whole layout at a distance, and keep rulers compact as the cells grow.
    layoutScale = Math.min(1, cell / referenceCell);
    layout = layoutScale < 1 ? reference : D.metrics(chart, cell, baseCtx);
    paper.style.width = `${layout.width * layoutScale}px`;
    paper.style.height = `${layout.height * layoutScale}px`;

    if (zoomAnchor) {
      const area = scroller.getBoundingClientRect();
      const rect = paper.getBoundingClientRect();
      scroller.scrollLeft += rect.left - area.left + (layout.x + zoomAnchor.col * layout.cell) * layoutScale - scroller.clientWidth / 2;
      scroller.scrollTop += rect.top - area.top + (layout.y + zoomAnchor.row * layout.cell) * layoutScale - scroller.clientHeight / 2;
      zoomAnchor = null;
    }
  }

  function measureView() {
    const area = scroller.getBoundingClientRect();
    const rect = paper.getBoundingClientRect();
    const x = Math.max(0, Math.floor(area.left - rect.left));
    const y = Math.max(0, Math.floor(area.top - rect.top));
    return {
      x, y,
      width: Math.max(1, Math.min(Math.ceil(rect.width), Math.ceil(area.left + scroller.clientWidth - rect.left)) - x),
      height: Math.max(1, Math.min(Math.ceil(rect.height), Math.ceil(area.top + scroller.clientHeight - rect.top)) - y),
    };
  }

  function selectedNumber() {
    if (mode !== "select" || !selection) return null;
    if (selectedAxis) return { [selectedAxis.axis]: selectedAxis.focus };
    const { top, bottom, left, right } = selection;
    if (top === bottom && left === 0 && right === chart.cols - 1) return { row: top };
    if (left === right && top === 0 && bottom === chart.rows - 1) return { col: left };
    return null;
  }

  function renderSelectionCount() {
    const counter = byId("selection-count");
    counter.hidden = mode !== "select" || !selection;
    if (counter.hidden) return;
    const count = selectionAreas().reduce((sum, { top, bottom, left, right }) =>
      sum + (bottom - top + 1) * (right - left + 1), 0);
    const form = countPlural.select(count);
    const verb = form === "one" ? "Выделена" : "Выделено";
    const text = `${verb} ${countFormat.format(count)} ${stitchForms[form]}`;
    if (counter.textContent !== text) counter.textContent = text;
  }

  function renderStrokeCount() {
    const counter = byId("stroke-count");
    counter.hidden = !strokeFeedback;
    if (!strokeFeedback) return;
    const { area } = strokeFeedback;
    const count = area ? (area.bottom - area.top + 1) * (area.right - area.left + 1) : 0;
    const text = `${countFormat.format(count)} ${stitchForms[countPlural.select(count)]} за мазок`;
    if (counter.textContent !== text) counter.textContent = text;
  }

  function draw() {
    frame = 0;
    if (baseDirty) {
      sizePaper();
      const visible = measureView();
      view = {
        x: visible.x / layoutScale,
        y: visible.y / layoutScale,
        width: visible.width / layoutScale,
        height: visible.height / layoutScale,
      };
      rulers = D.rulerPositions(layout, chart.pinLabels ? view : undefined);
      const pixelRatio = Math.min(devicePixelRatio || 1, 4096 / Math.max(visible.width, visible.height),
        Math.sqrt(12000000 / (visible.width * visible.height)));
      scale = pixelRatio * layoutScale;
      const width = Math.ceil(visible.width * pixelRatio);
      const height = Math.ceil(visible.height * pixelRatio);
      if (canvas.width !== width || canvas.height !== height) {
        base.width = canvas.width = width;
        base.height = canvas.height = height;
      }
      canvas.style.left = `${visible.x}px`;
      canvas.style.top = `${visible.y}px`;
      canvas.style.width = `${visible.width}px`;
      canvas.style.height = `${visible.height}px`;
      baseCtx.setTransform(scale, 0, 0, scale, -view.x * scale, -view.y * scale);
      const displayedChart = gesture?.type === "stroke" ? strokePreview(gesture) : chart;
      D.drawChart(baseCtx, displayedChart, layout, view);
      baseDirty = false;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(base, 0, 0);
    ctx.setTransform(scale, 0, 0, scale, -view.x * scale, -view.y * scale);
    if (pointer && !gesture) hover = pointerCell(pointer);
    const overNumber = pointer && !gesture ? pointerNumber(pointer) : null;
    canvas.toggleAttribute("data-over-number", Boolean(overNumber));
    const point = gesture?.type === "pan" ? null : hover ?? (keyboard && document.activeElement === canvas ? cursor : null);
    D.highlightAxes(ctx, layout, point);
    if (strokeFeedback?.highlighted) D.highlight(ctx, layout, strokeFeedback.area, "stroke");
    if (mode === "select") {
      for (const area of selectionAreas()) D.highlight(ctx, layout, area, "selection");
    }
    if (selectionStart && mode === "repeat") {
      D.highlight(ctx, layout, M.bounds(selectionStart, hover ?? cursor), "selection");
    }
    if (point && mode !== "pan" && !gesture) {
      const definition = mode === "brush" && applySymbol ? activeSymbol() : null;
      const cols = mode === "paste" && block ? block.cells[0].length : M.widthOf(definition);
      const rows = mode === "paste" && block ? block.cells.length : M.heightOf(definition);
      const valid = point.col + cols <= chart.cols && point.row + rows <= chart.rows;
      D.highlight(ctx, layout, {
        top: point.row, bottom: Math.min(chart.rows - 1, point.row + rows - 1),
        left: point.col, right: Math.min(chart.cols - 1, point.col + cols - 1),
      }, valid ? (mode === "paste" ? "paste" : "hover") : "invalid");
    }
    const focusedNumber = point ?? overNumber ?? selectedNumber();
    D.drawNumbering(ctx, chart, layout, view, rulers, focusedNumber, selectedAxis);
    const address = [];
    if (focusedNumber?.row != null) address.push(`Ряд ${D.rowNumber(chart, focusedNumber.row)}`);
    if (focusedNumber?.col != null) address.push(`Петля ${chart.cols - focusedNumber.col}`);
    byId("cell-address").textContent = address.join(" · ") || `${chart.cols} × ${chart.rows}`;
    renderStrokeCount();
    renderSelectionCount();
  }

  function commit(previous, resetInputs = false, previousId = chartId) {
    undo.push({ id: previousId, chart: previous });
    let retainedCells = 0;
    for (let i = undo.length - 1; i >= 0; i--) {
      retainedCells += undo[i].chart.rows * undo[i].chart.cols;
      if (retainedCells > 4000000 || undo.length - i > 60) {
        undo.splice(0, i + 1);
        break;
      }
    }
    redo.length = 0;
    save();
    syncDocument(resetInputs);
  }

  function replaceChart(next, nextId = chartId) {
    const previous = chart;
    const previousId = chartId;
    chart = next;
    chartId = nextId;
    resetChartSelection();
    if (mode === "select" || mode === "paste") mode = "brush";
    commit(previous, true, previousId);
  }

  function resetChartSelection() {
    strokeFeedback = null;
    selection = null;
    selectionStart = null;
    keyboardSelectionAnchor = null;
    selectedAxis = null;
    hover = null;
  }

  function moveThroughHistory(from, to) {
    if (!from.length || gesture) return;
    to.push({ id: chartId, chart });
    ({ id: chartId, chart } = from.pop());
    resetChartSelection();
    save();
    syncDocument();
  }

  function setMode(next) {
    mode = next;
    strokeFeedback = null;
    selectionStart = null;
    keyboardSelectionAnchor = null;
    if (next !== "select") {
      selection = null;
      selectedAxis = null;
    }
    updateTools();
    requestPaint();
  }

  function setColor(value) {
    color = value;
    applyColor = true;
    updateColor();
    if (mode === "select") updateTools();
    else setMode("brush");
  }

  function addColor(value) {
    const known = defaultColors.find(([key]) => key === value);
    const added = value && !library.colors.some(([key]) => key === value);
    if (added) library.colors = [...library.colors, known ?? [value, value.toUpperCase()]];
    editingColors = false;
    setColor(value);
    if (added) saveLibrary();
    renderColors();
  }

  function removeColor(value) {
    if (!value) return;
    library.colors = library.colors.filter(([key]) => key !== value);
    if (color === value) {
      color = null;
      applyColor = false;
    }
    renderColors();
    saveLibrary();
    updateTools();
  }

  function setZoom(next) {
    const value = Math.max(minZoom, Math.min(maxZoom, next));
    if (value === zoom) return;
    if (layout && !zoomAnchor) {
      const area = scroller.getBoundingClientRect();
      const rect = paper.getBoundingClientRect();
      zoomAnchor = {
        col: ((area.left + scroller.clientWidth / 2 - rect.left) / layoutScale - layout.x) / layout.cell,
        row: ((area.top + scroller.clientHeight / 2 - rect.top) / layoutScale - layout.y) / layout.cell,
      };
    }
    zoom = value;
    updateTools();
    invalidate();
  }

  function rememberPointer(event) {
    pointer = event.pointerType === "touch" ? null : { clientX: event.clientX, clientY: event.clientY };
  }

  function pointerNumber(event) {
    if (!rulers) return null;
    const rect = paper.getBoundingClientRect();
    return D.numberingHit(chart, layout, rulers,
      (event.clientX - rect.left) / layoutScale, (event.clientY - rect.top) / layoutScale, view);
  }

  function axisArea(axis, start, end) {
    return axis === "row"
      ? { top: start, bottom: end, left: 0, right: chart.cols - 1 }
      : { top: 0, bottom: chart.rows - 1, left: start, right: end };
  }

  function selectionAreas() {
    return selectedAxis?.areas ?? (selection ? [selection] : []);
  }

  function selectAxis(axis, anchor, focus, indices) {
    const first = Math.min(anchor, focus);
    const last = Math.max(anchor, focus);
    const sorted = indices
      ? [...indices].sort((a, b) => a - b)
      : Array.from({ length: last - first + 1 }, (_, offset) => first + offset);
    cursor = { ...cursor, [axis]: focus };
    hover = null;
    if (!sorted.length) {
      selectedAxis = selection = null;
      return;
    }
    const areas = [];
    let start = sorted[0];
    for (let i = 1; i <= sorted.length; i++) {
      if (sorted[i] === sorted[i - 1] + 1) continue;
      areas.push(axisArea(axis, start, sorted[i - 1]));
      start = sorted[i];
    }
    selectedAxis = { axis, anchor, focus, indices: new Set(sorted), areas };
    selection = axisArea(axis, sorted[0], sorted.at(-1));
  }

  function selectAxisFromPointer(number, event) {
    const axis = number.row != null ? "row" : "col";
    const index = number[axis];
    const previous = selectedAxis?.axis === axis ? selectedAxis : null;
    if (event.shiftKey) {
      selectAxis(axis, previous?.anchor ?? index, index);
    } else if (event.ctrlKey || event.metaKey) {
      const indices = new Set(previous?.indices);
      if (indices.has(index)) indices.delete(index);
      else indices.add(index);
      selectAxis(axis, index, indices.has(index) ? index : [...indices].at(-1) ?? index, indices);
    } else {
      selectAxis(axis, index, index);
      gesture = { type: "axis", pointer: event.pointerId, axis, anchor: index };
      canvas.setPointerCapture(event.pointerId);
    }
    setMode("select");
  }

  function extendAxisFromPointer({ axis, anchor }, event) {
    const end = pointerNumber(event)?.[axis] ?? pointerCell(event, true)[axis];
    if (end === selectedAxis?.focus) return false;
    selectAxis(axis, anchor, end);
    return true;
  }

  function insertNextToSelection(after) {
    if (!selectedAxis || gesture) return;
    const { axis, anchor, focus, indices } = selectedAxis;
    const row = axis === "row";
    const boundary = after ? (row ? selection.bottom : selection.right) + 1 : (row ? selection.top : selection.left);
    const next = M.insertLine(chart, axis, boundary);
    if (!next) {
      notify("На месте вставки проходит обозначение на несколько клеток. Выберите соседнюю границу.");
      return;
    }
    const previous = chart;
    chart = next;
    const adjust = (index) => index + Number(index >= boundary);
    selectAxis(axis, adjust(anchor), adjust(focus), [...indices].map(adjust));
    commit(previous, true);
  }

  function deleteSelectedColumn() {
    if (selectedAxis?.axis !== "col" || gesture) return;
    const next = M.deleteColumns(chart, selectedAxis.indices);
    if (!next) return;
    replaceChart(next);
    canvas.focus({ preventScroll: true });
  }

  function pointerCell(event, clamp = false) {
    if (!layout) return null;
    const rect = paper.getBoundingClientRect();
    let x = (event.clientX - rect.left) / layoutScale;
    let y = (event.clientY - rect.top) / layoutScale;
    if (chart.pinLabels) {
      const { left, right, top, bottom } = rulers.content;
      if (!clamp && (x < left || x >= right || y < top || y >= bottom)) return null;
      x = Math.min(right - .01, Math.max(left, x));
      y = Math.min(bottom - .01, Math.max(top, y));
    }
    const col = Math.floor((x - layout.x) / layout.cell);
    const row = Math.floor((y - layout.y) / layout.cell);
    if (clamp) return { row: Math.min(chart.rows - 1, Math.max(0, row)), col: Math.min(chart.cols - 1, Math.max(0, col)) };
    return row >= 0 && row < chart.rows && col >= 0 && col < chart.cols ? { row, col } : null;
  }

  function setRepeat(rect) {
    if (chart.showRepeat === Boolean(rect) && JSON.stringify(chart.repeat) === JSON.stringify(rect)) return;
    const previous = M.cloneChart(chart);
    chart.repeat = rect;
    chart.showRepeat = Boolean(rect);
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

  function useBlock(next, id = null) {
    block = next;
    activeBlock = id;
    mirrorX = false;
    mirrorY = false;
    setMode("paste");
  }

  function copySelection() {
    if (!selection) return;
    useBlock(copySelectedBlock(byId("copy-content").value));
    notify(`Скопировано: ${block.cells[0].length} × ${block.cells.length}`);
  }

  function copySelectedBlock(content = "both") {
    const blocks = selectionAreas().map((area) => M.copyBlock(chart, area, content));
    if (blocks.length === 1) return blocks[0];
    const cells = selectedAxis.axis === "row"
      ? blocks.flatMap((part) => part.cells)
      : blocks[0].cells.map((_, row) => blocks.flatMap((part) => part.cells[row]));
    const definitions = Object.assign({}, ...blocks.map((part) => part.definitions));
    return { cells, definitions, content };
  }

  function saveBlock() {
    const source = selection ? copySelectedBlock() : block;
    if (!source) return;
    const saved = { ...source, id: crypto.randomUUID() };
    library.blocks = [...library.blocks, saved];
    category = "mine";
    editingSymbols = false;
    useBlock(saved, saved.id);
    renderSymbols();
    notify("Фрагмент добавлен в «Пользовательские».");
    saveLibrary();
  }

  function fillSelection() {
    if (!selection) return;
    const areas = selectionAreas();
    let definition = applySymbol ? activeSymbol() : null;
    if (definition && !areas.some((area) => M.widthOf(definition) <= area.right - area.left + 1
      && M.heightOf(definition) <= area.bottom - area.top + 1)) {
      notify("Выбранное обозначение не помещается в выделенный участок.");
      definition = null;
    }
    if (!definition && !applyColor) return;
    const previous = M.cloneChart(chart);
    let changed = false;
    for (const area of areas) {
      if (M.fillArea(chart, area, definition, color, applyColor)) changed = true;
    }
    if (changed) commit(previous);
  }

  function eraseSelection() {
    if (!selection) return;
    const previous = M.cloneChart(chart);
    let changed = false;
    for (const area of selectionAreas()) {
      if (M.eraseBlock(chart, area)) changed = true;
    }
    if (changed) commit(previous);
  }

  function startStroke(tool, point, event) {
    const definition = tool === "brush" && applySymbol ? activeSymbol() : null;
    const stroke = {
      type: "stroke", tool, pointer: event?.pointerId, start: point, axis: null,
      clientX: event?.clientX, clientY: event?.clientY,
      definition, color, applyColor: tool === "brush" && applyColor, width: M.widthOf(definition), height: M.heightOf(definition),
    };
    updateStroke(stroke, point);
    return stroke;
  }

  function updateStroke(stroke, cell, event) {
    const { start, width, height } = stroke;
    const point = event && width === 1 && height === 1 ? constrainStroke(stroke, cell, event) : start;
    if (point.row === stroke.end?.row && point.col === stroke.end?.col) return point;
    stroke.end = point;
    const enabled = stroke.tool === "erase" || Boolean(stroke.definition || stroke.applyColor);
    const fits = start.col + width <= chart.cols && start.row + height <= chart.rows;
    stroke.area = enabled && fits ? M.bounds(start, { row: point.row + height - 1, col: point.col + width - 1 }) : null;
    stroke.preview = null;
    strokeFeedback = enabled ? { area: stroke.area, highlighted: true } : null;
    invalidate();
    return point;
  }

  function strokePreview(stroke) {
    if (!stroke.area) return chart;
    if (stroke.preview) return stroke.preview;
    const next = M.cloneChart(chart);
    const { top, bottom, left, right } = stroke.area;
    let changed = false;
    for (let row = top; row <= bottom; row += stroke.height) {
      for (let col = left; col <= right; col += stroke.width) {
        if (M.paint(next, { row, col }, stroke.tool, stroke.definition, stroke.color, true, stroke.applyColor)) changed = true;
      }
    }
    stroke.preview = changed ? next : chart;
    return stroke.preview;
  }

  function commitStroke(stroke) {
    const next = strokePreview(stroke);
    if (next === chart) return;
    const previous = chart;
    chart = next;
    commit(previous);
  }

  function constrainStroke(stroke, cell, event) {
    const { start } = stroke;
    if (!stroke.axis) {
      if (cell.row === start.row && cell.col === start.col) return cell;
      const horizontal = Math.abs(event.clientX - stroke.clientX);
      const vertical = Math.abs(event.clientY - stroke.clientY);
      stroke.axis = horizontal >= vertical ? "row" : "column";
    }
    return stroke.axis === "row" ? { row: start.row, col: cell.col } : { row: cell.row, col: start.col };
  }

  canvas.addEventListener("pointerdown", (event) => {
    if (gesture || (event.button !== 0 && event.button !== 1)) return;
    const number = event.button === 0 ? pointerNumber(event) : null;
    const panning = mode === "pan" || event.button === 1;
    const point = pointerCell(event);
    if (!number && !point && !panning) return;
    event.preventDefault();
    keyboard = false;
    keyboardSelectionAnchor = null;
    rememberPointer(event);
    canvas.focus({ preventScroll: true });
    strokeFeedback = null;
    if (number) {
      selectAxisFromPointer(number, event);
      return;
    }

    if (panning) {
      gesture = { type: "pan", pointer: event.pointerId, x: event.clientX, y: event.clientY, left: scroller.scrollLeft, top: scroller.scrollTop };
      canvas.setAttribute("data-panning", "");
    } else if (mode === "sample") {
      addColor(chart.cells[point.row][point.col].color);
    } else if (mode === "paste") {
      pasteAt(point);
    } else if (mode === "select" || mode === "repeat") {
      gesture = { type: mode, pointer: event.pointerId };
      selectionStart = point;
      selectedAxis = null;
      if (mode === "select") selection = M.bounds(point, point);
      updateTools();
    } else if (mode === "brush" || mode === "erase") {
      gesture = startStroke(mode, point, event);
    }
    if (gesture) canvas.setPointerCapture(event.pointerId);
    if (point) cursor = point;
    hover = point;
    requestPaint();
  });

  canvas.addEventListener("pointermove", (event) => {
    if (gesture && gesture.pointer !== event.pointerId) return;
    rememberPointer(event);
    if (gesture?.type === "pan") {
      scroller.scrollLeft = gesture.left - event.clientX + gesture.x;
      scroller.scrollTop = gesture.top - event.clientY + gesture.y;
      return;
    }
    keyboard = false;
    if (!gesture && strokeFeedback) strokeFeedback.highlighted = false;
    if (gesture?.type === "axis") {
      if (extendAxisFromPointer(gesture, event)) {
        updateTools();
        requestPaint();
      }
      return;
    }
    const cell = pointerCell(event, Boolean(gesture));
    const point = gesture?.type === "stroke" ? updateStroke(gesture, cell, event) : cell;
    hover = point;
    if (point) {
      cursor = point;
      if (gesture?.type === "select") selection = M.bounds(selectionStart, point);
    }
    requestPaint();
  });

  function finishGesture(event, cancelled = false) {
    if (gesture?.pointer !== event.pointerId) return;
    const complete = gesture;
    gesture = null;
    canvas.removeAttribute("data-panning");
    if (complete.type === "stroke") {
      if (cancelled) {
        strokeFeedback = null;
        invalidate();
      } else {
        updateStroke(complete, pointerCell(event, true), event);
        commitStroke(complete);
      }
    }
    if (complete.type === "repeat" && !cancelled) {
      setRepeat(M.bounds(selectionStart, pointerCell(event, true)));
    }
    if (complete.type === "select" && !cancelled) selection = M.bounds(selectionStart, pointerCell(event, true));
    if (complete.type === "axis") {
      if (cancelled) selectAxis(complete.axis, complete.anchor, complete.anchor);
      else extendAxisFromPointer(complete, event);
    }
    selectionStart = null;
    if (cancelled) pointer = null;
    else rememberPointer(event);
    hover = pointer ? pointerCell(pointer) : null;
    updateTools();
    requestPaint();
  }

  canvas.addEventListener("pointerup", finishGesture);
  canvas.addEventListener("pointercancel", (event) => finishGesture(event, true));
  canvas.addEventListener("lostpointercapture", (event) => finishGesture(event, true));
  canvas.addEventListener("pointerleave", () => {
    if (gesture) return;
    pointer = null;
    hover = null;
    if (strokeFeedback) strokeFeedback.highlighted = false;
    requestPaint();
  });
  canvas.addEventListener("focus", requestPaint);
  canvas.addEventListener("blur", requestPaint);
  scroller.addEventListener("scroll", invalidate, { passive: true });
  new ResizeObserver(invalidate).observe(scroller);

  function scrollToCursor() {
    if (!layout) return;
    const rect = paper.getBoundingClientRect();
    const area = scroller.getBoundingClientRect();
    const cell = layout.cell * layoutScale;
    const x = rect.left + layout.x * layoutScale + cursor.col * cell;
    const y = rect.top + layout.y * layoutScale + cursor.row * cell;
    const left = area.left + 8 + (chart.pinLabels ? layout.leftRail * layoutScale : 0);
    const right = area.left + scroller.clientWidth - 8 - (chart.pinLabels ? layout.rightRail * layoutScale : 0);
    const top = area.top + 8 + (chart.pinLabels ? layout.columnRail * layoutScale : 0);
    const bottom = area.top + scroller.clientHeight - 8 - (chart.pinLabels ? layout.columnRail * layoutScale : 0);
    if (x < left) scroller.scrollLeft -= left - x;
    if (x + cell > right) scroller.scrollLeft += x + cell - right;
    if (y < top) scroller.scrollTop -= top - y;
    if (y + cell > bottom) scroller.scrollTop += y + cell - bottom;
  }

  function useKeyboardTool() {
    keyboardSelectionAnchor = null;
    if (mode === "select" || mode === "repeat") {
      selectedAxis = null;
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
      addColor(chart.cells[cursor.row][cursor.col].color);
    } else if (mode === "brush" || mode === "erase") {
      commitStroke(startStroke(mode, cursor));
    }
    requestPaint();
  }

  const directions = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  function moveCursor([row, col], extend, toEdge) {
    const axis = selectedAxis?.axis;
    const extendCells = extend && mode === "select" && !axis;
    keyboardSelectionAnchor = extendCells ? keyboardSelectionAnchor ?? selectionStart ?? cursor : null;

    cursor = {
      row: Math.max(0, Math.min(chart.rows - 1, cursor.row + row * (toEdge ? chart.rows : 1))),
      col: Math.max(0, Math.min(chart.cols - 1, cursor.col + col * (toEdge ? chart.cols : 1))),
    };
    if (extendCells) {
      selectionStart = null;
      selection = M.bounds(keyboardSelectionAnchor, cursor);
      updateTools();
    } else if (extend && axis && (axis === "row" ? row : col)) {
      selectAxis(axis, selectedAxis.anchor, cursor[axis]);
      updateTools();
    }
    if (selectionStart && mode === "select") selection = M.bounds(selectionStart, cursor);
  }

  canvas.addEventListener("keydown", (event) => {
    if (event.metaKey || event.altKey || gesture) return;
    const direction = directions[event.key];
    const toEdge = direction && mode === "select" && event.ctrlKey && event.shiftKey;
    if (event.ctrlKey && !toEdge) return;
    if (!direction && event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    keyboard = true;
    pointer = null;
    hover = null;
    if (direction) {
      moveCursor(direction, event.shiftKey, toEdge);
      scrollToCursor();
      requestPaint();
    } else {
      useKeyboardTool();
    }
  });

  const shortcuts = { KeyB: "brush", KeyE: "erase", KeyV: "select", KeyR: "repeat", KeyI: "sample" };
  document.addEventListener("keydown", (event) => {
    const { code, target } = event;
    const command = event.ctrlKey || event.metaKey;
    const copyingSelection = command && code === "KeyC" && target === byId("copy-content");
    const editing = !copyingSelection && target.matches("input, select, textarea, [contenteditable]");
    if (event.defaultPrevented || byId("editor-page").hidden || document.querySelector("dialog[open]") || event.altKey || gesture) return;
    if (event.key === "Escape" && closeSelectionMenu(true)) {
      event.preventDefault();
      return;
    }
    if (editing) return;
    if (command) {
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
  byId("edit-symbols").addEventListener("click", () => { editingSymbols = !editingSymbols; renderSymbols(); });
  symbolPalette.addEventListener("dragstart", (event) => {
    const tile = event.target.closest(".symbol-button");
    if (!tile?.draggable || gesture) {
      event.preventDefault();
      return;
    }
    draggedTile = tile;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", paletteTileId(tile));
    tile.setAttribute("data-dragging", "");
  });
  symbolPalette.addEventListener("dragover", (event) => {
    if (!draggedTile) return;
    const target = event.target.closest(".symbol-button");
    if (dropTarget !== target) clearPaletteDrop();
    if (!target || target === draggedTile) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const { left, width } = target.getBoundingClientRect();
    dropTarget = target;
    dropTarget.dataset.drop = event.clientX >= left + width / 2 ? "after" : "before";
  });
  symbolPalette.addEventListener("dragleave", (event) => {
    if (!symbolPalette.contains(event.relatedTarget)) clearPaletteDrop();
  });
  symbolPalette.addEventListener("drop", (event) => {
    if (!draggedTile || !dropTarget?.contains(event.target)) return;
    event.preventDefault();
    movePaletteTile(draggedTile, dropTarget, dropTarget.dataset.drop === "after");
    endPaletteDrag();
  });
  symbolPalette.addEventListener("dragend", endPaletteDrag);
  symbolPalette.addEventListener("keydown", (event) => {
    if (editingSymbols || gesture || event.ctrlKey || event.altKey || event.metaKey || !event.shiftKey) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const tile = event.target.closest(".symbol-button");
    if (!tile) return;
    event.preventDefault();
    const after = event.key === "ArrowRight";
    const target = after ? tile.nextElementSibling : tile.previousElementSibling;
    if (target) {
      movePaletteTile(tile, target, after);
      tile.focus();
    }
  });
  symbolPalette.addEventListener("click", (event) => {
    const button = event.target.closest("[data-symbol], [data-block]");
    if (!button) return;
    const { symbol: id, block: fragment } = button.dataset;
    if (editingSymbols) {
      const order = library.symbolOrder[category];
      if (order) library.symbolOrder[category] = order.filter((item) => item !== paletteTileId(button));
      if (fragment) {
        library.blocks = library.blocks.filter((item) => item.id !== fragment);
        if (activeBlock === fragment) {
          activeBlock = null;
          block = null;
          setMode("brush");
        }
      } else {
        library.symbols = library.symbols.filter((item) => item.id !== id);
        if (M.symbolList.some((item) => item.id === id)) library.hiddenSymbols = [...library.hiddenSymbols, id];
        if (symbol === id) {
          symbol = visibleSymbols().find((item) => item.category === category)?.id ?? "";
        }
      }
      saveLibrary();
      renderSymbols();
      updateTools();
      requestPaint();
      return;
    }
    if (fragment) {
      useBlock(library.blocks.find((item) => item.id === fragment), fragment);
      return;
    }
    symbol = id;
    applySymbol = true;
    if (mode === "select") {
      updateTools();
      requestPaint();
    } else {
      setMode("brush");
    }
  });

  let addingCategory;
  let symbolDialogRevision = 0;
  byId("add-symbol").addEventListener("click", () => {
    addingCategory = category;
    symbolDialogRevision++;
    byId("symbol-form").reset();
    byId("symbol-error").textContent = "";
    byId("symbol-dialog").showModal();
  });
  async function prepareImage(file) {
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      const scale = Math.min(1, 192 / Math.max(image.naturalWidth, image.naturalHeight));
      const bitmap = document.createElement("canvas");
      bitmap.width = Math.max(1, Math.round(image.naturalWidth * scale));
      bitmap.height = Math.max(1, Math.round(image.naturalHeight * scale));
      bitmap.getContext("2d").drawImage(image, 0, 0, bitmap.width, bitmap.height);
      return bitmap.toDataURL("image/png");
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  byId("symbol-form").addEventListener("submit", async (event) => {
    if (event.submitter?.value === "cancel") return;
    event.preventDefault();
    const submit = byId("confirm-symbol");
    const dialog = byId("symbol-dialog");
    const error = byId("symbol-error");
    const data = new FormData(event.target);
    const destination = addingCategory;
    const revision = symbolDialogRevision;
    submit.disabled = true;
    error.textContent = "";
    try {
      const file = data.get("image");
      if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) throw new Error();
      const item = M.readDefinition({
        id: `user-${crypto.randomUUID()}`, category: destination, label: data.get("label"),
        width: Number(data.get("width")), height: Number(data.get("height")), image: await prepareImage(file),
      });
      if (!item) throw new Error();
      if (!dialog.open || revision !== symbolDialogRevision) return;
      library.symbols = [...library.symbols, item];
      symbol = item.id;
      category = destination;
      applySymbol = true;
      editingSymbols = false;
      if (mode !== "select") setMode("brush");
      saveLibrary();
      renderSymbols();
      updateTools();
      requestPaint();
      dialog.close();
    } catch {
      if (revision === symbolDialogRevision) error.textContent = "Выберите изображение PNG, JPEG, WebP или GIF.";
    } finally {
      submit.disabled = false;
    }
  });
  byId("toggle-colors").addEventListener("click", () => {
    library.showColors = !library.showColors;
    showColorPanel();
    saveLibrary();
    if (!library.showColors && mode === "sample") setMode("brush");
  });
  byId("colors").addEventListener("click", (event) => {
    const button = event.target.closest("[data-color]");
    if (!button) return;
    if (editingColors) removeColor(button.dataset.color);
    else setColor(button.dataset.color || null);
  });
  byId("edit-colors").addEventListener("click", () => { editingColors = !editingColors; renderColors(); });
  const colorPicker = byId("custom-color");
  const colorHex = byId("hex-color");
  function inputColor(value) {
    const hex = value.startsWith("#") ? value : `#${value}`;
    return M.validColor(hex) ? hex.toLowerCase() : null;
  }
  byId("add-color").addEventListener("click", () => {
    colorPicker.value = color ?? "#bba7ea";
    colorHex.value = colorPicker.value;
    byId("color-dialog").showModal();
  });
  colorPicker.addEventListener("input", () => { colorHex.value = colorPicker.value; });
  colorHex.addEventListener("input", () => {
    const value = inputColor(colorHex.value);
    if (value) colorPicker.value = value;
  });
  byId("color-form").addEventListener("submit", (event) => {
    if (event.submitter?.value === "cancel") return;
    event.preventDefault();
    const value = inputColor(colorHex.value);
    if (!value) return;
    addColor(value);
    byId("color-dialog").close();
  });
  byId("eyedropper").addEventListener("click", () => setMode(mode === "sample" ? "brush" : "sample"));
  byId("apply-symbol").addEventListener("change", (event) => { applySymbol = event.target.checked; updateTools(); requestPaint(); });
  byId("apply-color").addEventListener("change", (event) => { applyColor = event.target.checked; updateTools(); requestPaint(); });
  byId("zoom-out").addEventListener("click", () => setZoom(zoom / zoomStep));
  byId("zoom-in").addEventListener("click", () => setZoom(zoom * zoomStep));
  byId("zoom-reset").addEventListener("click", () => setZoom(1));
  byId("undo").addEventListener("click", () => moveThroughHistory(undo, redo));
  byId("redo").addEventListener("click", () => moveThroughHistory(redo, undo));
  const selectionTools = byId("selection-tools");
  selectionMenu.addEventListener("click", () => {
    if (!closeSelectionMenu()) selectionMenu.setAttribute("aria-expanded", "true");
  });
  document.addEventListener("pointerdown", (event) => {
    if (!selectionTools.contains(event.target)) closeSelectionMenu();
  });
  selectionActions.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (button && button.id !== "mirror-horizontal" && button.id !== "mirror-vertical") closeSelectionMenu(true);
  });
  byId("copy-content").addEventListener("change", (event) => {
    const { value, selectedOptions } = event.currentTarget;
    const icon = value === "symbols" ? "knit-stitch" : value === "colors" ? "palette" : "layers";
    byId("copy-layer-icon").innerHTML = D.icon(icon);
    byId("copy-layer").title = `Что копировать — ${selectedOptions[0].textContent.toLowerCase()}`;
  });
  byId("insert-before").addEventListener("click", () => insertNextToSelection(false));
  byId("insert-after").addEventListener("click", () => insertNextToSelection(true));
  byId("delete-column").addEventListener("click", deleteSelectedColumn);
  byId("fill-selection").addEventListener("click", fillSelection);
  byId("save-block").addEventListener("click", saveBlock);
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
      byId("edge-error").textContent = `После изменения должно остаться от 1 до ${M.maxSize} рядов и петель.`;
      return;
    }
    if (Object.values(deltas).some(Boolean)) replaceChart(resized);
    byId("edge-dialog").close();
  });
  for (const [id, prop] of [["odd-rows", "oddRows"], ["repeat-visible", "showRepeat"], ["legend-visible", "showLegend"]]) {
    byId(id).addEventListener("change", (event) => {
      const previous = M.cloneChart(chart);
      chart[prop] = event.target.checked;
      commit(previous);
    });
  }

  byId("row-label-mode").addEventListener("change", (event) => {
    const previous = M.cloneChart(chart);
    chart.rowLabelMode = event.target.value;
    commit(previous);
  });
  byId("pin-labels").addEventListener("click", () => {
    const previous = M.cloneChart(chart);
    chart.pinLabels = !chart.pinLabels;
    commit(previous);
  });

  byId("clear-repeat").addEventListener("click", () => {
    setRepeat(null);
    if (mode === "repeat") setMode("brush");
  });

  byId("new-project").addEventListener("click", () => byId("new-dialog").showModal());
  byId("new-form").addEventListener("submit", (event) => {
    if (event.submitter?.value === "cancel") return;
    event.preventDefault();
    const data = new FormData(event.target);
    replaceChart(M.newChart(String(data.get("title")), Number(data.get("rows")), Number(data.get("cols"))), newProjectId());
    byId("new-dialog").close();
    setZoom(1);
  });
  byId("help").addEventListener("click", () => byId("help-dialog").showModal());
  let knitTools;
  function openKnitTool(button, open) {
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        const tools = await (knitTools ??= import("./knit-preview.mjs?v=3")
          .then(({ setup }) => setup((next) => {
            replaceChart(next, newProjectId());
            setZoom(1);
            notify("Схема открыта. К предыдущей можно вернуться через «Отменить».");
          }))
          .catch((error) => {
            knitTools = undefined;
            throw error;
          }));
        button.disabled = false;
        if (document.activeElement === document.body) button.focus();
        if (!document.querySelector("dialog[open]")) open(tools);
      } catch {
        notify("Не удалось открыть предпросмотр или коллекцию. Попробуйте ещё раз.");
      } finally {
        button.disabled = false;
        if (document.activeElement === document.body && !document.querySelector("dialog[open]")) button.focus();
      }
    });
  }
  openKnitTool(byId("open-patterns"), (tools) => tools.openPatterns());
  openKnitTool(byId("open-knit-preview"), (tools) => {
    let region = selection;
    if (selectionAreas().length > 1) {
      const { cells, definitions } = copySelectedBlock();
      region = { ...chart, cells, definitions, rows: cells.length, cols: cells[0].length };
    }
    tools.openPreview(chart, region);
  });
  function savedProjectRow({ name, detail, active, openProject, deleteProject }) {
    const row = document.createElement("li");
    const open = document.createElement("button");
    open.type = "button";
    open.className = "button quiet saved-project-open";
    if (active) open.setAttribute("aria-current", "true");
    const title = document.createElement("span");
    title.className = "saved-project-name";
    title.textContent = name;
    open.append(title);
    if (detail) {
      const label = document.createElement("span");
      label.className = "saved-project-detail";
      label.textContent = detail;
      open.append(label);
    }
    open.addEventListener("click", openProject);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "icon-button saved-project-delete";
    remove.title = `Удалить схему «${name}»`;
    remove.setAttribute("aria-label", remove.title);
    remove.setAttribute("aria-haspopup", "dialog");
    const icon = document.createElement("span");
    icon.dataset.icon = "trash";
    icon.innerHTML = D.icon("trash");
    remove.append(icon);
    remove.addEventListener("click", deleteProject);
    row.append(open, remove);
    return row;
  }

  function confirmProjectDeletion(chooser, name, note) {
    const dialog = byId("delete-project-dialog");
    byId("delete-project-message").textContent = `Вы уверены, что хотите удалить схему «${name}»?`;
    byId("delete-project-note").textContent = note;
    dialog.returnValue = "";
    return new Promise((resolve) => {
      const cancel = () => dialog.close();
      chooser.addEventListener("close", cancel, { once: true });
      dialog.addEventListener("close", () => {
        chooser.removeEventListener("close", cancel);
        resolve(chooser.open && dialog.returnValue === "delete");
      }, { once: true });
      dialog.showModal();
    });
  }

  const editorChooser = byId("editor-open-dialog");
  const editorChooserTitle = byId("editor-open-title");
  const closeEditorChooser = editorChooser.querySelector("[data-close]");
  const editorOpenOptions = byId("editor-open-options");
  const editorUpload = byId("editor-upload-json");
  const editorOpenError = byId("editor-open-error");
  const editorSavedTitle = byId("editor-saved-title");
  const editorProjectList = byId("editor-projects");
  let editorProjectBusy = false;

  function renderEditorProjects() {
    editorProjectList.replaceChildren(...projects.slice().reverse().map(({ id, name }) => savedProjectRow({
      name,
      active: id === chartId,
      openProject: () => runEditorProjectAction(async () => {
        if (id !== chartId) {
          replaceChart(M.loadChart(await storage.read(projectKey(id))), id);
          setZoom(1);
        }
        editorChooser.close();
      }, "Не удалось открыть сохранённую схему."),
      deleteProject: async () => {
        if (!await confirmProjectDeletion(editorChooser, name, "Схема будет удалена из сохранённых в редакторе.")) return;
        await runEditorProjectAction(() => deleteEditorProject(id), "Не удалось удалить схему. Попробуйте ещё раз.");
        if (editorChooser.open && !editorProjectList.contains(document.activeElement)) {
          const emptyListFocus = editorUpload.hidden ? closeEditorChooser : editorUpload;
          (editorProjectList.querySelector("button") ?? emptyListFocus).focus();
        }
      },
    })));
    byId("editor-saved-empty").hidden = Boolean(projects.length);
  }

  async function runEditorProjectAction(action, failure) {
    if (editorProjectBusy) return;
    const focused = document.activeElement;
    editorProjectBusy = editorOpenOptions.disabled = closeEditorChooser.disabled = true;
    editorOpenError.textContent = "";
    try {
      await action();
    } catch {
      editorOpenError.textContent = failure;
    } finally {
      editorProjectBusy = editorOpenOptions.disabled = closeEditorChooser.disabled = false;
      if (editorChooser.open && focused?.isConnected) focused.focus();
    }
  }

  async function deleteEditorProject(id) {
    const isActive = id === chartId;
    const index = await storage.update(projectsKey, (previous) => {
      const remaining = (previous?.projects ?? []).filter((project) => project.id !== id);
      const active = previous?.active === id ? remaining.at(-1)?.id : previous?.active;
      return { value: { active, projects: remaining }, removals: [projectKey(id)] };
    });
    projects = index.projects;
    for (const history of [undo, redo]) {
      for (let index = history.length - 1; index >= 0; index--) {
        if (history[index].id === id) history.splice(index, 1);
      }
    }
    if (isActive) {
      const nextId = index.active;
      let next;
      if (nextId) {
        try { next = M.loadChart(await storage.read(projectKey(nextId))); } catch { /* Open a blank chart if the next one is unavailable. */ }
      }
      chartId = next ? nextId : newProjectId();
      chart = next ?? M.newChart("Новая схема", 14, 18);
      resetChartSelection();
      syncDocument();
      setZoom(1);
      chartSaved = true;
      updateSaveStatus();
    } else {
      updateTools();
    }
    renderEditorProjects();
  }

  function openEditorChooser(projectsOnly) {
    editorChooser.toggleAttribute("data-projects-only", projectsOnly);
    editorChooserTitle.textContent = projectsOnly ? "Схемы в работе" : "Открыть схему";
    editorOpenOptions.setAttribute("aria-label", projectsOnly ? "Сохранённые схемы" : "Источники схем");
    editorUpload.hidden = editorSavedTitle.hidden = projectsOnly;
    editorOpenError.textContent = "";
    renderEditorProjects();
    editorChooser.showModal();
    runEditorProjectAction(async () => {
      const index = await storage.read(projectsKey);
      if (!Array.isArray(index?.projects) || !editorChooser.open) return;
      projects = index.projects;
      for (const { id } of projects) knownProjects.add(id);
      renderEditorProjects();
    }, "Не удалось прочитать список сохранённых схем.");
  }

  byId("open-project").addEventListener("click", () => openEditorChooser(false));
  byId("open-editor-projects").addEventListener("click", () => openEditorChooser(true));
  editorChooser.addEventListener("cancel", (event) => {
    if (editorProjectBusy) event.preventDefault();
  });
  window.addEventListener("hashchange", () => {
    if (location.hash === "#knitting") editorChooser.close();
  });
  editorUpload.addEventListener("click", () => byId("import-file").click());
  byId("import-file").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 64000000) { notify("Файл проекта слишком большой."); return; }
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      notify("Не удалось прочитать файл JSON.");
      return;
    }
    try {
      const imported = M.loadChart(data);
      const newSymbols = Object.values(imported.definitions)
        .filter(({ id }) => !library.symbols.some((item) => item.id === id));
      if (newSymbols.length) {
        library.symbols = [...library.symbols, ...newSymbols];
        saveLibrary();
        renderSymbols();
      }
      replaceChart(imported, newProjectId());
      setZoom(1);
      editorChooser.close();
      notify("Схема открыта.");
    } catch (error) {
      notify(error.message);
    }
  });

  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  const exportDialog = byId("export-dialog");
  const exportError = byId("export-error");
  const exportNote = byId("export-note");
  const exportFormats = {
    png: { button: byId("download-png"), type: "image/png", label: "Изображение PNG" },
    json: { button: byId("download-json"), type: "application/json", label: "Проект JSON" },
  };
  const downloadNote = "Этот браузер использует обычные загрузки. Чтобы выбрать папку, включите запрос места сохранения в настройках загрузок браузера, если он доступен.";
  let downloadOnly = false;

  function canChooseSaveLocation() {
    return window.self === window.top && typeof window.showSaveFilePicker === "function";
  }

  async function exportBlob(extension) {
    if (extension === "json") {
      return new Blob([JSON.stringify(M.serializeChart(chart))], { type: exportFormats.json.type });
    }
    const image = await D.exportCanvas(M.cloneChart(chart));
    const blob = await new Promise((resolve) => image.toBlob(resolve, exportFormats.png.type));
    if (!blob) throw new Error("Не удалось создать PNG. Попробуйте ещё раз.");
    return blob;
  }

  async function exportFile(extension) {
    const { button, type, label } = exportFormats[extension];
    if (button.disabled) return;
    for (const format of Object.values(exportFormats)) format.button.disabled = true;
    exportError.textContent = "";
    const title = chart.title.replace(/[^\p{L}\p{N} _.-]/gu, "_").trim().replace(/^\.+|\.+$/g, "");
    const filename = `${title || "схема"}.${extension}`;
    let handle;
    try {
      if (!downloadOnly && canChooseSaveLocation()) {
        try {
          // The picker must run from the click, before rendering or encoding a PNG.
          handle = await window.showSaveFilePicker({
            id: "petlya-export", suggestedName: filename,
            types: [{ description: label, accept: { [type]: [`.${extension}`] } }],
          });
        } catch (failure) {
          if (failure.name === "AbortError") return;
          if (failure.name !== "SecurityError" && failure.name !== "NotAllowedError") throw failure;
          exportNote.textContent = downloadNote;
          // Let the user make a deliberate download when the picker is blocked.
          downloadOnly = true;
          exportError.textContent = "Диалог сохранения недоступен. Нажмите на формат ещё раз для обычной загрузки.";
          return;
        }
      }
      const blob = await exportBlob(extension);
      if (handle) {
        const writable = await handle.createWritable();
        try {
          await writable.write(blob);
          await writable.close();
        } catch (failure) {
          await writable.abort().catch(() => {});
          throw failure;
        }
        notify("Файл сохранён.");
      } else {
        download(blob, filename);
      }
      exportDialog.close();
    } catch (failure) {
      exportError.textContent = handle && failure instanceof DOMException
        ? "Не удалось записать файл. Проверьте доступ к папке и попробуйте ещё раз."
        : failure.message || "Не удалось сохранить файл. Попробуйте ещё раз.";
    } finally {
      for (const format of Object.values(exportFormats)) format.button.disabled = false;
    }
  }

  byId("export-project").addEventListener("click", () => {
    exportError.textContent = "";
    downloadOnly = false;
    exportNote.textContent = canChooseSaveLocation()
      ? "Выберите формат, затем укажите папку и имя файла."
      : downloadNote;
    exportDialog.showModal();
  });
  for (const [extension, { button }] of Object.entries(exportFormats)) {
    button.addEventListener("click", () => exportFile(extension));
  }

  D.watchImages(invalidate);
  showColorPanel();
  renderSymbols();
  renderColors();
  syncDocument();
  if (migrateChart || saved.initialize) save();
  import("./knit-follow.mjs?v=7").then(({ initKnitFollow }) => initKnitFollow({
    storage,
    getChart: () => M.cloneChart(chart),
    serializeChart: M.serializeChart,
    loadChart: M.loadChart,
    emptyCellSymbol: M.emptyCellSymbol,
    exportCanvas: D.exportCanvas,
    icon: D.icon,
    download,
    savedProjectRow,
    confirmProjectDeletion,
  })).catch(() => {
    const button = byId("open-knit-follow");
    button.title = "Режим вязания не загрузился. Обновите страницу.";
  });
})();
