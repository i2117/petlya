const indexKey = "petlya.follow.index.v1";
const imageKey = (id) => `petlya.follow.image.v1.${id}`;
const maxFileSize = 25 * 1024 * 1024;
const minSpan = .004;
const byId = (name) => document.getElementById(`follow-${name}`);
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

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

function decode(blob) {
  const url = URL.createObjectURL(blob);
  const probe = new Image();
  probe.src = url;
  return probe.decode().then(() => ({ url, width: probe.naturalWidth }), () => {
    URL.revokeObjectURL(url);
    throw new Error("Не удалось открыть изображение. Попробуйте другой файл.");
  });
}

export function initKnitFollow({ storage, getChart, serializeChart, exportCanvas }) {
  const dialog = document.getElementById("knit-follow");
  const open = document.getElementById("open-knit-follow");
  const view = byId("viewport");
  const paper = byId("paper");
  const image = byId("image");
  const projects = byId("projects");
  const setup = byId("setup");
  const progressForm = byId("progress-form");
  const progressInput = byId("progress-input");
  const awake = byId("awake");
  const next = byId("next");
  const undo = byId("undo");
  const sessionImages = new Map();
  let sessions = [];
  let selected = null;
  let draft = null;
  let zoom = 1;
  let imageInfo = null;
  let queue = Promise.resolve();
  let loaded = false;
  let busy = false;
  let pick = null;
  let lock = null;
  let requestingLock = false;

  function notice(message = "") {
    const element = byId("notice");
    element.textContent = message;
    element.hidden = !message;
  }

  function saveIndex() {
    const value = { sessions: sessions.slice(), active: selected?.id };
    queue = queue.then(() => storage.write(indexKey, value)).catch(() => {
      notice("Не удалось сохранить прогресс в браузере. Текущий сеанс остаётся открыт.");
    });
    return queue;
  }

  function renderProjects() {
    const items = sessions.slice().reverse().map((session) => {
      const option = document.createElement("option");
      option.value = session.id;
      option.textContent = `${session.name} · ${session.done}/${session.rows}`;
      return option;
    });
    if ((!selected || draft?.newId) && items.length) {
      const option = new Option(draft?.newId ? "Новая картинка" : "Выберите схему", "", true, true);
      option.disabled = true;
      items.unshift(option);
    }
    projects.replaceChildren(...items);
    if (selected && !draft?.newId) projects.value = selected.id;
    projects.hidden = !items.length;
  }

  function showImage(info) {
    if (imageInfo) URL.revokeObjectURL(imageInfo.url);
    imageInfo = info;
    image.src = info.url;
    zoom = 1;
    view.scrollLeft = 0;
    sizePaper();
  }

  function sizePaper() {
    if (!imageInfo || !dialog.open) return;
    const available = Math.max(1, view.clientWidth - 28);
    paper.style.width = `${Math.round(Math.min(imageInfo.width, available) * zoom)}px`;
    byId("fit").textContent = zoom === 1 ? "По ширине" : `${Math.round(zoom * 100)}%`;
    byId("zoom-out").disabled = zoom <= .5;
    byId("zoom-in").disabled = zoom >= 24;
  }

  function center(y) {
    if (!dialog.open || !imageInfo || view.hidden) return;
    const outer = view.getBoundingClientRect();
    const rect = paper.getBoundingClientRect();
    view.scrollTop += rect.top - outer.top + y * rect.height - view.clientHeight / 2;
  }

  function currentCenter() {
    const data = draft || selected;
    if (!data) return;
    const { current } = followBands({ ...data, done: Math.min(data.done, data.rows - 1) });
    const at = draft ? (data.top + data.bottom) / 2 : (current[0] + current[1]) / 2;
    center(at);
  }

  function setZoom(value) {
    const outer = view.getBoundingClientRect();
    const before = paper.getBoundingClientRect();
    const horizontal = clamp((outer.left + view.clientWidth / 2 - before.left) / Math.max(1, before.width), 0, 1);
    const vertical = clamp((outer.top + view.clientHeight / 2 - before.top) / Math.max(1, before.height), 0, 1);
    zoom = clamp(value, .5, 24);
    sizePaper();
    const after = paper.getBoundingClientRect();
    view.scrollLeft += after.left - outer.left + horizontal * after.width - view.clientWidth / 2;
    if (draft) center(vertical);
    else currentCenter();
  }

  function render() {
    const data = draft || selected;
    byId("empty").hidden = Boolean(data);
    byId("reader").hidden = !data;
    setup.hidden = !draft;
    byId("footer").hidden = !selected || Boolean(draft);
    byId("align").hidden = selected?.kind !== "image" || Boolean(draft);
    byId("modes").hidden = Boolean(draft);
    byId("center").hidden = Boolean(draft);
    paper.toggleAttribute("data-picking", Boolean(pick));
    renderProjects();
    if (!data) return;
    image.alt = `Схема вязания «${data.name}»`;
    if (draft) {
      byId("title").textContent = "Настройка картинки";
      byId("save-setup").textContent = draft.id ? "Сохранить границы" : "Начать вязать";
      byId("save-setup").disabled = Boolean(pick);
      byId("setup-tip").textContent = pick === "second"
        ? "Теперь нажмите на противоположный край рядов."
        : pick === "first" ? "Нажмите на верхний или нижний край рядов."
          : "Если вокруг сетки есть поля, заголовок или легенда, укажите границы рядов.";
      paintBand(byId("guide"), pick === "second" ? draft.edge : 0, pick === "second" ? draft.edge + .001 : 0);
      paintBand(byId("active-band"), draft.top, draft.bottom);
      for (const name of ["done-band", "shade-top", "shade-bottom"]) byId(name).hidden = true;
    } else {
      byId("title").textContent = data.name;
      byId("guide").hidden = true;
      const completed = data.done >= data.rows;
      const focus = data.mode === "focus" && !completed;
      const { current, done } = followBands(data);
      paintBand(byId("active-band"), completed ? 0 : current[0], completed ? 0 : current[1]);
      paintBand(byId("done-band"), ...done);
      paintBand(byId("shade-top"), 0, focus ? current[0] : 0);
      paintBand(byId("shade-bottom"), focus ? current[1] : 1, 1);
      byId("overview").setAttribute("aria-pressed", String(data.mode !== "focus"));
      byId("focus").setAttribute("aria-pressed", String(data.mode === "focus"));
      byId("current").textContent = completed ? "Схема провязана" : `Ряд ${1 + data.done * data.step}`;
      const percent = completed ? 100 : Math.floor(data.done / data.rows * 100);
      byId("count").textContent = `${data.done} из ${data.rows} · ${percent}%`;
      byId("progress").max = data.rows;
      byId("progress").value = data.done;
      next.disabled = completed;
      undo.disabled = data.done === 0;
    }
    sizePaper();
  }

  async function loadSession(session) {
    const blob = sessionImages.get(session.id) ?? (storage.supportsBlobs && await storage.read(imageKey(session.id)));
    if (!(blob instanceof Blob)) throw new Error("Картинка этой схемы недоступна. Загрузите её ещё раз.");
    if (!progressForm.hidden) toggleProgress(false);
    showImage(await decode(blob));
    selected = session;
    draft = null;
    pick = null;
    render();
    currentCenter();
  }

  async function task(action) {
    if (busy) return;
    busy = true;
    for (const id of ["from-chart", "upload", "projects"]) byId(id).disabled = true;
    notice();
    try {
      await action();
    } catch (error) {
      notice(error.message || "Не удалось открыть схему.");
      renderProjects();
    } finally {
      busy = false;
      for (const id of ["from-chart", "upload", "projects"]) byId(id).disabled = false;
    }
  }

  async function register(session, blob, info) {
    if (storage.supportsBlobs) {
      try {
        await storage.write(imageKey(session.id), blob);
      } catch {
        sessionImages.set(session.id, blob);
        session.temporary = true;
        notice("Места в хранилище браузера не хватает. Эта схема доступна до перезагрузки страницы.");
      }
    } else {
      sessionImages.set(session.id, blob);
      session.temporary = true;
      notice("Хранилище браузера недоступно. Эта схема доступна до перезагрузки страницы.");
    }
    if (!progressForm.hidden) toggleProgress(false);
    sessions.push(session);
    selected = session;
    draft = null;
    pick = null;
    if (info !== imageInfo) showImage(info);
    render();
    currentCenter();
    await saveIndex();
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
    if (!progressForm.hidden) toggleProgress(false);
    update({ done }, true);
    if (focused === next && next.disabled) undo.focus({ preventScroll: true });
    if (focused === undo && undo.disabled) next.focus({ preventScroll: true });
  }

  function startSetup(data) {
    if (!progressForm.hidden) toggleProgress(false);
    draft = { ...data };
    pick = null;
    byId("rows").value = data.rows;
    byId("direction").value = data.direction;
    render();
    currentCenter();
    if (dialog.open) byId("rows").focus({ preventScroll: true });
  }

  function toggleProgress(show) {
    progressForm.hidden = !show;
    byId("set-progress").setAttribute("aria-expanded", String(show));
    if (show) {
      progressInput.max = selected.rows;
      progressInput.value = selected.done;
      progressInput.focus();
      progressInput.select();
    }
  }

  function releaseLock() {
    if (lock) lock.release().catch(() => {});
    lock = null;
  }

  async function refreshLock() {
    if (!awake.checked || !dialog.open || document.visibilityState !== "visible") {
      releaseLock();
      return;
    }
    if (lock || requestingLock) return;
    requestingLock = true;
    try {
      const acquired = await navigator.wakeLock.request("screen");
      lock = acquired;
      acquired.addEventListener("release", () => { if (lock === acquired) lock = null; });
      if (!awake.checked || !dialog.open || document.visibilityState !== "visible") releaseLock();
    } catch {
      awake.checked = false;
      notice("Браузер не смог удержать экран включённым.");
    } finally {
      requestingLock = false;
    }
  }

  open.disabled = false;
  open.addEventListener("click", () => {
    dialog.showModal();
    if (!loaded) task(async () => {
      loaded = true;
      let saved;
      try { saved = await storage.read(indexKey); } catch { /* Storage can be disabled. */ }
      sessions = Array.isArray(saved?.sessions) ? saved.sessions.filter((session) => !session.temporary) : [];
      renderProjects();
      const last = sessions.find(({ id }) => id === saved?.active) ?? sessions.at(-1);
      if (last) await loadSession(last);
    });
    render();
    currentCenter();
    refreshLock();
  });
  dialog.addEventListener("close", releaseLock);
  image.addEventListener("load", () => {
    sizePaper();
    currentCenter();
  });
  new ResizeObserver(() => sizePaper()).observe(view);
  if (navigator.wakeLock) {
    byId("awake-wrap").hidden = false;
    awake.addEventListener("change", refreshLock);
    document.addEventListener("visibilitychange", refreshLock);
  }

  byId("from-chart").addEventListener("click", () => task(async () => {
    const chart = getChart();
    const id = await sourceId("chart", new TextEncoder().encode(JSON.stringify(serializeChart(chart))));
    const existing = sessions.find((session) => session.id === id);
    if (existing) {
      await loadSession(existing);
      await saveIndex();
      return;
    }
    let bounds;
    const canvas = await exportCanvas(chart, (value) => { bounds = value; });
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob || !bounds) throw new Error("Не удалось открыть схему из редактора.");
    await register({
      id, kind: "chart", name: chart.title, rows: chart.rows, direction: "up",
      step: chart.oddRows ? 2 : 1, ...bounds, done: 0, mode: "overview",
    }, blob, await decode(blob));
  }));

  byId("upload").addEventListener("click", () => byId("file").click());
  byId("file").addEventListener("change", (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    task(async () => {
      if (file.size > maxFileSize) throw new Error("Картинка слишком большая. Выберите файл до 25 МБ.");
      if (!/\.(png|jpe?g|webp|avif)$/i.test(file.name) && !/^image\/(png|jpeg|webp|avif)$/.test(file.type)) {
        throw new Error("Выберите картинку PNG, JPG, WebP или AVIF.");
      }
      const id = await sourceId("image", await file.arrayBuffer());
      const existing = sessions.find((session) => session.id === id);
      if (existing) {
        await loadSession(existing);
        await saveIndex();
        return;
      }
      showImage(await decode(file));
      startSetup({
        newId: id, blob: file, kind: "image", name: file.name.replace(/\.[^.]+$/, "") || "Картинка",
        rows: 20, direction: "up", step: 1, top: 0, bottom: 1, done: 0, mode: "overview",
      });
    });
  });
  projects.addEventListener("change", () => task(async () => {
    const session = sessions.find(({ id }) => id === projects.value);
    if (session) {
      await loadSession(session);
      await saveIndex();
    }
  }));

  byId("align").addEventListener("click", () => startSetup(selected));
  byId("pick").addEventListener("click", () => {
    pick = pick ? null : "first";
    render();
  });
  paper.addEventListener("click", (event) => {
    if (!draft || !pick) return;
    const rect = paper.getBoundingClientRect();
    const y = clamp((event.clientY - rect.top) / rect.height, 0, 1);
    if (pick === "first") {
      draft.edge = y;
      pick = "second";
    } else {
      if (Math.abs(y - draft.edge) < minSpan) {
        notice("Укажите противоположный край, чуть дальше от первой отметки.");
        return;
      }
      draft.top = Math.min(y, draft.edge);
      draft.bottom = Math.max(y, draft.edge);
      delete draft.edge;
      pick = null;
    }
    notice();
    render();
  });
  byId("cancel-setup").addEventListener("click", () => task(async () => {
    if (selected) {
      await loadSession(selected);
    } else {
      if (imageInfo) URL.revokeObjectURL(imageInfo.url);
      imageInfo = draft = pick = null;
      image.removeAttribute("src");
      render();
    }
  }));
  setup.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!draft || pick) return;
    task(async () => {
      const { id, newId, blob, edge, ...data } = draft;
      data.rows = byId("rows").valueAsNumber;
      data.direction = byId("direction").value;
      data.done = Math.min(data.done, data.rows);
      if (id) {
        draft = null;
        await update(data, true);
      } else {
        await register({ id: newId, ...data }, blob, imageInfo);
      }
      if (dialog.open) view.focus({ preventScroll: true });
    });
  });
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
  byId("set-progress").addEventListener("click", () => toggleProgress(progressForm.hidden));
  byId("cancel-progress").addEventListener("click", () => {
    toggleProgress(false);
    byId("set-progress").focus();
  });
  progressForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const done = progressInput.valueAsNumber;
    toggleProgress(false);
    update({ done }, true);
    (next.disabled ? undo : next).focus({ preventScroll: true });
  });
}
