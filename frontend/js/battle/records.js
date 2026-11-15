"use strict";
(() => {
  const storageKey = "dungeon2-battle-records-v1";
  const roles = [["baseline", "基准"], ["comparison", "比较"]];
  const number = (value, digits = 2) => Number(value).toLocaleString("zh-CN", { maximumFractionDigits: digits });
  const percent = (rate) => (rate * 100).toFixed(2) + "%";
  const signed = (value) => {
    const magnitude = Math.abs(value).toFixed(2);
    return (magnitude === "0.00" ? "" : value > 0 ? "+" : "−") + magnitude;
  };
  const el = (tag, title, className) => {
    const node = document.createElement(tag);
    if (title !== undefined) node.textContent = title;
    if (className) node.className = className;
    return node;
  };
  const button = (text, action) => {
    const node = el("button", text);
    node.type = "button";
    node.onclick = action;
    return node;
  };
  const svgElement = (tag, attrs, title) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (title !== undefined) node.textContent = title;
    return node;
  };

  function read() {
    return JSON.parse(localStorage.getItem(storageKey) || "[]");
  }

  function save(result, config, configName) {
    const distribution = result.kill_time_distribution;
    if (!distribution) {
      window.showToast("请开启「击杀时间分布」，重新模拟后再保存战斗记录。");
      return;
    }
    const boss = config.target?.selectedBoss?.name || config.target?.name || "手动目标";
    const name = prompt("战斗记录名称", configName || boss + " · " + new Date().toLocaleString("zh-CN"));
    if (!name?.trim()) return;
    try {
      const records = read();
      records.unshift({
        id: crypto.randomUUID(),
        name: name.trim(),
        createdAt: new Date().toISOString(),
        boss,
        bossId: config.target?.selectedBoss?.id || "",
        bossAttacks: !!result.boss_attacks,
        targetHp: config.target?.hitPoint,
        total: result.total_battles,
        passed: result.passed_battles,
        groupSize: result.group_pass?.size || 1,
        duration: distribution.deadline,
        kills: distribution.kills,
      });
      localStorage.setItem(storageKey, JSON.stringify(records));
      window.showToast("已保存到「其他功能 → 战斗记录」");
    } catch (error) {
      window.showToast("保存战斗记录失败：" + error.message);
    }
  }

  const dialog = el("dialog", undefined, "battle-records-dialog");
  dialog.setAttribute("aria-label", "战斗记录");
  const header = el("div", undefined, "dialog-head");
  const close = button("×", () => dialog.close());
  close.setAttribute("aria-label", "关闭战斗记录");
  const exportButton = button(undefined, openExport);
  exportButton.className = "batch-export-button";
  exportButton.title = "导出战斗记录 XLSX";
  exportButton.setAttribute("aria-label", exportButton.title);
  const exportIcon = svgElement("svg", {
    viewBox: "0 0 24 24", width: 20, height: 20, "aria-hidden": "true",
  });
  exportIcon.append(svgElement("path", {
    d: "M4 3h16v18H4zM4 9h16M10 9v12M4 15h16",
    fill: "none", stroke: "currentColor", "stroke-width": 1.8,
    "stroke-linecap": "round", "stroke-linejoin": "round",
  }));
  exportButton.append(exportIcon);
  const actions = el("div", undefined, "batch-window-controls");
  const imageButton = button(undefined, exportImage);
  imageButton.className = "batch-export-button";
  imageButton.title = "导出战斗记录 PNG";
  imageButton.setAttribute("aria-label", imageButton.title);
  const imageIcon = exportIcon.cloneNode(true);
  imageIcon.querySelector("path").setAttribute("d", "M12 3v12m-5-5 5 5 5-5M5 16v5h14v-5");
  imageButton.append(imageIcon);
  actions.append(imageButton, exportButton, close);
  header.append(el("h2", "战斗记录"), actions);
  const body = el("div", undefined, "battle-records-body");
  const list = el("div", undefined, "battle-records-list");
  const comparison = el("section", undefined, "battle-records-comparison");
  const options = el("div", undefined, "battle-records-options");
  const mode = el("select");
  const modeLabel = el("label", "通过率类型");
  for (const [value, text] of [["single", "累计单场通过率"], ["group", "理论组通过率"]]) {
    const option = el("option", text);
    option.value = value;
    mode.append(option);
  }
  modeLabel.append(mode);
  const groupSize = el("input");
  groupSize.type = "number";
  groupSize.min = "1";
  groupSize.step = "1";
  groupSize.value = "100";
  const groupLabel = el("label", "统一每组场次");
  groupLabel.append(groupSize);
  const zoom = el("input");
  zoom.type = "checkbox";
  zoom.checked = true;
  const zoomLabel = el("label", "放大差值区间");
  zoomLabel.prepend(zoom);
  options.append(modeLabel, groupLabel, zoomLabel);
  const plot = el("div", undefined, "battle-records-plot");
  comparison.append(options, plot);
  body.append(list, comparison);
  dialog.append(header, body);
  document.body.append(dialog);
  let records = [];
  const selected = { baseline: null, comparison: null };

  function drawList() {
    exportButton.disabled = !records.length;
    list.replaceChildren(el("h3", "选择基准和比较记录"));
    if (!records.length) list.append(el("p", "还没有战斗记录。批量模拟完成后，可在结算页保存。"));
    for (const record of records) {
      const row = el("div", undefined, "battle-record-entry");
      const details = el("div", undefined, "battle-record-entry-details");
      details.append(
        el("strong", record.name),
        el("small", record.boss + " · " + number(record.duration) + " 秒 · " +
          (record.bossAttacks ? "有 Boss 攻击" : "无 Boss 攻击")),
        el("small", number(record.total) + " 场 · 通过 " + percent(record.passed / record.total) +
          " · " + new Date(record.createdAt).toLocaleString("zh-CN")),
      );
      const choices = el("div", undefined, "battle-record-roles");
      for (const [role, title] of roles) {
        const label = el("label");
        const radio = el("input");
        radio.type = "radio";
        radio.name = "battle-record-" + role;
        radio.checked = selected[role] === record.id;
        radio.setAttribute("aria-label", "将" + record.name + "设为" + title);
        radio.onchange = () => {
          if (!radio.checked) return;
          const other = role === "baseline" ? "comparison" : "baseline";
          if (selected[other] === record.id) selected[other] = selected[role];
          selected[role] = record.id;
          for (const control of list.querySelectorAll('input[type="radio"]'))
            control.checked = selected[control.dataset.role] === control.value;
          drawPlot();
        };
        radio.dataset.role = role;
        radio.value = record.id;
        label.append(radio, el("span", title));
        choices.append(label);
      }
      details.append(choices);
      const rename = button(undefined, () => renameRecord(record));
      rename.title = "重命名 " + record.name;
      rename.setAttribute("aria-label", rename.title);
      const pencil = svgElement("svg", { viewBox: "0 0 24 24", width: 14, height: 14, "aria-hidden": "true" });
      pencil.append(svgElement("path", {
        d: "M4 20l4.5-1 11-11-3.5-3.5-11 11zM14 6.5l3.5 3.5",
        fill: "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linejoin": "round",
      }));
      rename.append(pencil);
      const remove = button("×", () => {
        if (!confirm("删除战斗记录「" + record.name + "」？")) return;
        try {
          const remaining = read().filter((entry) => entry.id !== record.id);
          localStorage.setItem(storageKey, JSON.stringify(remaining));
          records = remaining;
          for (const [role] of roles)
            if (selected[role] === record.id) selected[role] = null;
          drawList();
          drawPlot();
        } catch (error) {
          window.showToast("删除失败：" + error.message);
        }
      });
      remove.setAttribute("aria-label", "删除 " + record.name);
      const recordActions = el("div", undefined, "battle-record-actions");
      recordActions.append(rename, remove);
      row.append(details, recordActions);
      list.append(row);
    }
  }

  function renameRecord(record) {
    const name = prompt("战斗记录名称", record.name)?.trim();
    if (!name || name === record.name) return;
    try {
      const latest = read();
      if (!latest.some((entry) => entry.id === record.id)) throw Error("此记录已删除。");
      const next = latest.map((entry) => entry.id === record.id ? { ...entry, name } : entry);
      localStorage.setItem(storageKey, JSON.stringify(next));
      records = next;
      const time = plot.querySelector('input[type="range"]')?.value;
      drawList();
      drawPlot(time === undefined ? undefined : Number(time));
    } catch (error) {
      window.showToast("重命名失败：" + error.message);
    }
  }

  async function exportImage() {
    const chart = plot.querySelector("svg");
    if (!chart || imageButton.disabled) return;
    const title = plot.querySelector(".battle-records-difference-label").textContent;
    const conditions = plot.querySelector(".battle-records-note")?.textContent;
    const time = plot.querySelector(".battle-records-values strong").textContent;
    const names = [...plot.querySelectorAll(".battle-records-values p")].map((row) => row.textContent);
    const type = mode.value === "group"
      ? "理论组通过率 · 每组 " + number(Number(groupSize.value)) + " 场"
      : "累计单场通过率";
    imageButton.disabled = true;
    let sourceUrl;
    try {
      const copy = chart.cloneNode(true);
      copy.setAttribute("width", "720");
      copy.setAttribute("height", "298");
      const style = svgElement("style", {}, `
        text { fill: #526d7b; font: 12px "Microsoft YaHei", sans-serif; }
        .battle-record-grid { stroke: #dbe5e8; }
        .battle-record-zero { stroke: #81949d; stroke-dasharray: 5 3; }
        .battle-record-cursor { stroke: #617785; stroke-dasharray: 3 3; }
      `);
      copy.prepend(style);
      sourceUrl = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: "image/svg+xml" }));
      const image = new Image();
      image.src = sourceUrl;
      await image.decode();

      const canvas = el("canvas");
      const context = canvas.getContext("2d");
      const font = '"Microsoft YaHei", sans-serif';
      const wrap = (text, size, bold = false) => {
        context.font = (bold ? "bold " : "") + size + "px " + font;
        const lines = [];
        let line = "";
        for (const character of text) {
          if (line && context.measureText(line + character).width > 720) {
            lines.push(line);
            line = "";
          }
          line += character;
        }
        if (line) lines.push(line);
        return { lines, size, bold };
      };
      const above = [wrap(title, 18, true), wrap(type, 13)];
      if (conditions) above.push(wrap(conditions, 13));
      const below = [wrap(time, 15, true), ...names.map((name) => wrap(name, 13))];
      const textHeight = [...above, ...below].reduce((sum, row) => sum + row.lines.length * (row.size + 6), 0);
      const height = 346 + textHeight;
      canvas.width = 768 * 2;
      canvas.height = height * 2;
      context.scale(2, 2);
      context.fillStyle = "#fff";
      context.fillRect(0, 0, 768, height);
      context.fillStyle = "#284553";
      context.textBaseline = "top";
      let y = 16;
      const draw = ({ lines, size, bold }) => {
        context.font = (bold ? "bold " : "") + size + "px " + font;
        for (const line of lines) {
          context.fillText(line, 24, y);
          y += size + 6;
        }
      };
      above.forEach(draw);
      context.drawImage(image, 24, y + 8);
      y += 314;
      below.forEach(draw);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw Error("无法生成 PNG。");
      const url = URL.createObjectURL(blob);
      const link = el("a");
      link.href = url;
      link.download = "战斗记录-通过率差值.png";
      document.body.append(link);
      try {
        link.click();
      } finally {
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (error) {
      window.showToast("导出图片失败：" + error.message);
    } finally {
      if (sourceUrl) URL.revokeObjectURL(sourceUrl);
      imageButton.disabled = !plot.querySelector("svg");
    }
  }

  const killTick = (time) => Math.ceil(time * 10 - 1e-8);
  const lastBattleTick = (record) => Math.floor(record.duration * 10 + 1e-8);
  const passRate = (size, grouped) => (wins, total) => {
    const rate = wins / total;
    return grouped ? -Math.expm1(size * Math.log1p(-rate)) : rate;
  };

  function *exportSamples(entries, rate) {
    const columns = entries.map((record) => ({
      record, end: lastBattleTick(record), next: 0, wins: 0,
    }));
    const end = columns.reduce((max, column) => Math.max(max, column.end), 0);
    for (let tick = 0; tick <= end; tick++) {
      yield [tick / 10, ...columns.map((column) => {
        const { record } = column;
        if (tick > column.end) return null;
        while (column.next < record.kills.length && killTick(record.kills[column.next][0]) <= tick) {
          column.wins += record.kills[column.next++][1];
        }
        return rate(column.wins, record.total);
      })];
    }
  }

  function openExport() {
    const grouped = mode.value === "group";
    const size = Number(groupSize.value);
    if (grouped && (!Number.isSafeInteger(size) || size < 1)) {
      window.showToast("每组场次须为正整数。");
      return;
    }
    const picker = el("dialog", undefined, "battle-record-export");
    picker.setAttribute("aria-label", "导出战斗记录表格");
    const heading = el("div", undefined, "dialog-head");
    const cancel = button("×", () => picker.close());
    cancel.setAttribute("aria-label", "关闭导出选项");
    heading.append(el("h2", "导出战斗记录表格"), cancel);
    const sheetName = grouped ? "理论组通过率" : "累计单场通过率";
    const description = grouped ? sheetName + " · 每组 " + number(size) + " 场" : sheetName;
    const choices = el("div", undefined, "battle-record-export-choices");
    const choicesByRecord = records.map((record) => {
      const label = el("label");
      const checkbox = el("input");
      checkbox.type = "checkbox";
      checkbox.checked = record.id === selected.baseline || record.id === selected.comparison;
      label.append(checkbox, el("span", record.name));
      choices.append(label);
      return { record, checkbox };
    });
    const download = button("导出 XLSX", () => {
      const entries = choicesByRecord.filter(({ checkbox }) => checkbox.checked).map(({ record }) => record);
      if (!entries.length) {
        window.showToast("请勾选要导出的战斗记录。");
        return;
      }
      try {
        window.BatchResultXlsx.downloadRecords(
          ["时间（秒）", ...entries.map((record) => record.name)],
          exportSamples(entries, passRate(size, grouped)),
          sheetName,
        );
        picker.close();
      } catch (error) {
        window.showToast("导出失败：" + error.message);
      }
    });
    download.className = "primary";
    picker.append(heading, el("p", description + " · 每 0.1 秒一行"), choices, download);
    picker.addEventListener("close", () => picker.remove(), { once: true });
    document.body.append(picker);
    picker.showModal();
  }

  function drawPlot(initialTime) {
    imageButton.disabled = true;
    const grouped = mode.value === "group";
    groupLabel.hidden = !grouped;
    plot.replaceChildren();
    const baseline = records.find((record) => record.id === selected.baseline);
    const compared = records.find((record) => record.id === selected.comparison);
    if (!baseline || !compared) {
      plot.append(el("p", "请选择一条基准记录和一条比较记录。"));
      return;
    }
    const size = Number(groupSize.value);
    if (grouped && (!Number.isSafeInteger(size) || size < 1)) {
      plot.append(el("p", "每组场次须为正整数。"));
      return;
    }
    const rate = passRate(size, grouped);
    const maximumTick = Math.min(lastBattleTick(baseline), lastBattleTick(compared));
    const end = maximumTick / 10;
    const events = new Map();
    for (const [index, record] of [baseline, compared].entries()) {
      for (const [time, wins] of record.kills) {
        const tick = killTick(time);
        if (tick > maximumTick) break;
        const counts = events.get(tick) || [0, 0];
        counts[index] += wins;
        events.set(tick, counts);
      }
    }

    let baselineWins = 0, comparedWins = 0;
    const points = [...events].sort(([a], [b]) => a - b).map(([tick, [baseWins, newWins]]) => {
      baselineWins += baseWins;
      comparedWins += newWins;
      const baseRate = rate(baselineWins, baseline.total);
      const newRate = rate(comparedWins, compared.total);
      return { tick, baseRate, newRate, difference: (newRate - baseRate) * 100 };
    });
    const differences = points.filter(({ difference }) => difference !== 0);
    let firstTick = 0, lastTick = maximumTick;
    if (zoom.checked && differences.length) {
      const start = differences[0].tick;
      const finish = differences.at(-1).tick;
      const padding = Math.max(5, Math.ceil((finish - start) * 0.15));
      firstTick = Math.max(0, start - padding);
      lastTick = Math.min(maximumTick, finish + padding);
    }
    const timeLabel = (tick) => (tick / 10).toFixed(1);
    const at = (tick) => points.findLast((point) => point.tick <= tick) ??
      { baseRate: 0, newRate: 0, difference: 0 };
    const different = ["boss", "bossId", "bossAttacks", "duration", "targetHp"]
      .some((key) => baseline[key] !== compared[key]);
    if (different)
      plot.append(el("p", "两条记录的战斗条件有差异，曲线展示双方共同的时间范围（0～" +
        end.toFixed(1) + " 秒）。", "battle-records-note"));
    plot.append(el("p", compared.name + " − " + baseline.name + "（百分点）", "battle-records-difference-label"));
    const left = 72, right = 690, top = 16, bottom = 258;
    const peak = differences.reduce((max, point) => Math.max(max, Math.abs(point.difference)), 0);
    const units = peak ? 10 ** Math.floor(Math.log10(peak)) : 1;
    const extent = Math.max(0.02, Math.ceil(peak / units || 1) * units);
    const x = (tick) => left + (tick - firstTick) / Math.max(lastTick - firstTick, 1) * (right - left);
    const y = (value) => bottom - (value + extent) / (extent * 2) * (bottom - top);
    const svg = svgElement("svg", { viewBox: "0 0 720 298", role: "img", "aria-label": "通过率差值：比较减基准" });
    for (let i = -2; i <= 2; i++) {
      const value = extent * i / 2;
      const lineY = y(value);
      svg.append(
        svgElement("line", { x1: left, x2: right, y1: lineY, y2: lineY,
          class: i === 0 ? "battle-record-zero" : "battle-record-grid" }),
        svgElement("text", { x: left - 8, y: lineY + 4, "text-anchor": "end" }, signed(value)),
      );
    }
    const ticks = new Set(Array.from({ length: 6 }, (_, i) =>
      firstTick + Math.round(i / 5 * (lastTick - firstTick))));
    for (const tick of ticks)
      svg.append(svgElement("text", { x: x(tick), y: bottom + 20, "text-anchor": "middle" }, timeLabel(tick)));
    svg.append(svgElement("text", { x: right, y: bottom + 37, "text-anchor": "end" }, "战斗时间（秒）"));
    let path = "M" + x(firstTick) + " " + y(at(firstTick).difference);
    for (const { tick, difference } of points) {
      if (tick <= firstTick) continue;
      if (tick > lastTick) break;
      path += " H" + x(tick) + " V" + y(difference);
    }
    path += " H" + x(lastTick);
    svg.append(svgElement("path", {
      d: path, fill: "none", stroke: "#007c70", "stroke-width": 2.5,
    }));
    const line = svgElement("line", { y1: top, y2: bottom, class: "battle-record-cursor" });
    svg.append(line);
    const slider = el("input");
    slider.type = "range";
    slider.min = timeLabel(firstTick);
    slider.max = timeLabel(lastTick);
    slider.step = "0.1";
    slider.setAttribute("aria-label", "查看时间点（秒）");
    const details = el("div", undefined, "battle-records-values");
    function inspect(value) {
      const tick = Math.min(lastTick, Math.max(firstTick, Math.round(value * 10)));
      const { baseRate, newRate, difference } = at(tick);
      slider.value = timeLabel(tick);
      line.setAttribute("x1", x(tick));
      line.setAttribute("x2", x(tick));
      details.replaceChildren(
        el("strong", "截至 " + timeLabel(tick) + " 秒 · " + signed(difference) + " 个百分点"),
        el("p", baseline.name + " · " + percent(baseRate)),
        el("p", compared.name + " · " + percent(newRate)),
      );
    }
    slider.oninput = () => inspect(Number(slider.value));
    plot.append(svg, slider, details);
    inspect(Number.isFinite(initialTime) ? initialTime :
      zoom.checked && differences.length ? differences[0].tick / 10 : end);
    imageButton.disabled = false;
  }
  mode.onchange = groupSize.oninput = zoom.onchange = drawPlot;

  document.querySelector("#open-battle-records").onclick = () => {
    document.querySelector("#other-features").open = false;
    try {
      records = read();
      for (const [role] of roles)
        if (!records.some((record) => record.id === selected[role])) selected[role] = null;
      if (!selected.baseline && !selected.comparison && records.length) {
        selected.baseline = (records[1] || records[0]).id;
        selected.comparison = records[1] ? records[0].id : null;
        groupSize.value = String(records[0].groupSize > 1 ? records[0].groupSize : 100);
      }
      drawList();
      drawPlot();
      dialog.showModal();
    } catch (error) {
      window.showToast("读取战斗记录失败：" + error.message);
    }
  };
  window.BattleRecords = { save };
})();
