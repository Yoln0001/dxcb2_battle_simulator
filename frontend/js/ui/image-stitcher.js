"use strict";
(() => {
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const button = (text, action) => {
    const node = el("button", text);
    node.type = "button";
    node.onclick = action;
    return node;
  };
  const dialog = el("dialog", undefined, "image-stitcher-dialog");
  dialog.setAttribute("aria-label", "图片拼接");
  const heading = el("div", undefined, "dialog-head");
  heading.append(el("h2", "图片拼接"), button("×", () => dialog.close()));
  heading.lastChild.setAttribute("aria-label", "关闭图片拼接");
  const picker = el("input");
  picker.type = "file";
  picker.accept = "image/*";
  picker.multiple = true;
  picker.hidden = true;
  const toolbar = el("div", undefined, "image-stitcher-toolbar");
  const zoom = el("select");
  zoom.setAttribute("aria-label", "预览缩放");
  for (const value of [10, 25, 50, 75, 100, 150]) {
    const option = el("option", value + "%");
    option.value = String(value);
    zoom.append(option);
  }
  zoom.value = "50";
  const transparent = el("input");
  transparent.type = "checkbox";
  const transparentLabel = el("label");
  transparentLabel.append(transparent, el("span", "透明背景"));
  const viewport = el("div", undefined, "image-stitcher-viewport");
  const spacer = el("div", undefined, "image-stitcher-spacer");
  const board = el("div", undefined, "image-stitcher-board");
  spacer.append(board);
  viewport.append(spacer);
  const inspector = el("div", undefined, "image-stitcher-inspector");
  const selectedName = el("span", "未选择图片");
  const scaleInput = el("input");
  scaleInput.type = "number";
  scaleInput.min = "1";
  scaleInput.max = "1000";
  scaleInput.step = "any";
  scaleInput.setAttribute("aria-label", "所选图片尺寸百分比");
  const scaleLabel = el("label");
  scaleLabel.append(el("span", "图片尺寸"), scaleInput, el("span", "%"));
  const status = el("span");
  status.setAttribute("aria-live", "polite");
  let items = [], selected = null, importing = false, exporting = false;
  const factor = () => Number(zoom.value) / 100;
  const bounds = () => {
    if (!items.length) return { x: 0, y: 0, width: 0, height: 0 };
    const x = Math.min(...items.map((item) => item.x));
    const y = Math.min(...items.map((item) => item.y));
    return { x, y,
      width: Math.ceil(Math.max(...items.map((item) => item.x + item.width)) - x),
      height: Math.ceil(Math.max(...items.map((item) => item.y + item.height)) - y) };
  };
  function refresh() {
    const box = bounds(), k = factor();
    const width = Math.max(1200, box.x + box.width + 120);
    const height = Math.max(700, box.y + box.height + 120);
    Object.assign(board.style, { width: width + "px", height: height + "px", transform: "scale(" + k + ")" });
    Object.assign(spacer.style, { width: width * k + "px", height: height * k + "px" });
    board.classList.toggle("is-empty", !items.length);
    board.classList.toggle("is-transparent", transparent.checked);
    items.forEach((item, index) => {
      Object.assign(item.node.style, { left: item.x + "px", top: item.y + "px",
        width: item.width + "px", height: item.height + "px", zIndex: String(index + 1),
        "--handle-size": 14 / k + "px", "--selection-width": 2 / k + "px" });
      item.node.classList.toggle("is-selected", item === selected);
      item.node.setAttribute("aria-pressed", String(item === selected));
    });
    selectedName.textContent = selected?.name || "未选择图片";
    scaleInput.disabled = !selected;
    scaleInput.value = selected ? String(Math.round(selected.width / selected.image.naturalWidth * 10000) / 100) : "";
    for (const control of [remove, forward, backward]) control.disabled = !selected;
    download.disabled = !items.length || importing || exporting;
    clear.disabled = !items.length || importing || exporting;
    status.textContent = importing ? "正在添加图片…" :
      items.length ? items.length + " 张图片 · 导出尺寸 " + box.width + " × " + box.height + " 像素" : "拖入多张图片，或点击添加图片";
  }
  function select(item) { selected = item; refresh(); }
  function fit() {
    const box = bounds();
    if (!box.width) return;
    const value = Math.max(1, Math.min(100,
      Math.floor(Math.min((viewport.clientWidth - 30) / (box.x + box.width + 120),
        (viewport.clientHeight - 30) / (box.y + box.height + 120)) * 100)));
    let option = [...zoom.options].find((node) => Number(node.value) === value);
    if (!option) {
      option = el("option", value + "%");
      option.value = String(value);
      zoom.append(option);
    }
    zoom.value = String(value);
    refresh();
  }
  function moveLayer(direction) {
    if (!selected) return;
    const index = items.indexOf(selected), next = index + direction;
    if (next < 0 || next >= items.length) return;
    [items[index], items[next]] = [items[next], items[index]];
    refresh();
  }
  const remove = button("删除所选", () => {
    if (!selected) return;
    selected.node.remove();
    URL.revokeObjectURL(selected.url);
    items = items.filter((item) => item !== selected);
    select(items.at(-1) || null);
  });
  const forward = button("上移一层", () => moveLayer(1));
  const backward = button("下移一层", () => moveLayer(-1));
  const clear = button("清空图片", () => {
    for (const item of items) { item.node.remove(); URL.revokeObjectURL(item.url); }
    items = []; select(null);
  });
  function arrange(vertical) {
    let position = 0;
    for (const item of items) {
      item.x = vertical ? 0 : position;
      item.y = vertical ? position : 0;
      position += vertical ? item.height : item.width;
    }
    refresh(); fit();
  }
  const download = button("导出 PNG", async () => {
    if (!items.length || importing || exporting) return;
    const box = bounds();
    if (box.width > 32767 || box.height > 32767 || box.width * box.height > 64_000_000) {
      window.showToast("拼接图片过大，请缩小图片尺寸或减少图片间的空白后再导出。");
      return;
    }
    exporting = true; refresh();
    try {
      const canvas = el("canvas");
      canvas.width = box.width;
      canvas.height = box.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw Error("无法创建导出画布，请缩小图片尺寸");
      if (!transparent.checked) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      for (const item of items)
        ctx.drawImage(item.image, item.x - box.x, item.y - box.y, item.width, item.height);
      await window.BatchResultExport.downloadCanvas(canvas, "图片拼接.png");
    } catch (error) {
      window.showToast("导出失败：" + error.message);
    } finally { exporting = false; refresh(); }
  });
  download.className = "primary";
  toolbar.append(button("添加图片", () => picker.click()), button("适应窗口", fit),
    el("span", "预览"), zoom, button("横向排列", () => arrange(false)),
    button("纵向排列", () => arrange(true)), transparentLabel, clear, download);
  inspector.append(selectedName, scaleLabel, backward, forward, remove);
  dialog.append(heading, toolbar,
    el("p", "拖入图片后，拖动图片调整位置，拖动右下角等比例缩放。预览缩放只影响显示；导出按实际图片尺寸自动裁边。", "image-stitcher-help"),
    viewport, inspector, status, picker);
  document.body.append(dialog);

  function wire(item) {
    const resize = el("span", undefined, "image-stitcher-resize");
    resize.setAttribute("aria-hidden", "true");
    item.node.append(item.image, resize);
    item.node.tabIndex = 0;
    item.node.setAttribute("role", "button");
    item.node.setAttribute("aria-label", item.name);
    item.node.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      select(item);
      const resizing = event.target === resize;
      const start = { x: event.clientX, y: event.clientY, left: item.x, top: item.y, width: item.width, height: item.height, k: factor() };
      item.node.setPointerCapture(event.pointerId);
      const move = (event) => {
        const dx = (event.clientX - start.x) / start.k;
        const dy = (event.clientY - start.y) / start.k;
        if (resizing) {
          const ratio = Math.max(0.01, Math.min(10 * item.image.naturalWidth / start.width,
            1 + (dx * start.width + dy * start.height) / (start.width ** 2 + start.height ** 2)));
          item.width = start.width * ratio; item.height = start.height * ratio;
        } else {
          item.x = Math.max(0, Math.round(start.left + dx));
          item.y = Math.max(0, Math.round(start.top + dy));
        }
        refresh();
      };
      const end = () => {
        item.node.removeEventListener("pointermove", move);
        item.node.removeEventListener("pointerup", end);
        item.node.removeEventListener("pointercancel", end);
        item.node.removeEventListener("lostpointercapture", end);
      };
      item.node.addEventListener("pointermove", move);
      item.node.addEventListener("pointerup", end);
      item.node.addEventListener("pointercancel", end);
      item.node.addEventListener("lostpointercapture", end);
    });
    item.node.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault(); select(item);
      }
    });
    board.append(item.node);
  }
  async function addFiles(files) {
    if (importing || exporting) return;
    const images = [...files].filter((file) => file.type.startsWith("image/"));
    if (!images.length) {
      window.showToast("请拖入或选择图片文件。");
      return;
    }
    importing = true; refresh();
    let failed = 0;
    try {
      for (const file of images) {
        const url = URL.createObjectURL(file);
        try {
          const image = new Image();
          await new Promise((resolve, reject) => {
            image.onload = resolve;
            image.onerror = () => reject(Error("图片无法读取"));
            image.src = url;
          });
          if (!image.naturalWidth || !image.naturalHeight) throw Error("图片尺寸无效");
          image.draggable = false;
          image.alt = file.name;
          const last = items.at(-1);
          const item = { image, url, name: file.name,
            x: last ? last.x + 40 : 0, y: last ? last.y + last.height + 20 : 0,
            width: image.naturalWidth, height: image.naturalHeight,
            node: el("div", undefined, "image-stitcher-item") };
          items.push(item); wire(item); selected = item;
        } catch {
          URL.revokeObjectURL(url); failed++;
        }
      }
    } finally {
      importing = false; picker.value = ""; refresh(); fit();
    }
    if (failed) window.showToast(failed + " 张图片无法读取，其他图片已添加。");
  }
  picker.onchange = () => addFiles(picker.files);
  dialog.addEventListener("dragover", (event) => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    viewport.classList.add("is-dragging");
  });
  dialog.addEventListener("dragleave", (event) => {
    if (!dialog.contains(event.relatedTarget)) viewport.classList.remove("is-dragging");
  });
  dialog.addEventListener("drop", (event) => {
    event.preventDefault();
    viewport.classList.remove("is-dragging");
    addFiles(event.dataTransfer?.files || []);
  });
  board.addEventListener("pointerdown", (event) => { if (event.target === board) select(null); });
  zoom.onchange = refresh;
  transparent.onchange = refresh;
  scaleInput.onchange = () => {
    const percent = Number(scaleInput.value);
    if (!selected || !Number.isFinite(percent) || percent < 1 || percent > 1000) {
      refresh(); return;
    }
    selected.width = selected.image.naturalWidth * percent / 100;
    selected.height = selected.image.naturalHeight * percent / 100;
    refresh();
  };
  document.querySelector("#open-image-stitcher").onclick = () => {
    document.querySelector("#other-features").open = false;
    dialog.showModal(); refresh();
  };
  refresh();
})();
