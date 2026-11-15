"use strict";
(() => {
  const el = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const menu = document.querySelector("#other-features");
  const open = document.querySelector("#open-trophy-ratings");
  const ranks = ["S", "A", "B", "C", "D"];
  const colors = ["#f4aaa2", "#f6c39c", "#f4de9b", "#d3e3a7", "#b6dfd0"];
  const dialog = el("dialog", undefined, "trophy-rating-dialog");
  dialog.setAttribute("aria-labelledby", "trophy-rating-title");
  const header = el("div", undefined, "dialog-head");
  const heading = el("h2", "战利品评价");
  heading.id = "trophy-rating-title";
  const close = el("button", "×");
  close.type = "button";
  close.setAttribute("aria-label", "关闭战利品评价");
  close.onclick = () => {
    if (canDiscard()) dialog.close();
  };
  dialog.addEventListener("cancel", (event) => {
    if (!canDiscard()) event.preventDefault();
  });
  header.append(heading, close);
  const controls = el("div", undefined, "trophy-rating-record-controls");
  const recordPicker = el("select");
  recordPicker.setAttribute("aria-label", "已保存的评价记录");
  const create = el("button", "新建评价记录");
  create.type = "button";
  controls.append(recordPicker, create);
  const editor = el("section");
  const actions = el("div", undefined, "trophy-rating-record-controls");
  const name = el("input");
  name.type = "text";
  name.placeholder = "评价记录名称";
  name.maxLength = 60;
  name.setAttribute("aria-label", name.placeholder);
  const save = el("button", "保存记录");
  save.type = "button";
  save.className = "primary";
  const exportButton = el("button", "导出图片");
  exportButton.type = "button";
  actions.append(name, save, exportButton);
  const help = el("p", "拖动战利品到评级行，或先点选战利品，再点击评级。");
  const status = el("p", "", "trophy-rating-status");
  status.setAttribute("role", "status");
  const board = el("div", undefined, "trophy-rating-board");
  const pool = el("section", undefined, "trophy-rating-pool");
  const poolHeader = el("div", undefined, "trophy-rating-pool-header");
  const poolTitle = el("h3", "未评级");
  const search = el("input");
  search.type = "search";
  search.placeholder = "搜索未评级战利品";
  search.setAttribute("aria-label", search.placeholder);
  function picker(title, control = el("select")) {
    const label = el(control.tagName === "SELECT" ? "label" : "div");
    label.className = "trophy-rating-picker";
    label.append(el("span", title), control);
    return { label, control };
  }
  const filterPicker = picker("筛选属性", window.TrophyLibrary.attributePicker("评价战利品筛选属性", "全部属性"));
  const sortPicker = picker("排序属性", window.TrophyLibrary.attributePicker("评价战利品排序属性", "默认顺序", true));
  const directionPicker = picker("排序方向");
  const returnButton = el("button", "移回未评级");
  returnButton.type = "button";
  const remaining = el("div", undefined, "trophy-rating-items");
  poolHeader.append(poolTitle, search, returnButton);
  const filters = el("div", undefined, "trophy-rating-pool-filters");
  filters.append(filterPicker.label, sortPicker.label, directionPicker.label);
  pool.append(poolHeader, filters, remaining);
  editor.append(actions, help, board, pool);
  dialog.append(header, controls, status, editor);
  document.body.append(dialog);

  let items = new Map();
  let ratings = new Map();
  let storedItems = new Map();
  let records = [];
  let activeId = null;
  let storageKey = "";
  let modified = false;
  let selectedId = null;
  let draggedId = null;
  const rows = new Map();

  const getItem = (id) => items.get(id) || storedItems.get(id);
  const rankedItems = (rank) =>
    [...ratings].filter(([, value]) => value === rank).map(([id]) => getItem(id)).filter(Boolean);

  function canDiscard() {
    return !modified || confirm("当前评价有未保存的修改，确定放弃吗？");
  }

  function drawRecords() {
    const prompt = el("option", "选择已保存的评价记录");
    prompt.value = "";
    recordPicker.replaceChildren(prompt);
    for (const record of records) {
      const option = el("option", record.name);
      option.value = record.id;
      recordPicker.append(option);
    }
    recordPicker.value = records.some((record) => record.id === activeId) ? activeId : "";
    recordPicker.disabled = !records.length;
  }

  function showRecord(record) {
    activeId = record?.id ?? null;
    storedItems = new Map((record?.entries || []).map((item) => [item.id, item]));
    ratings = new Map((record?.entries || []).map(({ id, rank }) => [id, rank]));
    modified = false;
    selectedId = null;
    draggedId = null;
    name.value = record?.name ?? "";
    editor.hidden = !record;
    status.textContent = record ? "" : "请新建评价记录，或选择已保存的记录。";
    drawRecords();
    if (record) draw();
  }

  create.onclick = () => {
    if (!canDiscard()) return;
    showRecord({ id: crypto.randomUUID(), name: "", entries: [] });
    name.focus();
  };
  recordPicker.onchange = () => {
    const record = records.find((item) => item.id === recordPicker.value);
    if (record && canDiscard()) showRecord(record);
    else drawRecords();
  };
  name.oninput = () => { modified = true; };
  save.onclick = () => {
    const title = name.value.trim();
    if (!title) {
      status.textContent = "请填写评价记录名称。";
      name.focus();
      return;
    }
    const entries = [...ratings].map(([id, rank]) => {
      const { name, relicId } = getItem(id);
      return { id, name, relicId, rank };
    });
    const record = { id: activeId, name: title, entries };
    const next = [...records];
    const index = next.findIndex((item) => item.id === activeId);
    if (index < 0) next.push(record);
    else next[index] = record;
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      records = next;
      modified = false;
      name.value = title;
      drawRecords();
      status.textContent = "评价记录已保存。";
    } catch (error) {
      status.textContent = "保存失败：" + error.message;
    }
  };

  function select(id) {
    selectedId = id;
    for (const item of dialog.querySelectorAll("[data-trophy-id]"))
      item.setAttribute("aria-pressed", String(item.dataset.trophyId === id));
    returnButton.disabled = !ratings.has(id);
    status.textContent = id ? "已选中 " + getItem(id).name : "";
  }

  function move(id, rank) {
    const item = getItem(id);
    if (!item || (ratings.get(id) ?? null) === rank) return;
    modified = true;
    if (rank) ratings.set(id, rank);
    else ratings.delete(id);
    selectedId = null;
    draw();
    status.textContent = item.name + (rank ? "已放入 " + rank + " 级" : "已移回未评级");
  }

  function dropTarget(node, rank) {
    node.addEventListener("dragover", (event) => {
      if (!draggedId) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
    });
    node.addEventListener("drop", (event) => {
      if (!draggedId) return;
      event.preventDefault();
      const id = draggedId;
      draggedId = null;
      move(id, rank);
    });
  }

  for (const [index, rank] of ranks.entries()) {
    const row = el("div", undefined, "trophy-rating-row");
    const label = el("button", rank, "trophy-rating-label");
    label.type = "button";
    label.dataset.rank = rank;
    label.style.backgroundColor = colors[index];
    label.setAttribute("aria-label", "放入 " + rank + " 级");
    label.onclick = () => {
      if (selectedId) move(selectedId, rank);
      else status.textContent = "请先选择战利品。";
    };
    const list = el("div", undefined, "trophy-rating-items");
    row.append(label, list);
    dropTarget(row, rank);
    rows.set(rank, list);
    board.append(row);
  }

  function card(item) {
    const button = el("button", undefined, "trophy-rating-card");
    button.type = "button";
    button.dataset.trophyId = item.id;
    button.setAttribute("aria-pressed", String(item.id === selectedId));
    button.append(el("span", item.name));
    window.LocalItemIcons?.show(button, "trophy", item);
    button.draggable = true;
    button.onclick = () => select(selectedId === item.id ? null : item.id);
    button.addEventListener("dragstart", (event) => {
      draggedId = item.id;
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", item.name);
    });
    button.addEventListener("dragend", () => { draggedId = null; });
    return button;
  }

  function fillPicker(control, choices) {
    control.replaceChildren(...choices.map(([key, title]) => {
      const option = el("option", title.replace(/ %$/, ""));
      option.value = key;
      return option;
    }));
  }

  let attributeLabels;
  function drawPool() {
    const filter = filterPicker.control.value;
    const sort = sortPicker.control.value;
    directionPicker.control.disabled = !sort;
    const rows = [...items.values()].filter((item) => !ratings.has(item.id));
    const matching = window.TrophyLibrary.filterAndSort(rows, {
      query: search.value,
      filter,
      sort,
      direction: directionPicker.control.value,
    });
    remaining.replaceChildren(...matching.map((item) => {
      const button = card(item);
      for (const key of new Set((sort || filter).split(",").filter(Boolean))) {
        const value = item.attributes[key];
        if (key === "firstStrike" && item.firstStrike) button.append(el("small", "先发制人"));
        else if (value !== undefined) {
          const label = attributeLabels.get(key);
          const unit = label.endsWith("%") ? "%" : "";
          button.append(el("small", label.replace(/ %$/, "") + " " + value + unit));
        }
      }
      return button;
    }));
    if (!matching.length)
      remaining.append(el("p", rows.length ? "没有匹配的未评级战利品。" : "没有未评级战利品。"));
  }

  function draw() {
    for (const [rank, list] of rows) {
      list.replaceChildren(...rankedItems(rank).map(card));
    }
    drawPool();
    returnButton.disabled = !ratings.has(selectedId);
  }

  async function trophyIcon(item) {
    const source = await window.LocalItemIcons?.source?.("trophy", item);
    if (!source) return null;
    const image = new Image();
    image.src = source;
    try {
      await image.decode();
      return image;
    } catch {
      return null;
    }
  }

  exportButton.onclick = async () => {
    const title = name.value.trim() || "战利品评价";
    const rowItems = ranks.map(rankedItems);
    const width = 960, margin = 24, labelWidth = 66, columns = 5, cardHeight = 42;
    const cardWidth = (width - margin * 2 - labelWidth - 12) / columns;
    const rowHeights = rowItems.map((items) => Math.max(1, Math.ceil(items.length / columns)) * cardHeight + 12);
    const height = 72 + rowHeights.reduce((sum, value) => sum + value, 0) + margin;
    exportButton.disabled = true;
    try {
      const icons = new Map(await Promise.all(rowItems.flat().map(async (item) => [
        item.id, await trophyIcon(item),
      ])));
      const canvas = el("canvas");
      const density = height > 4096 ? 1 : 2;
      canvas.width = width * density;
      canvas.height = height * density;
      const ctx = canvas.getContext("2d");
      ctx.scale(density, density);
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = "#284553";
      ctx.textBaseline = "middle";
      ctx.font = 'bold 25px "Microsoft YaHei", sans-serif';
      ctx.fillText(title, margin, 35, width - margin * 2);
      let y = 72;
      for (const [index, rank] of ranks.entries()) {
        const rowHeight = rowHeights[index];
        ctx.fillStyle = "#f4f8f9";
        ctx.fillRect(margin, y, width - margin * 2, rowHeight - 1);
        ctx.fillStyle = colors[index];
        ctx.fillRect(margin, y, labelWidth, rowHeight - 1);
        ctx.fillStyle = "#284553";
        ctx.font = 'bold 24px "Microsoft YaHei", sans-serif';
        ctx.fillText(rank, margin + 24, y + rowHeight / 2);
        ctx.font = '14px "Microsoft YaHei", sans-serif';
        rowItems[index].forEach((item, columnIndex) => {
          const x = margin + labelWidth + 6 + columnIndex % columns * cardWidth;
          const top = y + 6 + Math.floor(columnIndex / columns) * cardHeight;
          ctx.fillStyle = "#fff";
          ctx.fillRect(x, top, cardWidth - 6, cardHeight - 6);
          const icon = icons.get(item.id);
          if (icon) ctx.drawImage(icon, x + 7, top + 5, 26, 26);
          const offset = icon ? 39 : 8;
          ctx.fillStyle = "#284553";
          ctx.fillText(item.name, x + offset, top + 18, cardWidth - offset - 12);
        });
        y += rowHeight;
      }
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw Error("无法生成 PNG");
      const url = URL.createObjectURL(blob);
      const link = el("a");
      link.href = url;
      link.download = title + ".png";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      status.textContent = "导出失败：" + error.message;
    } finally {
      exportButton.disabled = false;
    }
  };

  search.oninput = (event) => {
    if (!event.isComposing) drawPool();
  };
  search.addEventListener("compositionend", drawPool);
  for (const { control } of [filterPicker, sortPicker, directionPicker]) control.onchange = drawPool;
  window.ConfigurationFilters?.register(
    "trophyRatings", {
      search, filter: filterPicker.control, sort: sortPicker.control, direction: directionPicker.control,
    }, () => { if (!editor.hidden) drawPool(); },
    { deferred: true, defaults: { filter: "", sort: "", direction: "desc" } },
  );
  returnButton.onclick = () => move(selectedId, null);
  dropTarget(pool, null);
  document.addEventListener("click", (event) => {
    if (menu.open && !menu.contains(event.target)) menu.open = false;
  });
  open.onclick = async () => {
    menu.open = false;
    open.disabled = true;
    try {
      await window.AppRequests?.ready;
      const library = window.PlayerLibraries?.current.trophies || "";
      const trophies = await window.TrophyLibrary.readItems();
      items = new Map(trophies.map((item) => [item.id, item]));
      if (!attributeLabels) {
        attributeLabels = new Map(window.TrophyLibrary.attributeLabels());
        filterPicker.control.setChoices([...attributeLabels, ["firstStrike", "先发制人"]]);
        sortPicker.control.setChoices(attributeLabels);
        fillPicker(directionPicker.control, [["desc", "从高到低"], ["asc", "从低到高"]]);
        window.ConfigurationFilters?.ready("trophyRatings");
      }
      storageKey = "dungeon2-trophy-ratings-v1:" + library;
      records = JSON.parse(localStorage.getItem(storageKey) || "[]");
      showRecord(null);
      dialog.showModal();
    } catch (error) {
      window.showToast(error.message);
    } finally {
      open.disabled = false;
    }
  };
})();
