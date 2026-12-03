"use strict";

const ChartModel = (() => {
  const maxSize = 100;
  const symbolList = [
    { id: "knit", label: "Лицевая петля" },
    { id: "purl", label: "Изнаночная петля" },
    { id: "yarn-over", label: "Накид" },
    { id: "k2tog", label: "Две вместе вправо", mirror: "ssk" },
    { id: "ssk", label: "Две вместе влево", mirror: "k2tog" },
    { id: "centered", label: "Три вместе, центральная сверху" },
    { id: "m1r", label: "Прибавка вправо", mirror: "m1l" },
    { id: "m1l", label: "Прибавка влево", mirror: "m1r" },
    { id: "slip", label: "Снятая петля" },
    { id: "twisted", label: "Скрещённая лицевая" },
    { id: "no-stitch", label: "Нет петли" },
    { id: "edge", label: "Кромочная петля" },
    ...[2, 4, 6].flatMap((width) => [
      { id: `cable-${width}-left`, label: `Коса ${width / 2} × ${width / 2} влево`, width, mirror: `cable-${width}-right`, direction: "left" },
      { id: `cable-${width}-right`, label: `Коса ${width / 2} × ${width / 2} вправо`, width, mirror: `cable-${width}-left`, direction: "right" },
    ]),
  ];
  const symbols = Object.fromEntries(symbolList.map((symbol) => [symbol.id, symbol]));
  const colorPattern = /^#[0-9a-f]{6}$/i;
  const blank = Object.freeze({ symbol: "", color: null, offset: 0 });
  const validSize = (value) => Number.isInteger(value) && value >= 1 && value <= maxSize;
  const symbolWidth = (id) => symbols[id]?.width ?? 1;

  function newChart(title, rows, cols) {
    return {
      app: "petlya", version: 1,
      title: title.trim().slice(0, 80) || "Новая схема",
      rows, cols, oddRows: false, showRepeat: false, repeat: null,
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
      placeSymbol(chart, row, 0, "edge");
      placeSymbol(chart, row, 17, "edge");
      if (row === 0 || row === 13) {
        for (let col = 1; col < 17; col++) placeSymbol(chart, row, col, col % 2 ? "purl" : "knit");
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
        placeSymbol(chart, row, center - spread, "yarn-over");
        placeSymbol(chart, row, center + spread, "yarn-over");
        if (spread === 1) {
          placeSymbol(chart, row, center, "centered");
        } else {
          placeSymbol(chart, row, center - spread + 1, row < 7 ? "k2tog" : "ssk");
          placeSymbol(chart, row, center + spread - 1, row < 7 ? "ssk" : "k2tog");
          if (spread === 3) placeSymbol(chart, row, center, "purl");
        }
      }
    }
    return chart;
  }

  function normalizeCells(cells) {
    for (const row of cells) {
      for (let col = 0; col < row.length; col++) {
        const { symbol, offset } = row[col];
        if (!symbol) continue;
        const width = symbolWidth(symbol);
        const start = col - offset;
        const complete = start >= 0 && start + width <= row.length
          && Array.from({ length: width }, (_, i) => row[start + i].symbol === symbol && row[start + i].offset === i).every(Boolean);
        if (!complete) row[col] = { ...row[col], symbol: "", offset: 0 };
      }
    }
    return cells;
  }

  function loadChart(data) {
    if (data?.app !== "petlya" || data.version !== 1 || !validSize(data.rows) || !validSize(data.cols)
      || typeof data.title !== "string" || !Array.isArray(data.cells) || data.cells.length !== data.rows) {
      throw new Error("Выберите JSON-проект, сохранённый в редакторе «Петля».");
    }
    const chart = newChart(data.title, data.rows, data.cols);
    chart.oddRows = data.oddRows === true;
    chart.showRepeat = data.showRepeat === true;
    if (data.repeat && ["top", "bottom", "left", "right"].every((key) => Number.isInteger(data.repeat[key]))) {
      chart.repeat = intersect(data.repeat, chart.rows, chart.cols);
    }
    chart.cells = normalizeCells(data.cells.map((row) => {
      if (!Array.isArray(row) || row.length !== chart.cols) throw new Error("В JSON-файле повреждена сетка схемы.");
      return row.map((cell) => {
        const symbol = Object.hasOwn(symbols, cell?.symbol) ? cell.symbol : "";
        const offset = cell?.offset;
        const color = typeof cell?.color === "string" && colorPattern.test(cell.color) ? cell.color.toLowerCase() : null;
        return { symbol, color, offset: Number.isInteger(offset) && offset >= 0 && offset < symbolWidth(symbol) ? offset : 0 };
      });
    }));
    return chart;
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

  function clearSymbol(row, col) {
    const cell = row[col];
    if (!cell.symbol) return false;
    const start = col - cell.offset;
    for (let index = start; index < start + symbolWidth(cell.symbol); index++) {
      row[index] = { ...row[index], symbol: "", offset: 0 };
    }
    return true;
  }

  function placeSymbol(chart, rowIndex, col, symbol) {
    const row = chart.cells[rowIndex];
    const width = symbolWidth(symbol);
    if (col + width > chart.cols) return false;
    if (row[col].symbol === symbol && row[col].offset === 0) return false;
    for (let index = col; index < col + width; index++) clearSymbol(row, index);
    for (let index = 0; index < width; index++) {
      row[col + index] = { ...row[col + index], symbol, offset: index };
    }
    return true;
  }

  function paint(chart, { row, col }, mode, symbol, color, applySymbol, applyColor) {
    if (mode === "erase") {
      const line = chart.cells[row];
      const currentColor = line[col].color;
      const changed = clearSymbol(line, col) || currentColor !== null;
      if (changed) line[col] = blank;
      return changed;
    }
    const width = applySymbol ? symbolWidth(symbol) : 1;
    if (col + width > chart.cols) return false;
    let changed = applySymbol && placeSymbol(chart, row, col, symbol);
    if (applyColor) {
      const line = chart.cells[row];
      for (let index = col; index < col + width; index++) {
        if (line[index].color === color) continue;
        line[index] = { ...line[index], color };
        changed = true;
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
    normalizeCells(resized.cells);
    if (chart.repeat) {
      const { repeat } = chart;
      resized.repeat = intersect({ top: repeat.top + top, bottom: repeat.bottom + top, left: repeat.left + left, right: repeat.right + left }, rows, cols);
    }
    return resized;
  }

  function copyBlock(chart, rect) {
    return normalizeCells(chart.cells.slice(rect.top, rect.bottom + 1).map((row) => row.slice(rect.left, rect.right + 1)));
  }

  function transformBlock(block, horizontal, vertical) {
    const source = vertical ? block.slice().reverse() : block;
    if (!horizontal) return source;
    return source.map((row) => row.slice().reverse().map((cell) => ({
      ...cell,
      symbol: symbols[cell.symbol]?.mirror ?? cell.symbol,
      offset: symbolWidth(cell.symbol) - cell.offset - 1,
    })));
  }

  function insertBlock(chart, block, { row, col }) {
    if (row + block.length > chart.rows || col + block[0].length > chart.cols) return false;
    block.forEach((source, offset) => {
      const target = chart.cells[row + offset];
      for (let index = col; index < col + source.length; index++) clearSymbol(target, index);
      for (const [index, cell] of source.entries()) target[col + index] = cell;
    });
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
    const used = new Set(chart.cells.flatMap((row) => row.map((cell) => cell.symbol)));
    return symbolList.filter((symbol) => used.has(symbol.id));
  }

  return { maxSize, symbolList, symbols, validSize, symbolWidth, newChart, sampleChart, loadChart, cloneChart, bounds, paint, resize, copyBlock, transformBlock, insertBlock, eraseBlock, legend };
})();
