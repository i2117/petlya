"use strict";

const ChartModel = (() => {
  const maxSize = 500;
  const emptyCellSymbol = "no-stitch";
  const rowLabelModes = ["left", "right", "both", "even-left", "odd-left"];
  const basicSymbols = [
    { id: "knit", label: "Лицевая петля" },
    { id: "purl", label: "Изнаночная петля" },
    { id: "purl-line", label: "Изнаночная петля (черта)" },
    { id: "yarn-over", label: "Накид" },
    { id: emptyCellSymbol, label: "Пустая клетка" },
  ].map((symbol) => ({ ...symbol, category: "basic" }));

  const legacyBasics = [
    { id: "k2tog", label: "Две вместе вправо", mirror: "ssk" },
    { id: "ssk", label: "Две вместе влево", mirror: "k2tog" },
    { id: "centered", label: "Три вместе, центральная сверху" },
    { id: "m1r", label: "Прибавка вправо", mirror: "m1l" },
    { id: "m1l", label: "Прибавка влево", mirror: "m1r" },
    { id: "slip", label: "Снятая петля" },
    { id: "twisted", label: "Скрещённая лицевая" },
    { id: "edge", label: "Кромочная петля" },
  ];
  // Source rectangles in the two submitted symbol sheets.
  const sheetSymbols = [
    { key: "loop-line", label: "Петля с нижней чертой", crop: [109, 14, 82, 91] },
    { key: "loop", label: "Петля", crop: [109, 118, 82, 80] },
    { key: "fork-right", label: "Развилка вправо", crop: [100, 221, 99, 85], mirror: "fork-left" },
    { key: "fork-right-line", label: "Развилка вправо с нижней чертой", crop: [97, 321, 101, 88], mirror: "fork-left-line" },
    { key: "fork-left", label: "Развилка влево", crop: [97, 421, 102, 86], mirror: "fork-right" },
    { key: "fork-left-line", label: "Развилка влево с нижней чертой", crop: [96, 521, 102, 90], mirror: "fork-right-line" },
    { key: "triple", label: "Три ветви по центру", crop: [88, 623, 118, 82] },
    { key: "triple-line", label: "Три ветви с нижней чертой", crop: [89, 722, 116, 86] },
    { key: "triple-right", label: "Три ветви с наклоном вправо", crop: [106, 820, 87, 87], mirror: "triple-left" },
    { key: "triple-right-line", label: "Три ветви вправо с нижней чертой", crop: [107, 923, 92, 97], mirror: "triple-left-line" },
    { key: "triple-left", label: "Три ветви с наклоном влево", crop: [102, 1033, 92, 90], mirror: "triple-right" },
    { key: "triple-left-line", label: "Три ветви влево с нижней чертой", crop: [99, 1138, 97, 100], mirror: "triple-right-line" },
    { key: "angle-right-line", label: "Угол вправо с верхней чертой", crop: [75, 9, 102, 90], mirror: "angle-left-line", sheet: 2 },
    { key: "angle-right", label: "Угол вправо", crop: [74, 113, 102, 86], mirror: "angle-left", sheet: 2 },
    { key: "angle-left-line", label: "Угол влево с верхней чертой", crop: [75, 211, 101, 88], mirror: "angle-right-line", sheet: 2 },
    { key: "angle-left", label: "Угол влево", crop: [74, 314, 99, 85], mirror: "angle-right", sheet: 2 },
  ].map(({ key, label, crop, mirror, sheet = 1 }) => ({
    id: `sheet-${key}`, label, crop, category: "basic", image: `stitches/basic-sheet-${sheet}.png`,
    ...(mirror ? { mirror: `sheet-${mirror}` } : {}),
  }));

  // Keep rendering the original symbols in charts and fragments saved by earlier releases.
  const legacyCables = [2, 4, 6].flatMap((width) => [
    { id: `cable-${width}-left`, label: `Коса ${width / 2} × ${width / 2} влево`, width, mirror: `cable-${width}-right`, direction: "left" },
    { id: `cable-${width}-right`, label: `Коса ${width / 2} × ${width / 2} вправо`, width, mirror: `cable-${width}-left`, direction: "right" },
  ]);
  const attachedCables = Array.from({ length: 19 }, (_, index) => {
    const number = index + 1;
    const monochrome = number >= 13;
    return {
      id: `cable-image-${number}`,
      label: monochrome ? `Коса ${number}` : "",
      category: "cables",
      image: `stitches/cable-${String(number).padStart(2, "0")}.png`,
      monochrome,
    };
  });
  const symbolList = [...basicSymbols, ...sheetSymbols, ...attachedCables];
  const builtinList = [...symbolList, ...legacyBasics, ...legacyCables];
  const builtins = Object.fromEntries(builtinList.map((symbol) => [symbol.id, symbol]));
  const categories = ["basic", "cables", "mine"];
  const imagePattern = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;
  const idPattern = /^user-[a-f0-9-]{36}$/;
  const colorPattern = /^#[0-9a-f]{6}$/i;
  const blank = Object.freeze({ symbol: "", color: null, offset: 0 });
  const validSize = (value) => Number.isInteger(value) && value >= 1 && value <= maxSize;
  const validColor = (value) => typeof value === "string" && colorPattern.test(value);
  const widthOf = (definition) => definition?.width ?? 1;
  const heightOf = (definition) => definition?.height ?? 1;

  function definitionFor(id, definitions) {
    if (Object.hasOwn(builtins, id)) return builtins[id];
    return definitions && Object.hasOwn(definitions, id) ? definitions[id] : undefined;
  }

  function readDefinition(data) {
    if (typeof data?.id !== "string" || !idPattern.test(data.id)
      || !categories.includes(data.category) || !validSize(data.width) || !validSize(data.height)
      || typeof data.image !== "string" || data.image.length > 260000 || !imagePattern.test(data.image)) return null;
    return {
      id: data.id, label: typeof data.label === "string" ? data.label.trim().slice(0, 80) : "",
      category: data.category, width: data.width, height: data.height, image: data.image,
    };
  }

  function readDefinitions(data) {
    const definitions = {};
    if (Array.isArray(data)) {
      for (const item of data) {
        const definition = readDefinition(item);
        if (definition) definitions[definition.id] = definition;
      }
    }
    return definitions;
  }

  function usedDefinitions(cells, definitions) {
    const result = {};
    if (!Object.keys(definitions).length) return result;
    for (const row of cells) {
      for (const { symbol } of row) {
        if (Object.hasOwn(definitions, symbol)) result[symbol] = definitions[symbol];
      }
    }
    return result;
  }

  function newChart(title, rows, cols) {
    return {
      app: "petlya", version: 1,
      title: title.trim().slice(0, 80) || "Новая схема",
      rows, cols, oddRows: false, rowLabelMode: "right", pinLabels: false, showRepeat: false, showLegend: true, repeat: null, definitions: {},
      cells: Array.from({ length: rows }, () => Array(cols).fill(blank)),
    };
  }

  function sampleChart() {
    const chart = newChart("Ажурные ромбы", 14, 18);
    chart.oddRows = true;
    chart.showRepeat = true;
    chart.repeat = { top: 1, bottom: 12, left: 2, right: 8 };

    const shades = ["#eae1fa", "#ded0f8", "#c7b3ed", "#ded0f8"];
    for (let row = 0; row < chart.rows; row++) {
      placeSymbol(chart, row, 0, builtins["purl-line"]);
      placeSymbol(chart, row, 17, builtins["purl-line"]);
      if (row === 0 || row === 13) {
        for (let col = 1; col < 17; col++) placeSymbol(chart, row, col, col % 2 ? builtins.purl : builtins.knit);
      }
    }
    for (const center of [5, 12]) {
      for (let row = 1; row < 13; row++) {
        const angle = Math.min(row - 1, 12 - row);
        const spread = [1, 1, 2, 2, 3, 3][angle];
        for (let col = center - spread; col <= center + spread; col++) {
          const color = shades[Math.min(3, Math.abs(center - col))];
          chart.cells[row][col] = { ...blank, color };
        }
        placeSymbol(chart, row, center - spread, builtins["yarn-over"]);
        placeSymbol(chart, row, center + spread, builtins["yarn-over"]);
        if (spread === 1) {
          placeSymbol(chart, row, center, builtins["sheet-triple"]);
        } else {
          placeSymbol(chart, row, center - spread + 1, row < 7 ? builtins["sheet-fork-right"] : builtins["sheet-fork-left"]);
          placeSymbol(chart, row, center + spread - 1, row < 7 ? builtins["sheet-fork-left"] : builtins["sheet-fork-right"]);
          if (spread === 3) placeSymbol(chart, row, center, builtins["purl"]);
        }
      }
    }
    return chart;
  }

  function withoutSymbol(cell) {
    return cell.color === null ? blank : { ...blank, color: cell.color };
  }

  function normalizeCells(cells, definitions) {
    const rows = cells.length;
    const cols = cells[0].length;
    const anchors = new Set();
    for (const [row, cellsInRow] of cells.entries()) {
      for (const [col, cell] of cellsInRow.entries()) {
        if (!cell.symbol || cell.offset || cell.rowOffset) continue;
        const definition = definitionFor(cell.symbol, definitions);
        const width = widthOf(definition);
        const height = heightOf(definition);
        if (!definition || col + width > cols || row + height > rows) continue;
        let complete = true;
        for (let dy = 0; dy < height && complete; dy++) {
          for (let dx = 0; dx < width && complete; dx++) {
            const part = cells[row + dy][col + dx];
            complete = part.symbol === cell.symbol && part.offset === dx && (part.rowOffset ?? 0) === dy
              && Boolean(part.flipX) === Boolean(cell.flipX) && Boolean(part.flipY) === Boolean(cell.flipY);
          }
        }
        if (complete) anchors.add(row * cols + col);
      }
    }
    for (const [row, cellsInRow] of cells.entries()) {
      for (const [col, cell] of cellsInRow.entries()) {
        if (!cell.symbol) continue;
        const y = row - (cell.rowOffset ?? 0);
        const x = col - cell.offset;
        const anchor = cells[y]?.[x];
        const definition = definitionFor(cell.symbol, definitions);
        if (anchor?.symbol !== cell.symbol || !anchors.has(y * cols + x)
          || cell.offset >= widthOf(definition) || (cell.rowOffset ?? 0) >= heightOf(definition)) {
          cellsInRow[col] = withoutSymbol(cell);
        }
      }
    }
    return cells;
  }

  function loadCells(data, rows, cols, definitions) {
    if (!Array.isArray(data) || data.length !== rows) throw new Error("В JSON-файле повреждена сетка схемы.");
    return normalizeCells(data.map((row) => {
      if (!Array.isArray(row) || row.length !== cols) throw new Error("В JSON-файле повреждена сетка схемы.");
      return row.map((cell) => {
        const color = validColor(cell?.color) ? cell.color.toLowerCase() : null;
        const definition = definitionFor(cell?.symbol, definitions);
        if (!definition) return withoutSymbol({ color });
        const offset = Number.isInteger(cell.offset) && cell.offset >= 0 && cell.offset < widthOf(definition) ? cell.offset : 0;
        const rowOffset = Number.isInteger(cell.rowOffset) && cell.rowOffset > 0 && cell.rowOffset < heightOf(definition) ? cell.rowOffset : 0;
        return {
          symbol: definition.id, color, offset,
          ...(rowOffset ? { rowOffset } : {}),
          ...(definition.image && cell.flipX === true ? { flipX: true } : {}),
          ...(definition.image && cell.flipY === true ? { flipY: true } : {}),
        };
      });
    }), definitions);
  }

  function loadChart(data) {
    if (data?.app !== "petlya" || data.version !== 1 || !validSize(data.rows) || !validSize(data.cols)
      || typeof data.title !== "string") {
      throw new Error("Выберите JSON-проект, сохранённый в редакторе «Петля».");
    }
    const chart = newChart(data.title, data.rows, data.cols);
    chart.oddRows = data.oddRows === true;
    if (rowLabelModes.includes(data.rowLabelMode)) chart.rowLabelMode = data.rowLabelMode;
    chart.pinLabels = data.pinLabels === true;
    chart.showLegend = data.showLegend !== false;
    if (data.repeat && ["top", "bottom", "left", "right"].every((key) => Number.isInteger(data.repeat[key]))) {
      chart.repeat = intersect(data.repeat, chart.rows, chart.cols);
    }
    chart.showRepeat = data.showRepeat === true && Boolean(chart.repeat);
    chart.definitions = readDefinitions(data.definitions);
    chart.cells = loadCells(data.cells, chart.rows, chart.cols, chart.definitions);
    return chart;
  }

  function serializeChart(chart) {
    return { ...chart, definitions: Object.values(usedDefinitions(chart.cells, chart.definitions)) };
  }

  function cloneChart(chart) {
    return { ...chart, cells: chart.cells.map((row) => row.slice()) };
  }

  function bounds(first, second) {
    return {
      top: Math.min(first.row, second.row), bottom: Math.max(first.row, second.row),
      left: Math.min(first.col, second.col), right: Math.max(first.col, second.col),
    };
  }

  function intersect(rect, rows, cols) {
    const top = Math.max(0, rect.top);
    const bottom = Math.min(rows - 1, rect.bottom);
    const left = Math.max(0, rect.left);
    const right = Math.min(cols - 1, rect.right);
    return top <= bottom && left <= right ? { top, bottom, left, right } : null;
  }

  function clearSymbol(chart, row, col) {
    const cell = chart.cells[row][col];
    if (!cell.symbol) return false;
    const definition = definitionFor(cell.symbol, chart.definitions);
    const top = row - (cell.rowOffset ?? 0);
    const left = col - cell.offset;
    for (let y = top; y < top + heightOf(definition); y++) {
      for (let x = left; x < left + widthOf(definition); x++) {
        chart.cells[y][x] = withoutSymbol(chart.cells[y][x]);
      }
    }
    return true;
  }

  function placeSymbol(chart, row, col, definition) {
    const width = widthOf(definition);
    const height = heightOf(definition);
    if (col + width > chart.cols || row + height > chart.rows) return false;
    const current = chart.cells[row][col];
    if (current.symbol === definition.id && !current.offset && !current.rowOffset && !current.flipX && !current.flipY) return false;
    for (let dy = 0; dy < height; dy++) {
      for (let dx = 0; dx < width; dx++) clearSymbol(chart, row + dy, col + dx);
    }
    for (let dy = 0; dy < height; dy++) {
      for (let dx = 0; dx < width; dx++) {
        chart.cells[row + dy][col + dx] = {
          ...chart.cells[row + dy][col + dx], symbol: definition.id, offset: dx,
          ...(dy ? { rowOffset: dy } : {}),
        };
      }
    }
    if (!Object.hasOwn(builtins, definition.id) && !Object.hasOwn(chart.definitions, definition.id)) {
      chart.definitions = { ...chart.definitions, [definition.id]: definition };
    }
    return true;
  }

  function fillColor(chart, { top, bottom, left, right }, color) {
    let changed = false;
    for (let row = top; row <= bottom; row++) {
      const line = chart.cells[row];
      for (let col = left; col <= right; col++) {
        if (line[col].color !== color) {
          line[col] = { ...line[col], color };
          changed = true;
        }
      }
    }
    return changed;
  }

  function paint(chart, point, mode, definition, color, applySymbol, applyColor) {
    const { row, col } = point;
    if (mode === "erase") {
      const line = chart.cells[row];
      const changed = clearSymbol(chart, row, col) || line[col].color !== null;
      line[col] = blank;
      return changed;
    }
    const stamp = applySymbol && definition;
    const width = widthOf(stamp);
    const height = heightOf(stamp);
    if (col + width > chart.cols || row + height > chart.rows) return false;
    const stamped = Boolean(stamp && placeSymbol(chart, row, col, stamp));
    const colored = applyColor && fillColor(chart, { top: row, bottom: row + height - 1, left: col, right: col + width - 1 }, color);
    return stamped || Boolean(colored);
  }

  function fillArea(chart, rect, definition, color, applyColor) {
    let changed = Boolean(applyColor && fillColor(chart, rect, color));
    if (!definition) return changed;
    const width = widthOf(definition);
    const height = heightOf(definition);
    for (let row = rect.top; row + height - 1 <= rect.bottom; row += height) {
      for (let col = rect.left; col + width - 1 <= rect.right; col += width) {
        if (placeSymbol(chart, row, col, definition)) changed = true;
      }
    }
    return changed;
  }

  function resize(chart, { top, bottom, left, right }) {
    const rows = chart.rows + top + bottom;
    const cols = chart.cols + left + right;
    if (!validSize(rows) || !validSize(cols)) return null;
    const resized = { ...chart, rows, cols, cells: Array.from({ length: rows }, () => Array(cols).fill(blank)) };
    for (let row = Math.max(0, -top); row < Math.min(chart.rows, chart.rows + bottom); row++) {
      for (let col = Math.max(0, -left); col < Math.min(chart.cols, chart.cols + right); col++) {
        resized.cells[row + top][col + left] = chart.cells[row][col];
      }
    }
    normalizeCells(resized.cells, resized.definitions);
    if (chart.repeat) {
      const { repeat } = chart;
      resized.repeat = intersect({ top: repeat.top + top, bottom: repeat.bottom + top, left: repeat.left + left, right: repeat.right + left }, rows, cols);
      if (!resized.repeat) resized.showRepeat = false;
    }
    return resized;
  }

  function insertLine(chart, axis, index) {
    const isRow = axis === "row";
    const size = isRow ? chart.rows : chart.cols;
    if (!validSize(size + 1) || !Number.isInteger(index) || index < 0 || index > size) return null;

    // A blank line cannot split a symbol that spans several cells.
    const splitsSymbol = isRow
      ? chart.cells[index]?.some((cell) => cell.rowOffset > 0)
      : chart.cells.some((row) => row[index]?.offset > 0);
    if (splitsSymbol) return null;

    const cells = isRow
      ? chart.cells.map((row) => row.slice())
      : chart.cells.map((row) => [...row.slice(0, index), blank, ...row.slice(index)]);
    if (isRow) cells.splice(index, 0, Array(chart.cols).fill(blank));

    let repeat = chart.repeat;
    if (repeat) {
      const start = isRow ? "top" : "left";
      const end = isRow ? "bottom" : "right";
      repeat = {
        ...repeat,
        [start]: repeat[start] + Number(repeat[start] >= index),
        [end]: repeat[end] + Number(repeat[end] >= index),
      };
    }
    return { ...chart, rows: chart.rows + Number(isRow), cols: chart.cols + Number(!isRow), cells, repeat };
  }

  function deleteColumns(chart, indices) {
    const removed = new Set(indices);
    if (!removed.size || removed.size >= chart.cols
      || [...removed].some((index) => !Number.isInteger(index) || index < 0 || index >= chart.cols)) return null;
    const next = cloneChart(chart);
    // Clear intersecting symbols before the surviving columns become neighbors.
    for (let row = 0; row < chart.rows; row++) {
      for (const col of removed) clearSymbol(next, row, col);
    }
    const cells = next.cells.map((row) => row.filter((_, index) => !removed.has(index)));

    let repeat = chart.repeat;
    if (repeat) {
      let { left, right } = repeat;
      for (const index of removed) {
        if (index < repeat.left) left--;
        if (index <= repeat.right) right--;
      }
      repeat = left <= right ? { ...repeat, left, right } : null;
    }
    return { ...chart, cols: chart.cols - removed.size, cells, repeat, showRepeat: chart.showRepeat && Boolean(repeat) };
  }

  function copyBlock(chart, rect, content = "both") {
    const cells = chart.cells.slice(rect.top, rect.bottom + 1).map((row) => {
      const selected = row.slice(rect.left, rect.right + 1);
      if (content === "colors") return selected.map(withoutSymbol);
      if (content === "symbols") return selected.map((cell) => ({ ...cell, color: null }));
      return selected;
    });
    normalizeCells(cells, chart.definitions);
    return { cells, definitions: usedDefinitions(cells, chart.definitions), content };
  }

  function loadBlock(data) {
    if (!validSize(data?.cells?.length) || !validSize(data.cells[0]?.length)) return null;
    try {
      const definitions = readDefinitions(data.definitions);
      const cells = loadCells(data.cells, data.cells.length, data.cells[0].length, definitions);
      const content = data.content === "symbols" || data.content === "colors" ? data.content : "both";
      return { cells, definitions: usedDefinitions(cells, definitions), content };
    } catch {
      return null;
    }
  }

  function serializeBlock(block) {
    return { ...block, definitions: Object.values(block.definitions) };
  }

  function transformBlock(block, horizontal, vertical) {
    if (!horizontal && !vertical) return block;
    const source = vertical ? block.cells.slice().reverse() : block.cells;
    const cells = source.map((row) => (horizontal ? row.slice().reverse() : row).map((cell) => {
      if (!cell.symbol) return cell;
      const definition = definitionFor(cell.symbol, block.definitions);
      const offset = horizontal ? widthOf(definition) - cell.offset - 1 : cell.offset;
      const rowOffset = vertical ? heightOf(definition) - (cell.rowOffset ?? 0) - 1 : (cell.rowOffset ?? 0);
      return {
        symbol: (horizontal && definition.mirror) || cell.symbol, color: cell.color, offset,
        ...(rowOffset ? { rowOffset } : {}),
        ...(definition.image && Boolean(cell.flipX) !== (horizontal && !definition.mirror) ? { flipX: true } : {}),
        ...(definition.image && Boolean(cell.flipY) !== vertical ? { flipY: true } : {}),
      };
    }));
    return { ...block, cells };
  }

  function insertBlock(chart, block, { row, col }) {
    const rows = block.cells.length;
    const cols = block.cells[0].length;
    if (row + rows > chart.rows || col + cols > chart.cols) return false;
    const { content } = block;
    if (content !== "colors") {
      for (let dy = 0; dy < rows; dy++) {
        for (let dx = 0; dx < cols; dx++) clearSymbol(chart, row + dy, col + dx);
      }
      chart.definitions = { ...chart.definitions, ...block.definitions };
    }
    for (const [dy, source] of block.cells.entries()) {
      const target = chart.cells[row + dy];
      for (const [dx, cell] of source.entries()) {
        const index = col + dx;
        if (content === "colors") target[index] = { ...target[index], color: cell.color };
        else if (content === "symbols") target[index] = { ...cell, color: target[index].color };
        else target[index] = cell;
      }
    }
    return true;
  }

  function eraseBlock(chart, rect) {
    let changed = false;
    for (let row = rect.top; row <= rect.bottom; row++) {
      for (let col = rect.left; col <= rect.right; col++) {
        if (paint(chart, { row, col }, "erase")) changed = true;
      }
    }
    return changed;
  }

  function legend(chart) {
    const used = new Set();
    for (const row of chart.cells) {
      for (const { symbol } of row) if (symbol) used.add(symbol);
    }
    return [...builtinList, ...Object.values(chart.definitions)].filter((definition) => used.has(definition.id));
  }

  return { maxSize, emptyCellSymbol, symbolList, validSize, validColor, widthOf, heightOf, definitionFor, readDefinition, newChart, sampleChart, loadChart, serializeChart, cloneChart, bounds, paint, fillArea, resize, insertLine, deleteColumns, copyBlock, loadBlock, serializeBlock, transformBlock, insertBlock, eraseBlock, legend };
})();
