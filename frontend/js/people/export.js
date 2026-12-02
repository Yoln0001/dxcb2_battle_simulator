"use strict";
(() => {
  const defaults = [
    "strength", "magic", "technique", "speed", "constitution", "weaponPower",
    "hitRate", "physicalDamage", "magicDamage", "dotDamage", "criticalMultiplier", "domainRing",
  ];
  const el = (tag, text) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (text, action) => {
    const node = el("button", text);
    node.type = "button";
    node.onclick = action;
    return node;
  };

  document.querySelector("#open-people-export").onclick = () => {
    document.querySelector("#other-features").open = false;
    const panel = window.getPartyPanelsForExport();
    if (!panel) return;
    if (!panel.people.length) {
      window.showToast("请先开启至少一名角色的参战开关。");
      return;
    }
    showPicker(panel);
  };

  function drawPeople(people, attributes, title = "") {
    const canvas = el("canvas");
    const ctx = canvas.getContext("2d");
    const font = '20px "Microsoft YaHei", "PingFang SC", sans-serif';
    const rows = [
      ["属性", ...people.map(({ name }) => name)],
      ...attributes.map(({ key, title, percent }) => [
        title,
        ...people.map(({ stats }) => {
          const value = stats[key];
          if (value == null) return "—";
          return percent ? Number(value).toFixed(1) + "%" : String(value);
        }),
      ]),
    ];
    ctx.font = "600 " + font;
    const widths = rows[0].map((_, column) =>
      Math.ceil(Math.max(150, ...rows.map((row) => ctx.measureText(row[column]).width + 40))),
    );
    const rowHeight = 46;
    const margin = 20;
    const width = widths.reduce((sum, value) => sum + value, margin * 2);
    const titleFont = '600 26px "Microsoft YaHei", "PingFang SC", sans-serif';
    const titleLines = [];
    if (title) {
      ctx.font = titleFont;
      let line = "";
      for (const character of title) {
        if (line && ctx.measureText(line + character).width > width - margin * 2) {
          titleLines.push(line);
          line = "";
        }
        line += character;
      }
      if (line) titleLines.push(line);
    }
    const titleHeight = titleLines.length ? titleLines.length * 36 + 16 : 0;
    const height = rows.length * rowHeight + margin * 2 + titleHeight;
    const scale = 2;
    canvas.width = width * scale;
    canvas.height = height * scale;
    ctx.scale(scale, scale);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.textBaseline = "middle";
    ctx.font = titleFont;
    ctx.textAlign = "center";
    ctx.fillStyle = "#284553";
    titleLines.forEach((line, index) => ctx.fillText(line, width / 2, margin + index * 36 + 18));
    rows.forEach((row, index) => {
      const y = margin + titleHeight + index * rowHeight;
      ctx.fillStyle = index === 0 ? "#009688" : index % 2 ? "#f2f7f7" : "#fff";
      ctx.fillRect(margin, y, width - margin * 2, rowHeight);
      ctx.font = (index === 0 ? "600 " : "") + font;
      ctx.fillStyle = index === 0 ? "#fff" : "#284553";
      let x = margin;
      row.forEach((value, column) => {
        ctx.textAlign = column === 0 ? "left" : "right";
        ctx.fillText(value, column === 0 ? x + 20 : x + widths[column] - 20, y + rowHeight / 2);
        x += widths[column];
      });
    });
    return canvas;
  }

  function showPicker({ people, attributes }) {
    const dialog = el("dialog");
    dialog.className = "battle-record-export";
    dialog.setAttribute("aria-label", "导出人物信息");
    const heading = el("div");
    heading.className = "dialog-head";
    const close = button("×", () => dialog.close());
    close.setAttribute("aria-label", "关闭导出人物信息");
    heading.append(el("h2", "导出人物信息"), close);

    const imageTitle = el("input");
    imageTitle.type = "text";
    imageTitle.value = "";
    imageTitle.placeholder = "选填，显示在导出图片顶部";
    imageTitle.setAttribute("aria-label", "人物信息图片标题");
    const titleField = el("label");
    titleField.className = "field";
    titleField.append(el("span", "图片标题"), imageTitle);

    const priority = new Map(defaults.map((key, index) => [key, index]));
    const ordered = [...attributes].sort(([a], [b]) =>
      (priority.get(a) ?? defaults.length) - (priority.get(b) ?? defaults.length),
    );
    const fields = el("fieldset");
    fields.className = "people-export-fields";
    fields.append(el("legend", "导出属性"));
    const equipmentFields = el("fieldset");
    equipmentFields.className = "people-export-fields";
    equipmentFields.append(el("legend", "人物装备"));
    const options = ordered.map(([key, label]) => {
      const percent = label.endsWith(" %");
      const title = percent ? label.slice(0, -2) : label;
      const row = el("label");
      const input = el("input");
      input.type = "checkbox";
      input.checked = priority.has(key);
      row.append(input, el("span", title));
      (key.startsWith("equipment_") ? equipmentFields : fields).append(row);
      return { key, title, percent, input };
    });
    const download = button("导出 XLSX", () => {
      const selected = options.filter(({ input }) => input.checked);
      if (!selected.length) return;
      try {
        window.BatchResultXlsx.downloadPeople(people, selected);
      } catch (error) {
        window.showToast("导出失败：" + error.message);
      }
    });
    download.className = "primary";
    const imageDownload = button("导出 PNG", async () => {
      const selected = options.filter(({ input }) => input.checked);
      if (!selected.length) return;
      imageDownload.disabled = true;
      try {
        if (document.fonts?.ready) await document.fonts.ready;
        await window.BatchResultExport.downloadCanvas(
          drawPeople(people, selected, imageTitle.value.trim()), "人物信息.png",
        );
      } catch (error) {
        window.showToast("导出图片失败：" + error.message);
      } finally {
        imageDownload.disabled = !options.some((option) => option.input.checked);
      }
    });
    for (const { input } of options) input.onchange = () => {
      const empty = !options.some((option) => option.input.checked);
      download.disabled = empty;
      imageDownload.disabled = empty;
    };
    const actions = el("div");
    actions.className = "battle-record-actions";
    actions.append(download, imageDownload);
    dialog.append(heading, el("p", "导出当前 " + people.length + " 名参战角色的开战前面板。"), titleField, fields, equipmentFields, actions);
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();
  }
})();
