"use strict";

const ChartDrawing = (() => {
  const emptyCellColor = "#d6d2df";
  const loopPath = '<path d="M6 21c1.5-5 12-7.5 12-14a6 6 0 0 0-12 0c0 6.5 10.5 9 12 14"/>';
  const icons = {
    logo: '<path d="M5 19c5-3 12-8 12-13a2.8 2.8 0 0 0-5.6 0c0 3 2.4 4.7 7.2 8.1M5 13c3.1 2.8 7.6 5.1 13.3 6.2M5 7l3 3"/>',
    eye: '<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.5"/>',
    "eye-off": '<path d="m4 4 16 16M3 12s1.3-2.2 3.7-4m4-1.9c.4-.1.8-.1 1.3-.1 6 0 9 6 9 6s-.8 1.3-2.4 2.8m-3 2.2c-1.1.6-2.3 1-3.6 1-6 0-9-6-9-6"/>',
    fill: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M9 8v8m6-8v8"/>',
    "save-fragment": '<path d="M6 4h12v16l-6-4-6 4V4Zm3 6h6m-3-3v6"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
    more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    "insert-line": '<rect x="11" y="4" width="9" height="16" rx="1.5"/><path d="M5 9v6m-3-3h6"/>',
    home: '<path d="m3 10 9-7 9 7M5 9v11h5v-7h4v7h5V9"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
    download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
    pencil: '<path d="m14 6 4 4m-1.5-6.5a2.1 2.1 0 0 1 3 3L9 17l-5 1 1-5Z"/>',
    "check-circle": '<circle cx="12" cy="12" r="9"/><path d="m8.5 12 2.3 2.3 4.7-5"/>',
    statistics: '<path d="M4 20h16M7 16v-4m5 4V8m5 8V4"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.1 9a3 3 0 1 1 4.7 2.5c-1.3.9-1.8 1.3-1.8 2.5m0 2.8h.01"/>',
    symbols: '<path d="M6 5v14m6-11a4 4 0 1 1 0 8 4 4 0 0 1 0-8Zm8-3v14"/>',
    "knit-stitch": '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M12 8v8"/>',
    "knit-loop": loopPath,
    "knit-loop-count": `<g transform="translate(-1 4) scale(.84)">${loopPath}</g><text x="16" y="9" fill="currentColor" stroke="none" font-family="Georgia, serif" font-size="11" font-style="italic" font-weight="bold">x</text>`,
    "knitting-needles": '<path d="M3.5 3.5 16 10M20.5 3.5 8 10M2.8 4.8l1.4-2.6m15.6 0 1.4 2.6M5 10h14v9a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-9Z"/><path stroke-width="1.15" d="m8 13 1.4 1.7 1.4-1.7m2.4 0 1.4 1.7 1.4-1.7m-8 3.4 1.4 1.7 1.4-1.7m2.4 0 1.4 1.7 1.4-1.7"/>',
    "knit-cable": '<path d="M3 17h3c4 0 8-10 12-10h3M3 7h3c1.7 0 3.3 1.6 4.9 3.7m2.2 2.6c1.6 2.1 3.2 3.7 4.9 3.7h3"/>',
    "magic-wand": '<path d="m4 19 9-9 2 2-9 9-2-2Zm8-8 2 2M16 3v4m-2-2h4m2 5v4m-2-2h4M7 4v4M5 6h4"/>',
    pin: '<path d="m15 3 6 6-2 1-3 3v4h-1l-3-3-6 6-2 1 1-2 6-6-3-3V9h4l3-3Z"/>',
    palette: '<path d="M21 12a9 9 0 1 0-9 9h1a2 2 0 0 0 1.4-3.4 1.5 1.5 0 0 1 1-2.6H18a3 3 0 0 0 3-3Z"/><path d="M7.5 12h.01m2-4h.01m4.5-.5h.01m3 3h.01"/>',
    pipette: '<path d="m14.5 6.5 3 3m-5-1 4 4m-2-6 2.4-2.4a2.1 2.1 0 1 1 3 3L11 16l-4 1-2 2-1-1 2-2 1-4 5.5-5.5"/>',
    eraser: '<path d="M17.8 4.2 21 7.4a1.6 1.6 0 0 1 0 2.2l-8.1 8.1H7l-3.8-3.8a1.6 1.6 0 0 1 0-2.2l7.5-7.5a5 5 0 0 1 7.1 0ZM8 10l7 7m-2 .7H21"/>',
    select: '<rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="3 3"/>',
    repeat: '<path d="M5 8V5m0 3v3m0-3h14m0-3v3m0 0v3M5 16h14M5 13v7m14-7v7"/>',
    hand: '<path d="M8 13V7.5a1.5 1.5 0 0 1 3 0v4-7a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v6-2a1.5 1.5 0 0 1 3 0v4.2a6.3 6.3 0 0 1-6.3 6.3h-.9a6 6 0 0 1-4.9-2.5L4 13a1.5 1.5 0 0 1 2.4-1.8L8 13Z"/>',
    undo: '<path d="M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3"/>',
    redo: '<path d="m16 5 4 4-4 4m4-4H10a5 5 0 0 0 0 10h3"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    paste: '<path d="M9 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M8 12h8m-8 4h5"/>',
    "flip-x": '<path d="M12 3v18M4 17V7l5 10H4Zm16 0V7l-5 10h5Z"/>',
    "flip-y": '<path d="M3 12h18M7 4h10L7 9V4Zm0 16h10L7 15v5Z"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v6m4-6v6"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    grid: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M12 4v16M4 12h16"/>',
    "chart-grid": '<rect x="3" y="4.5" width="18" height="15" rx="1"/><path d="M9 4.5v15m6-15v15M3 9.5h18m-18 5h18"/>',
    "chart-row": '<rect x="3" y="9.5" width="18" height="5" rx="1"/><path d="M9 9.5v5m6-5v5"/>',
    "current-row": '<path d="M8 6h12M8 18h12M9 12H2m0 0 2.5-2.5M2 12l2.5 2.5"/><rect x="11" y="9.5" width="10" height="5" rx="1"/>',
    "go-to": '<path d="M4 5h10a4 4 0 0 1 4 4v8m-4-4 4 4 4-4M3 20h18"/>',
    "arrow-up": '<path d="M12 19V5m-5 5 5-5 5 5"/>',
    "arrow-down": '<path d="M12 5v14m-5-5 5 5 5-5"/>',
    fullscreen: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',
    "exit-fullscreen": '<path d="M4 9h5V4m6 0v5h5m0 6h-5v5m-6 0v-5H4"/>',
    screen: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4m0-14v4m0 3h.01"/>',
    resize: '<path d="M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6m8-4v4m-2-2h4"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m3 17 5-4 4 3 4-5 5 5"/>',
    file: '<path d="M6 3h8l4 4v14H6zM14 3v5h4m-9 5h6m-6 4h6"/>',
  };

  function icon(name) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${icons[name] ?? ""}</svg>`;
  }

  function contrast(color) {
    if (!color) return "#392b4f";
    const red = parseInt(color.slice(1, 3), 16);
    const green = parseInt(color.slice(3, 5), 16);
    const blue = parseInt(color.slice(5, 7), 16);
    return (red * 299 + green * 587 + blue * 114) / 1000 < 140 ? "#ffffff" : "#392b4f";
  }

  const symbolImages = new Map();
  let onImageReady = () => {};

  function imageEntry(url) {
    if (symbolImages.has(url)) return symbolImages.get(url);
    const image = new Image();
    const ready = new Promise((resolve) => {
      image.onload = () => { resolve(true); onImageReady(); };
      image.onerror = () => resolve(false);
    });
    const entry = { image, ready };
    symbolImages.set(url, entry);
    image.src = url;
    return entry;
  }

  function watchImages(listener) {
    onImageReady = listener;
  }

  const symbolMasks = new WeakMap();

  function monochromeMask(image) {
    const mask = document.createElement("canvas");
    mask.width = image.naturalWidth;
    mask.height = image.naturalHeight;
    const ctx = mask.getContext("2d");
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, mask.width, mask.height);
    const rgba = pixels.data;
    for (let i = 0; i < rgba.length; i += 4) {
      const lightness = Math.max(rgba[i], rgba[i + 1], rgba[i + 2]);
      rgba[i + 3] *= Math.max(0, 1 - lightness / 250);
      rgba[i] = rgba[i + 1] = rgba[i + 2] = 0;
    }
    ctx.putImageData(pixels, 0, 0);
    return mask;
  }

  function stencilFor(image, ink) {
    let mask = symbolMasks.get(image);
    if (!mask) {
      try {
        mask = { alpha: monochromeMask(image), colors: new Map() };
      } catch {
        // Some browsers restrict pixel reads from a page opened directly as a file.
        mask = { alpha: image, colors: null };
      }
      symbolMasks.set(image, mask);
    }
    if (!mask.colors) return mask.alpha;
    if (!mask.colors.has(ink)) {
      const stencil = document.createElement("canvas");
      stencil.width = mask.alpha.width;
      stencil.height = mask.alpha.height;
      const ctx = stencil.getContext("2d");
      ctx.drawImage(mask.alpha, 0, 0);
      ctx.globalCompositeOperation = "source-in";
      ctx.fillStyle = ink;
      ctx.fillRect(0, 0, stencil.width, stencil.height);
      mask.colors.set(ink, stencil);
    }
    return mask.colors.get(ink);
  }

  function drawPictureSymbol(ctx, definition, width, height, ink) {
    const { image } = imageEntry(definition.image);
    if (!image.complete || !image.naturalWidth) return;
    if (!definition.crop) {
      ctx.imageSmoothingEnabled = !definition.image.startsWith("stitches/");
      ctx.drawImage(definition.monochrome ? stencilFor(image, ink) : image, 0, 0, width, height);
      return;
    }
    ctx.imageSmoothingEnabled = true;
    const [sx, sy, sw, sh] = definition.crop;
    const scale = .78 * Math.min(width / sw, height / sh);
    const w = sw * scale;
    const h = sh * scale;
    ctx.drawImage(stencilFor(image, ink), sx, sy, sw, sh, (width - w) / 2, (height - h) / 2, w, h);
  }

  function drawSymbol(ctx, definition, x, y, width, height, ink = "#392b4f", strokeOutline = false, cell) {
    if (!definition) return;
    if (definition.id === ChartModel.emptyCellSymbol) {
      ctx.save();
      ctx.fillStyle = emptyCellColor;
      ctx.fillRect(x, y, width, height);
      ctx.restore();
      return;
    }
    if (definition.image) {
      ctx.save();
      ctx.translate(x + (cell?.flipX ? width : 0), y + (cell?.flipY ? height : 0));
      ctx.scale(cell?.flipX ? -1 : 1, cell?.flipY ? -1 : 1);
      drawPictureSymbol(ctx, definition, width, height, ink);
      ctx.restore();
      return;
    }
    const { id } = definition;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(width / 24, height / 24);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    const lines = (points) => {
      ctx.moveTo(...points[0]);
      for (const point of points.slice(1)) ctx.lineTo(...point);
    };

    if (definition.direction) {
      ctx.lineWidth = definition.width >= 4 ? 1.35 : 1.55;
      const left = definition.direction === "left";
      lines([[3, left ? 6 : 18], [6, left ? 6 : 18], [18, left ? 18 : 6], [21, left ? 18 : 6]]);
      lines([[3, left ? 18 : 6], [6, left ? 18 : 6], [9, left ? 15 : 9]]);
      lines([[15, left ? 9 : 15], [18, left ? 6 : 18], [21, left ? 6 : 18]]);
    } else {
      switch (id) {
        case "knit": lines([[12, 6], [12, 18]]); break;
        case "purl-line": lines([[6, 12], [18, 12]]); break;
        case "purl":
          ctx.arc(12, 12, 1.65, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          return;
        case "yarn-over": ctx.arc(12, 12, 4, 0, Math.PI * 2); break;
        case "k2tog": lines([[7, 17], [17, 7]]); break;
        case "ssk": lines([[7, 7], [17, 17]]); break;
        case "centered": lines([[7, 15], [12, 8], [17, 15]]); break;
        case "m1r": lines([[7, 16], [16, 7], [16, 12]]); break;
        case "m1l": lines([[17, 16], [8, 7], [8, 12]]); break;
        case "slip": lines([[7, 7], [12, 17], [17, 7]]); break;
        case "twisted": ctx.ellipse(12, 10, 3.5, 4.5, 0, 0, Math.PI * 2); lines([[10, 14], [15, 19]]); break;
        case "edge": lines([[8, 11], [16, 11]]); lines([[8, 15], [16, 15]]); break;
      }
    }
    if (strokeOutline) {
      ctx.save();
      ctx.strokeStyle = ink === "#ffffff" ? "#392b4f" : "#ffffff";
      ctx.lineWidth += 1.25;
      ctx.stroke();
      ctx.restore();
    }
    ctx.stroke();
    ctx.restore();
  }

  function thumbnailCanvas(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width * 2;
    canvas.height = height * 2;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.setAttribute("aria-hidden", "true");
    const ctx = canvas.getContext("2d");
    ctx.scale(2, 2);
    return { canvas, ctx };
  }

  function drawPreview(ctx, definition, x, y, width, height) {
    const ratio = ChartModel.widthOf(definition) / ChartModel.heightOf(definition);
    const previewWidth = Math.min(width, height * ratio);
    const previewHeight = Math.min(height, width / ratio);
    drawSymbol(ctx, definition, x + (width - previewWidth) / 2, y + (height - previewHeight) / 2, previewWidth, previewHeight);
  }

  function symbolCanvas(definition, width = 26, height = 24) {
    const { canvas, ctx } = thumbnailCanvas(width, height);
    const draw = () => drawPreview(ctx, definition, 1, 1, width - 2, height - 2);
    if (definition.image) imageEntry(definition.image).ready.then(draw);
    else draw();
    return canvas;
  }

  async function waitForImages(definitions) {
    const loaded = await Promise.all(definitions.filter((definition) => definition.image)
      .map((definition) => imageEntry(definition.image).ready));
    return loaded.every(Boolean);
  }

  function blockCanvas(block, width = 54, height = 31) {
    const { canvas, ctx } = thumbnailCanvas(width, height);
    const { cells, definitions } = block;
    const cellSize = Math.min((width - 4) / cells[0].length, (height - 4) / cells.length);
    const x = (width - cells[0].length * cellSize) / 2;
    const y = (height - cells.length * cellSize) / 2;
    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      drawCells(ctx, { cells, definitions }, { x, y, cell: cellSize });
    };
    draw();
    waitForImages(ChartModel.legend({ cells, definitions })).then(draw);
    return canvas;
  }

  function rowNumber(chart, row) {
    const fromBottom = chart.rows - row;
    return chart.oddRows ? 2 * fromBottom - 1 : fromBottom;
  }

  function rowLabelSides(chart, number) {
    switch (chart.rowLabelMode) {
      case "left": return { left: true, right: false };
      case "both": return { left: true, right: true };
      case "even-left": return { left: number % 2 === 0, right: number % 2 !== 0 };
      case "odd-left": return { left: number % 2 !== 0, right: number % 2 === 0 };
      default: return { left: false, right: true };
    }
  }

  function alternatingRows(chart) {
    return chart.rowLabelMode === "even-left" || chart.rowLabelMode === "odd-left";
  }

  function metrics(chart, cell, ctx) {
    const gutter = 12;
    const rowRail = rowNumber(chart, 0) >= 100 ? 34 : 28;
    const fontSize = Math.min(14, Math.max(9, Math.floor(cell * .52)));
    ctx.save();
    ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
    let digitWidth = 0;
    for (let digit = 0; digit <= 9; digit++) digitWidth = Math.max(digitWidth, ctx.measureText(String(digit)).width);
    ctx.restore();
    const columnLabelWidth = digitWidth * String(chart.cols).length;
    const edgeAllowance = Math.max(0, (columnLabelWidth - cell) / 2);
    const columnLanes = Math.min(chart.cols, Math.ceil((columnLabelWidth + 2 + edgeAllowance) / cell));
    const laneHeight = fontSize + 2;
    const columnRail = Math.max(25, columnLanes * laneHeight + 6);
    const first = rowLabelSides(chart, 1);
    const second = chart.oddRows || chart.rows < 2 ? first : rowLabelSides(chart, 2);
    const leftRail = first.left || second.left ? rowRail : 0;
    const rightRail = first.right || second.right ? rowRail : 0;
    const x = gutter + leftRail;
    const y = gutter + columnRail;
    const right = x + chart.cols * cell;
    const bottom = y + chart.rows * cell;
    const repeatSpace = chart.showRepeat && chart.repeat ? 33 : 0;
    const width = right + rightRail + gutter;
    const height = bottom + columnRail + gutter + repeatSpace;
    return { cell, x, y, right, bottom, width, height, fontSize, columnLabelWidth, columnLanes, laneHeight, columnRail, leftRail, rightRail };
  }

  function rulerPositions(layout, view) {
    const { x, y, right, bottom, leftRail, rightRail, columnRail } = layout;
    const top = view ? Math.max(y - columnRail, view.y) : y - columnRail;
    const bottomRuler = view ? Math.min(bottom, view.y + view.height - columnRail) : bottom;
    const left = view && leftRail ? Math.max(x - leftRail, view.x) : x - leftRail;
    const rightRuler = view && rightRail ? Math.min(right, view.x + view.width - rightRail) : right;
    const content = {
      left: Math.max(x, left + leftRail), right: Math.min(right, rightRuler),
      top: Math.max(y, top + columnRail), bottom: Math.min(bottom, bottomRuler),
    };
    return { top, bottom: bottomRuler, left, right: rightRuler, content };
  }

  function columnLabelBounds(layout, content, view) {
    const overhang = layout.columnLabelWidth / 2 + 2;
    return {
      left: Math.max(view?.x ?? 0, content.left - overhang),
      right: Math.min(view ? view.x + view.width : layout.width, content.right + overhang),
    };
  }

  function columnLabelCenter(layout, bounds, col) {
    const center = layout.x + (col + .5) * layout.cell;
    const inset = Math.min((bounds.right - bounds.left) / 2, layout.columnLabelWidth / 2);
    return Math.min(bounds.right - inset, Math.max(bounds.left + inset, center));
  }

  function columnLaneCenter(layout, lane) {
    return (layout.columnRail - layout.columnLanes * layout.laneHeight) / 2 + (lane + .5) * layout.laneHeight;
  }

  function columnLabelHit(chart, layout, rulers, x, y, view, onTop) {
    const { content, top, bottom } = rulers;
    const { columnRail, columnLanes, laneHeight, cell } = layout;
    const colPosition = (x - layout.x) / cell;
    if (columnLanes > 1) {
      const fromGrid = onTop ? top + columnRail - y : y - bottom;
      const lane = Math.floor((fromGrid - columnLaneCenter(layout, 0) + laneHeight / 2) / laneHeight);
      if (lane >= 0 && lane < columnLanes) {
        const col = lane + Math.round((colPosition - .5 - lane) / columnLanes) * columnLanes;
        const colStart = layout.x + col * cell;
        if (col >= 0 && col < chart.cols && colStart + cell > content.left && colStart < content.right) {
          const bounds = columnLabelBounds(layout, content, view);
          const center = columnLabelCenter(layout, bounds, col);
          if (Math.abs(x - center) <= layout.columnLabelWidth / 2 + 1) return { col };
        }
      }
    }
    return x >= content.left && x < content.right ? { col: Math.floor(colPosition) } : null;
  }

  function numberingHit(chart, layout, rulers, x, y, view) {
    const { cell, columnRail, leftRail, rightRail } = layout;
    const { top, bottom, left, right, content } = rulers;
    const onTop = y >= top && y < top + columnRail;
    const onBottom = y >= bottom && y < bottom + columnRail;
    if (onTop || onBottom) return columnLabelHit(chart, layout, rulers, x, y, view, onTop);
    if (y < content.top || y >= content.bottom) return null;
    const row = Math.floor((y - layout.y) / cell);
    const sides = rowLabelSides(chart, rowNumber(chart, row));
    const onLeft = x >= left && x < left + leftRail;
    const onRight = x >= right && x < right + rightRail;
    return (sides.left && onLeft) || (sides.right && onRight) ? { row } : null;
  }

  function drawRepeat(ctx, rect, layout) {
    const { x, y, cell } = layout;
    const left = x + rect.left * cell;
    const right = x + (rect.right + 1) * cell;
    const baseline = layout.bottom + layout.columnRail + 12;
    ctx.save();
    ctx.strokeStyle = "#754dc6";
    ctx.lineWidth = 1.35;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(left + 1, y + rect.top * cell + 1, right - left - 2, (rect.bottom - rect.top + 1) * cell - 2);
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(left, baseline - 4);
    ctx.lineTo(left, baseline + 3);
    ctx.lineTo(right, baseline + 3);
    ctx.lineTo(right, baseline - 4);
    ctx.stroke();
    ctx.font = "600 12px system-ui, sans-serif";
    ctx.fillStyle = "#613aaf";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("Раппорт", (left + right) / 2, baseline + 13);
    ctx.restore();
  }

  function visibleCells(layout, rows, cols, view) {
    if (!view) return { top: 0, left: 0, bottom: rows, right: cols };
    const { x, y, cell } = layout;
    return {
      top: Math.min(rows, Math.max(0, Math.floor((view.y - y) / cell))),
      left: Math.min(cols, Math.max(0, Math.floor((view.x - x) / cell))),
      bottom: Math.max(0, Math.min(rows, Math.ceil((view.y + view.height - y) / cell))),
      right: Math.max(0, Math.min(cols, Math.ceil((view.x + view.width - x) / cell))),
    };
  }

  function drawCells(ctx, chart, { x, y, cell }, range = visibleCells({ x, y, cell }, chart.cells.length, chart.cells[0].length)) {
    const rows = chart.cells.length;
    const cols = chart.cells[0].length;
    const width = cols * cell;
    const height = rows * cell;
    const { top, left, bottom, right } = range;
    ctx.fillStyle = "#fdfcfe";
    ctx.fillRect(x, y, width, height);
    for (let row = top; row < bottom; row++) {
      for (let col = left; col < right; col++) {
        const value = chart.cells[row][col];
        const color = value.symbol === ChartModel.emptyCellSymbol ? emptyCellColor : value.color;
        if (!color) continue;
        ctx.fillStyle = color;
        ctx.fillRect(x + col * cell, y + row * cell, cell, cell);
      }
    }

    ctx.lineWidth = Math.min(1, cell * .14);
    ctx.strokeStyle = "#dcd4e6";
    ctx.beginPath();
    for (let col = Math.max(1, left); col <= Math.min(cols - 1, right); col++) {
      const position = x + col * cell + .5;
      ctx.moveTo(position, y);
      ctx.lineTo(position, y + height);
    }
    for (let row = Math.max(1, top); row <= Math.min(rows - 1, bottom); row++) {
      const position = y + row * cell + .5;
      ctx.moveTo(x, position);
      ctx.lineTo(x + width, position);
    }
    ctx.stroke();
    ctx.strokeStyle = "#b6a9c8";
    ctx.strokeRect(x + .5, y + .5, width, height);

    for (let row = top; row < bottom; row++) {
      for (let col = left; col < right; col++) {
        const part = chart.cells[row][col];
        if (!part.symbol || part.symbol === ChartModel.emptyCellSymbol) continue;
        const originY = row - (part.rowOffset ?? 0);
        const originX = col - part.offset;
        // Draw an intersecting symbol once, even if its origin is outside the viewport.
        if (row !== Math.max(originY, top) || col !== Math.max(originX, left)) continue;
        const originRow = chart.cells[originY];
        const value = originRow[originX];
        const definition = ChartModel.definitionFor(value.symbol, chart.definitions);
        if (!definition) continue;
        const span = ChartModel.widthOf(definition);
        const symbolX = x + originX * cell;
        const symbolY = y + originY * cell;
        const symbolWidth = cell * span;
        const symbolHeight = cell * ChartModel.heightOf(definition);
        const ink = contrast(value.color);
        const outlined = span > 1 && !definition.image
          && originRow.slice(originX, originX + span).some((item) => contrast(item.color) !== ink);
        drawSymbol(ctx, definition, symbolX, symbolY, symbolWidth, symbolHeight, ink, outlined, value);

        const inset = Math.min(2, cell * .12);
        ctx.lineWidth = Math.min(.65, cell * .13);
        ctx.strokeStyle = ink === "#ffffff" ? "#ffffff80" : "#392b4f59";
        ctx.strokeRect(symbolX + inset, symbolY + inset, symbolWidth - inset * 2, symbolHeight - inset * 2);
      }
    }
  }

  function drawChart(ctx, chart, layout, view) {
    const range = visibleCells(layout, chart.rows, chart.cols, view);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, layout.width, layout.height);
    drawCells(ctx, chart, layout, range);
    if (chart.showRepeat && chart.repeat) drawRepeat(ctx, chart.repeat, layout);
  }

  function highlightAxes(ctx, layout, point) {
    if (!point) return;
    const { x, y, cell, right, bottom } = layout;
    ctx.fillStyle = "#7650c21a";
    ctx.fillRect(x, y + point.row * cell, right - x, cell);
    ctx.fillRect(x + point.col * cell, y, cell, bottom - y);
  }

  function drawRulerBackground(ctx, layout, rulers) {
    const { leftRail, rightRail, columnRail } = layout;
    const { left, right, top, bottom, content } = rulers;
    const width = right + rightRail - left;
    const height = content.bottom - content.top;
    ctx.fillStyle = "#f9f7fc";
    ctx.fillRect(left, top, width, columnRail);
    ctx.fillRect(left, bottom, width, columnRail);
    if (leftRail) ctx.fillRect(left, content.top, leftRail, height);
    if (rightRail) ctx.fillRect(right, content.top, rightRail, height);
    ctx.fillStyle = "#d6cbe3";
    ctx.fillRect(left, top + columnRail - 1, width, 1);
    ctx.fillRect(left, bottom, width, 1);
    if (leftRail) ctx.fillRect(left + leftRail - 1, content.top, 1, height);
    if (rightRail) ctx.fillRect(right, content.top, 1, height);
  }

  function drawColumnNumbers(ctx, chart, layout, rulers, range, view, focused, selected) {
    const { cell, x, columnRail, columnLanes, fontSize } = layout;
    const { top, bottom, content } = rulers;
    const bounds = columnLabelBounds(layout, content, view);
    const width = bounds.right - bounds.left;
    ctx.save();
    ctx.beginPath();
    ctx.rect(bounds.left, top, width, columnRail);
    ctx.rect(bounds.left, bottom, width, columnRail);
    ctx.clip();
    // Paint the rail before drawing text because neighboring labels may overhang a cell.
    ctx.save();
    for (let col = range.left; col < range.right; col++) {
      const isSelected = selected?.has(col);
      if (!isSelected && col !== focused?.col) continue;
      ctx.fillStyle = isSelected ? "#ded0f4" : "#e8ddf8";
      ctx.fillRect(x + col * cell, top, cell, columnRail);
      ctx.fillRect(x + col * cell, bottom, cell, columnRail);
    }
    ctx.restore();
    for (let col = range.left; col < range.right; col++) {
      const columnStart = x + col * cell;
      if (columnStart + cell <= content.left || columnStart >= content.right) continue;
      const laneCenter = columnLaneCenter(layout, col % columnLanes);
      const center = columnLabelCenter(layout, bounds, col);
      const active = col === focused?.col || selected?.has(col);
      if (active) {
        ctx.save();
        ctx.fillStyle = "#5231a6";
        ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
      }
      const number = chart.cols - col;
      ctx.fillText(number, center, top + columnRail - laneCenter);
      ctx.fillText(number, center, bottom + laneCenter);
      if (active) ctx.restore();
    }
    ctx.restore();
  }

  function drawRowNumbers(ctx, chart, layout, rulers, range, fontSize, focused, selected) {
    const { cell, y, leftRail, rightRail } = layout;
    const { left, right, content } = rulers;
    const height = content.bottom - content.top;
    const split = alternatingRows(chart) && !chart.oddRows;
    const step = Math.max(1, Math.ceil((fontSize + 1) / (cell * (split ? 2 : 1))));
    ctx.save();
    ctx.beginPath();
    if (leftRail) ctx.rect(left, content.top, leftRail, height);
    if (rightRail) ctx.rect(right, content.top, rightRail, height);
    ctx.clip();

    ctx.save();
    ctx.fillStyle = "#ded0f4";
    for (let row = range.top; row < range.bottom; row++) {
      if (!selected?.has(row)) continue;
      const sides = rowLabelSides(chart, rowNumber(chart, row));
      const start = y + row * cell;
      if (sides.left) ctx.fillRect(left, start, leftRail, cell);
      if (sides.right) ctx.fillRect(right, start, rightRail, cell);
    }
    ctx.restore();

    for (let row = range.top; row < range.bottom; row++) {
      const index = chart.rows - row - 1;
      const sideIndex = split ? Math.floor(index / 2) : index;
      if (row === focused?.row || sideIndex % step !== 0) continue;
      const number = rowNumber(chart, row);
      const sides = rowLabelSides(chart, number);
      const center = y + (row + .5) * cell;
      if (center - fontSize / 2 < content.top || center + fontSize / 2 > content.bottom) continue;
      if (sides.left) ctx.fillText(number, left + leftRail / 2, center);
      if (sides.right) ctx.fillText(number, right + rightRail / 2, center);
    }
    if (focused?.row != null) {
      const number = rowNumber(chart, focused.row);
      const center = y + (focused.row + .5) * cell;
      if (center + cell / 2 > content.top && center - cell / 2 < content.bottom) {
        const sides = rowLabelSides(chart, number);
        const labelHeight = Math.min(height, Math.max(cell, fontSize + 4));
        const top = Math.min(content.bottom - labelHeight, Math.max(content.top, center - labelHeight / 2));
        ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
        ctx.fillStyle = "#e8ddf8";
        if (sides.left) ctx.fillRect(left, top, leftRail, labelHeight);
        if (sides.right) ctx.fillRect(right, top, rightRail, labelHeight);
        ctx.fillStyle = "#5231a6";
        if (sides.left) ctx.fillText(number, left + leftRail / 2, top + labelHeight / 2);
        if (sides.right) ctx.fillText(number, right + rightRail / 2, top + labelHeight / 2);
      }
    }
    ctx.restore();
  }

  function drawNumbering(ctx, chart, layout, view, rulers = rulerPositions(layout), focused, selection) {
    const content = view ? {
      left: Math.max(rulers.content.left, view.x), right: Math.min(rulers.content.right, view.x + view.width),
      top: Math.max(rulers.content.top, view.y), bottom: Math.min(rulers.content.bottom, view.y + view.height),
    } : rulers.content;
    if (content.left >= content.right || content.top >= content.bottom) return;
    const visibleRulers = { ...rulers, content };
    const range = visibleCells(layout, chart.rows, chart.cols, view);
    drawRulerBackground(ctx, layout, visibleRulers);
    const { fontSize } = layout;
    ctx.font = `500 ${fontSize}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#655b74";
    drawColumnNumbers(ctx, chart, layout, visibleRulers, range, view, focused, selection?.axis === "col" ? selection.indices : null);
    drawRowNumbers(ctx, chart, layout, visibleRulers, range, fontSize, focused, selection?.axis === "row" ? selection.indices : null);
  }

  function highlight(ctx, layout, rect, variant = "hover") {
    if (!rect) return;
    const { x, y, cell } = layout;
    const left = x + rect.left * cell + 1;
    const top = y + rect.top * cell + 1;
    const width = (rect.right - rect.left + 1) * cell - 1;
    const height = (rect.bottom - rect.top + 1) * cell - 1;
    const invalid = variant === "invalid";
    const stroke = variant === "stroke";
    ctx.save();
    ctx.fillStyle = invalid ? "#b7395b26" : stroke ? "#8d62ce45" : "#7852c72b";
    ctx.strokeStyle = invalid ? "#a33153" : stroke ? "#7045b7" : "#6842c2";
    ctx.lineWidth = variant === "hover" ? 1.25 : 1.65;
    if (variant === "selection" || variant === "paste") ctx.setLineDash([5, 3]);
    ctx.fillRect(left, top, width, height);
    ctx.strokeRect(left, top, width, height);
    ctx.restore();
  }

  function exportLayout(chart, legendItems, ctx) {
    for (let cell = 34; cell > 0; cell--) {
      const layout = metrics(chart, cell, ctx);
      const width = Math.max(layout.width + 56, 390);
      const columns = Math.max(1, Math.floor((width - 56) / 304));
      const legendRows = Math.ceil(legendItems / columns);
      const height = layout.height + 90 + (legendRows ? 43 + legendRows * 28 : 0);
      if (width <= 4096 && height <= 4096 && width * height <= 16000000) {
        return { layout, width, height, columns };
      }
    }
    throw new Error("Для экспорта такой схемы в PNG скройте легенду.");
  }

  async function exportCanvas(chart, onLayout) {
    const used = ChartModel.legend(chart);
    if (!await waitForImages(used)) throw new Error("Не удалось загрузить одно из обозначений.");
    const symbols = chart.showLegend ? used : [];
    const hasRepeat = chart.showLegend && chart.showRepeat && chart.repeat;
    const items = symbols.map((definition) => ({ definition, label: definition.label }));
    if (hasRepeat) items.push({ label: "Раппорт" });
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const { layout, width, height, columns } = exportLayout(chart, items.length, ctx);
    onLayout?.({
      top: (58 + layout.y) / height, bottom: (58 + layout.bottom) / height,
      left: (28 + layout.x) / width, right: (28 + layout.right) / width,
    });
    canvas.width = width;
    canvas.height = height;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#282239";
    ctx.font = "700 25px system-ui, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText(chart.title, 28, 34, canvas.width - 56);
    ctx.save();
    ctx.translate(28, 58);
    drawChart(ctx, chart, layout);
    drawNumbering(ctx, chart, layout);
    ctx.restore();
    if (!items.length) return canvas;

    const top = layout.height + 72;
    ctx.fillStyle = "#282239";
    ctx.font = "700 17px system-ui, sans-serif";
    ctx.fillText("Условные обозначения", 28, top);
    ctx.font = "15px system-ui, sans-serif";
    const columnWidth = (canvas.width - 56) / columns;
    for (const [index, { definition, label }] of items.entries()) {
      const x = 28 + (index % columns) * columnWidth;
      const y = top + 27 + Math.floor(index / columns) * 28;
      ctx.fillStyle = definition ? "#282239" : "#613aaf";
      if (definition) {
        ctx.strokeStyle = "#dcd4e6";
        ctx.strokeRect(x + .5, y - 10.5, 28, 22);
        drawPreview(ctx, definition, x + 1, y - 10, 27, 21);
      }
      if (label) ctx.fillText(label, x + (definition ? 38 : 0), y, columnWidth - 46);
    }
    return canvas;
  }

  return { icon, symbolCanvas, blockCanvas, watchImages, metrics, rowNumber, rulerPositions, numberingHit, drawChart, drawNumbering, highlightAxes, highlight, exportCanvas };
})();
