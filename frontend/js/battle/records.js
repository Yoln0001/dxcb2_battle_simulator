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

  async function rankFetch(path, options) {
    const response = await (window.AppRequests?.fetch || fetch)("/api/battle" + path, options);
    const data = await response.json();
    if (!response.ok) throw Error(data.error || "战斗记录请求失败");
    return data;
  }

  async function save(result, config, configName, jobId) {
    const distribution = result.kill_time_distribution;
    const ranked = result.rank_equivalence_available;
    if (!distribution && !ranked) {
      window.showToast("请开启「击杀时间分布」或「分位等价属性」，重新模拟后再保存战斗记录。");
      return;
    }
    const boss = config.target?.selectedBoss?.name || config.target?.name || "手动目标";
    const name = prompt("战斗记录名称", configName || boss + " · " + new Date().toLocaleString("zh-CN"));
    if (!name?.trim()) return;
    const id = crypto.randomUUID();
    let savedRank = false;
    try {
      if (ranked) {
        await rankFetch("/batch/" + encodeURIComponent(jobId) + "/rank-profile/" + id, {
          method: "POST",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify({}),
        });
        savedRank = true;
      }
      const records = read();
      records.unshift({
        id,
        name: name.trim(),
        createdAt: new Date().toISOString(),
        boss,
        bossId: config.target?.selectedBoss?.id || "",
        bossAttacks: !!result.boss_attacks,
        targetHp: config.target?.hitPoint,
        total: result.total_battles,
        passed: result.passed_battles,
        groupSize: result.group_pass?.size || 1,
        duration: distribution?.deadline ?? config.battle.duration,
        ...(distribution ? {kills: distribution.kills} : {}),
        ...(ranked ? {
          ranked: true,
          configurationType: config.configurationType,
          characters: config.characters.map(({job, enabled, skillGroup}) => ({job, enabled, skillGroup})),
        } : {}),
      });
      localStorage.setItem(storageKey, JSON.stringify(records));
      window.showToast("已保存到「其他功能 → 战斗记录」");
    } catch (error) {
      if (savedRank) {
        try { await rankFetch("/rank-profile/" + id, {method: "DELETE"}); } catch {}
      }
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
  const rankImageButton = button(undefined, exportRankImage);
  rankImageButton.className = "batch-export-button";
  rankImageButton.title = "导出分位等价属性 PNG";
  rankImageButton.setAttribute("aria-label", rankImageButton.title);
  rankImageButton.append(imageIcon.cloneNode(true));
  rankImageButton.hidden = true;
  rankImageButton.disabled = true;
  actions.append(imageButton, exportButton, rankImageButton, close);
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
  const zoomLabel = el("label", "放大变化区间");
  zoomLabel.prepend(zoom);
  const displayMode = el("select");
  const displayLabel = el("label", "曲线显示");
  for (const [value, title] of [
    ["relative", "相对变化（%）"],
    ["difference", "通过率差（百分点）"],
    ["baseline", "基准通过率（%）"],
  ]) {
    const option = el("option", title);
    option.value = value;
    displayMode.append(option);
  }
  displayMode.value = "relative";
  displayLabel.append(displayMode);
  const baselineOnly = () => displayMode.value === "baseline";
  displayMode.onchange = () => {
    drawList();
    redrawAtCursor();
  };
  options.append(modeLabel, groupLabel, displayLabel, zoomLabel);
  const rangeOptions = el("div", undefined, "battle-records-options battle-records-time-range");
  const timeField = (caption) => {
    const label = el("label", caption);
    const input = el("input");
    input.type = "number";
    input.min = "0";
    input.step = "0.1";
    label.append(input);
    rangeOptions.append(label);
    return input;
  };
  const startTime = timeField("横轴起点（秒）");
  const endTime = timeField("横轴终点（秒）");
  const resetTimeRange = button("恢复自动范围", () => {
    startTime.value = endTime.value = "";
    redrawAtCursor();
  });
  rangeOptions.append(resetTimeRange);
  const plot = el("div", undefined, "battle-records-plot");
  const groupPanels = [];
  const pinnedTicks = new Set();
  let groupExporting = false, imageExporting = false;
  const addToGroup = button("加入图组", () => {
    try {
      const panel = captureChart();
      if (!panel) return;
      groupPanels.push(panel);
      groupDetails.open = true;
      renderChartGroup();
    } catch (error) {
      window.showToast("加入图组失败：" + error.message);
    }
  });
  addToGroup.disabled = true;
  const exportGroup = button("导出图组 PNG", exportChartGroup);
  const groupSummary = el("summary", "图组（0 张）");
  const groupList = el("ol");
  const groupDetails = el("details", undefined, "battle-records-chart-group");
  groupDetails.append(groupSummary, groupList);
  const groupActions = el("div", undefined, "battle-records-options battle-records-time-range");
  groupActions.append(addToGroup, exportGroup);
  comparison.append(options, rangeOptions, plot, groupActions, groupDetails);
  renderChartGroup();

  function renderChartGroup() {
    groupSummary.textContent = "图组（" + groupPanels.length + " 张）";
    exportGroup.disabled = !groupPanels.length || groupExporting;
    groupDetails.hidden = !groupPanels.length;
    groupList.replaceChildren(...groupPanels.map((panel, index) => {
      const item = el("li");
      const label = el("span", panel.title + " · " + panel.type + " · " + panel.range);
      label.title = panel.points.map(({ time }) => time).join(" / ");
      const remove = button("移除", () => {
        groupPanels.splice(index, 1);
        renderChartGroup();
      });
      remove.setAttribute("aria-label", "移除第 " + (index + 1) + " 张图");
      item.append(label, remove);
      return item;
    }));
  }

  function redrawAtCursor() {
    const time = plot.querySelector('input[type="range"]')?.value;
    drawPlot(time === undefined ? undefined : Number(time));
  }
  startTime.onchange = endTime.onchange = redrawAtCursor;
  const rankPanel = el("section");
  const rankOptions = el("form", undefined, "battle-records-options");
  const rankPercent = el("input");
  rankPercent.type = "number";
  rankPercent.min = "0";
  rankPercent.max = "100";
  rankPercent.step = "any";
  rankPercent.required = true;
  rankPercent.value = "5";
  const rankLabel = el("label", "前（%）");
  rankLabel.append(rankPercent);
  const calculateRank = el("button", "计算");
  calculateRank.type = "submit";
  calculateRank.className = "primary";
  rankOptions.append(rankLabel, calculateRank);
  const rankTrophies = el("details");
  rankTrophies.append(el("summary", "填写当前战利品主属性加成"));
  const rankFields = el("div", undefined, "battle-records-options");
  rankTrophies.append(rankFields);
  const rankSummary = el("p");
  rankSummary.setAttribute("role", "status");
  const rankResult = el("div");
  rankOptions.append(rankTrophies);
  rankPanel.append(rankOptions, rankSummary, rankResult);
  const tabs = el("div", undefined, "configuration-mode-tabs battle-records-tabs");
  const curveTab = button("查看曲线", () => showView("curve"));
  const rankTab = button("分位等价属性", () => showView("rank"));
  tabs.append(curveTab, rankTab);
  body.append(list, comparison, rankPanel);
  dialog.append(header, tabs, body);
  document.body.append(dialog);
  let records = [];
  let baselineId = null;
  const comparisonIds = new Set();
  const curveColors = ["#007c70", "#2b60ad", "#ac4e19", "#843b91", "#a53356", "#426517", "#135b76", "#715026"];

  let view = "curve", rankSelected = null, rankRequest = null;
  let rankImage = null, rankExporting = false;
  const curveRecords = () => records.filter((record) => Array.isArray(record.kills));

  function showView(next) {
    view = next;
    const rank = view === "rank";
    curveTab.setAttribute("aria-pressed", String(!rank));
    rankTab.setAttribute("aria-pressed", String(rank));
    comparison.hidden = rank;
    rankPanel.hidden = !rank;
    exportButton.hidden = imageButton.hidden = rank;
    rankImageButton.hidden = !rank;
    if (rank && !records.some((record) => record.id === rankSelected && record.ranked))
      rankSelected = records.find((record) => record.ranked)?.id;
    drawList();
    if (rank) {
      selectRank();
    } else {
      rankRequest?.abort();
      drawPlot();
    }
  }

  function selectRank() {
    rankRequest?.abort();
    const record = records.find((entry) => entry.id === rankSelected && entry.ranked);
    rankTrophies.hidden = !record || record.configurationType === "special";
    rankFields.replaceChildren();
    if (record && !rankTrophies.hidden) {
      for (const [index, character] of record.characters.entries()) {
        if (!character.enabled) continue;
        const label = el("label", character.job + "（%）");
        const input = el("input");
        input.type = "number";
        input.min = "0";
        input.step = "any";
        input.dataset.characterIndex = index;
        input.placeholder = "沿用已记录加成";
        label.append(input);
        rankFields.append(label);
      }
    }
    rankOptions.hidden = !record;
    rankImage = null;
    rankImageButton.disabled = true;
    rankResult.replaceChildren();
    if (record && rankOptions.reportValidity()) {
      queryRank();
    } else {
      rankSummary.textContent = record
        ? "请输入 0 到 100 之间的分位数。"
        : "暂无分位数据。批量模拟前勾选「分位等价属性」，完成后保存到战斗记录。";
    }
  }

  async function queryRank() {
    const record = records.find((entry) => entry.id === rankSelected && entry.ranked);
    if (!record) return;
    rankRequest?.abort();
    const request = rankRequest = new AbortController();
    const overrides = Object.fromEntries(
      Array.from(rankFields.querySelectorAll("input"))
        .filter((input) => input.value !== "")
        .map((input) => [input.dataset.characterIndex, input.valueAsNumber]),
    );
    const value = rankPercent.valueAsNumber;
    calculateRank.disabled = rankImageButton.disabled = true;
    rankImage = null;
    rankResult.replaceChildren();
    rankSummary.textContent = "正在计算「" + record.name + "」的前 " + value + "%…";
    try {
      const result = await rankFetch("/rank-profile/" + record.id + "/equivalence", {
        method: "POST", signal: request.signal,
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({percent: value, trophyPrimaryBonuses: overrides}),
      });
      if (request.signal.aborted) return;
      const {count, total, minimumDamage} = result.summary;
      rankSummary.textContent = "前 " + value + "% · " + number(count) + " / " + number(total) +
        " 场 · 本组最低伤害 " + number(minimumDamage);
      window.AttributeEquivalence.showResults(result.characters, record, rankResult);
      rankImage = {
        title: "分位等价属性",
        subtitle: record.name + " · " + rankSummary.textContent,
        filename: "分位等价属性-前" + value + "%.png",
      };
      rankImageButton.disabled = rankExporting;
      rankResult.append(el("p", "按队伍伤害从高到低取样，使用这些场次的实际命中率和装备触发频率估算。持续 Buff 依据该频率推算。"));
      if (result.characters.some((character) => character.measuredProcs === false))
        rankResult.append(el("p", "同时使用物理和魔法攻击的职业，装备触发频率沿用技能配置。"));
    } catch (error) {
      if (!request.signal.aborted) rankSummary.textContent = error.message;
    } finally {
      if (rankRequest === request) calculateRank.disabled = false;
    }
  }
  async function exportRankImage() {
    const table = rankResult.querySelector("table");
    if (!table || !rankImage || rankImageButton.disabled) return;
    rankExporting = rankImageButton.disabled = true;
    try {
      await window.AttributeEquivalence.exportTable(table, rankImage);
    } catch (error) {
      window.showToast("导出图片失败：" + error.message);
    } finally {
      rankExporting = false;
      rankImageButton.disabled = !rankImage;
    }
  }

  rankOptions.onsubmit = (event) => {
    event.preventDefault();
    if (!calculateRank.disabled) queryRank();
  };
  dialog.addEventListener("close", () => rankRequest?.abort());

  function syncChoice(control) {
    const id = control.value;
    const isBaseline = control.dataset.role === "baseline";
    control.checked = isBaseline ? baselineId === id : comparisonIds.has(id);
    control.disabled = !isBaseline && baselineId === id;
  }

  function drawList() {
    exportButton.disabled = !curveRecords().length;
    list.replaceChildren(el("h3", view === "rank" ? "选择战斗记录" : baselineOnly() ? "选择基准记录" : "选择一个基准，勾选比较记录"));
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
      if (view === "rank") {
        if (record.ranked) {
          const choose = button("查看等价属性", () => {
            rankSelected = record.id;
            drawList();
            selectRank();
          });
          choose.setAttribute("aria-pressed", String(rankSelected === record.id));
          choices.append(choose);
        } else {
          choices.append(el("small", "无分位统计"));
        }
      }
      for (const [role, title] of (view === "curve" && Array.isArray(record.kills) ? roles : [])) {
        if (baselineOnly() && role === "comparison") continue;
        const label = el("label");
        const control = el("input");
        const isBaseline = role === "baseline";
        control.type = isBaseline ? "radio" : "checkbox";
        control.name = "battle-record-" + role;
        control.dataset.role = role;
        control.value = record.id;
        syncChoice(control);
        control.setAttribute("aria-label", "将" + record.name + "设为" + title);
        control.onchange = () => {
          if (isBaseline) {
            if (!control.checked) return;
            baselineId = record.id;
            comparisonIds.delete(record.id);
            for (const choice of list.querySelectorAll("input")) syncChoice(choice);
          } else if (control.checked) {
            comparisonIds.add(record.id);
          } else {
            comparisonIds.delete(record.id);
          }
          drawPlot();
        };
        label.append(control, el("span", title));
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
      const remove = button("×", async () => {
        if (!confirm("删除战斗记录「" + record.name + "」？")) return;
        try {
          if (record.ranked) await rankFetch("/rank-profile/" + record.id, {method: "DELETE"});
          const remaining = read().filter((entry) => entry.id !== record.id);
          localStorage.setItem(storageKey, JSON.stringify(remaining));
          records = remaining;
          if (baselineId === record.id) baselineId = null;
          comparisonIds.delete(record.id);
          showView(view);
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

  function captureChart() {
    const chart = plot.querySelector("svg");
    if (!chart) return null;
    const title = plot.querySelector(".battle-records-difference-label").textContent;
    const conditions = plot.querySelector(".battle-records-note")?.textContent;
    const readout = plot.querySelector(".battle-records-values");
    const pinned = [...readout.querySelectorAll(".battle-record-pinned-point")];
    const points = (pinned.length ? pinned : [readout.querySelector(".battle-record-preview-point")])
      .map((point) => ({
        time: point.querySelector("strong").textContent,
        names: [...point.querySelectorAll("p")].map((row) => ({
          text: row.textContent, color: row.dataset.color,
        })),
      }));
    const type = mode.value === "group"
      ? "理论组通过率 · 每组 " + number(Number(groupSize.value)) + " 场"
      : "累计单场通过率";
    const filename = {
      baseline: "战斗记录-基准通过率.png",
      relative: "战斗记录-通过率相对变化.png",
      difference: "战斗记录-通过率差值.png",
    }[displayMode.value];
    const slider = plot.querySelector('input[type="range"]');
    const range = slider.min + "–" + slider.max + " 秒";
    const copy = chart.cloneNode(true);
    if (pinned.length)
      copy.querySelector(".battle-record-preview-line").setAttribute("visibility", "hidden");
    copy.setAttribute("width", "720");
    copy.setAttribute("height", "298");
    copy.prepend(svgElement("style", {}, `
      text { fill: #526d7b; font: 12px "Microsoft YaHei", sans-serif; }
      .battle-record-grid { stroke: #dbe5e8; }
      .battle-record-zero { stroke: #81949d; stroke-dasharray: 5 3; }
      .battle-record-cursor { stroke: #617785; stroke-dasharray: 3 3; }
    `));
    const svg = new XMLSerializer().serializeToString(copy);
    return { svg, title, conditions, points, type, filename, range };
  }

  async function renderChartImage({ svg, title, conditions, points }) {
    const sourceUrl = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    try {
      const image = new Image();
      image.src = sourceUrl;
      await image.decode();

      const canvas = el("canvas");
      const context = canvas.getContext("2d");
      const font = '"Microsoft YaHei", sans-serif';
      const wrap = (text, size, bold = false, maxWidth = 720) => {
        context.font = (bold ? "bold " : "") + size + "px " + font;
        const lines = [];
        let line = "";
        for (const character of text) {
          if (line && context.measureText(line + character).width > maxWidth) {
            lines.push(line);
            line = "";
          }
          line += character;
        }
        if (line) lines.push(line);
        return { lines, size, bold };
      };
      const above = [wrap(title, 18, true)];
      if (conditions) above.push(wrap(conditions, 13));
      const below = points.flatMap(({ time, names }, index) => [
        ...(index ? [{ lines: [""], size: 2 }] : []),
        wrap(time, 15, true),
        ...names.map(({ text, color }) =>
          ({ ...wrap(text, 13, false, color ? 686 : 720), color })),
      ]);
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
      const draw = ({ lines, size, bold, color }) => {
        context.font = (bold ? "bold " : "") + size + "px " + font;
        if (color && lines.length) {
          context.save();
          context.strokeStyle = color;
          context.lineWidth = 2.5;
          context.beginPath();
          context.moveTo(24, y + size / 2);
          context.lineTo(50, y + size / 2);
          context.stroke();
          context.restore();
        }
        for (const line of lines) {
          context.fillText(line, color ? 58 : 24, y);
          y += size + 6;
        }
      };
      above.forEach(draw);
      context.drawImage(image, 24, y + 8);
      y += 314;
      below.forEach(draw);
      return canvas;
    } finally {
      URL.revokeObjectURL(sourceUrl);
    }
  }

  async function downloadPng(canvas, filename) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw Error("无法生成 PNG。");
    const url = URL.createObjectURL(blob);
    const link = el("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    try {
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  async function exportImage() {
    if (imageButton.disabled || imageExporting) return;
    imageExporting = imageButton.disabled = true;
    try {
      const panel = captureChart();
      if (panel) await downloadPng(await renderChartImage(panel), panel.filename);
    } catch (error) {
      window.showToast("导出图片失败：" + error.message);
    } finally {
      imageExporting = false;
      imageButton.disabled = !plot.querySelector("svg");
    }
  }

  async function exportChartGroup() {
    if (exportGroup.disabled) return;
    const panels = [...groupPanels];
    groupExporting = exportGroup.disabled = true;
    try {
      const images = [];
      for (const panel of panels) images.push(await renderChartImage(panel));
      const gap = 24;
      const width = images[0].width;
      const height = images.reduce((sum, image) => sum + image.height, 0) + gap * (images.length - 1);
      // Keep long exports within common canvas limits while retaining full resolution for small groups.
      const scale = Math.min(1, 16384 / height);
      const combined = el("canvas");
      combined.width = Math.max(1, Math.floor(width * scale));
      combined.height = Math.floor(height * scale);
      const context = combined.getContext("2d");
      context.scale(scale, scale);
      context.fillStyle = "#eef2f4";
      context.fillRect(0, 0, width, height);
      let y = 0;
      for (const image of images) {
        context.drawImage(image, 0, y);
        y += image.height + gap;
      }
      await downloadPng(combined, "战斗记录-图组.png");
    } catch (error) {
      window.showToast("导出图组失败：" + error.message);
    } finally {
      groupExporting = false;
      renderChartGroup();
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
    const choicesByRecord = curveRecords().map((record) => {
      const label = el("label");
      const checkbox = el("input");
      checkbox.type = "checkbox";
      checkbox.checked = record.id === baselineId ||
        (!baselineOnly() && comparisonIds.has(record.id));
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
    imageButton.disabled = addToGroup.disabled = true;
    const grouped = mode.value === "group";
    groupLabel.hidden = !grouped;
    plot.replaceChildren();
    const curves = curveRecords();
    const baseline = curves.find((record) => record.id === baselineId);
    const onlyBaseline = baselineOnly();
    const relative = displayMode.value === "relative";
    const byId = new Map(curves.map((record) => [record.id, record]));
    const comparisons = onlyBaseline ? [] : [...comparisonIds].map((id) => byId.get(id)).filter(Boolean);
    const ready = baseline && (onlyBaseline || comparisons.length);
    rangeOptions.hidden = !ready;
    zoomLabel.hidden = onlyBaseline;
    const customRange = [startTime, endTime].some((input) => input.value !== "" || input.validity.badInput);
    zoom.disabled = customRange;
    resetTimeRange.disabled = !customRange;
    if (!ready) {
      plot.append(el("p", curves.length
        ? (onlyBaseline ? "请选择一条基准记录。" : "请选择一条基准记录，再勾选至少一条比较记录。")
        : "暂无曲线数据。批量模拟前勾选「击杀时间分布」，完成后保存到战斗记录。"));
      return;
    }
    const size = Number(groupSize.value);
    if (grouped && (!Number.isSafeInteger(size) || size < 1)) {
      plot.append(el("p", "每组场次须为正整数。"));
      return;
    }
    const rate = passRate(size, grouped);
    const unit = relative ? "%" : " 个百分点";
    const maximumTick = comparisons.reduce(
      (end, record) => Math.min(end, lastBattleTick(record)), lastBattleTick(baseline));
    const end = maximumTick / 10;
    const timeLabel = (tick) => (tick / 10).toFixed(1);
    startTime.max = endTime.max = timeLabel(maximumTick);
    startTime.placeholder = "0.0";
    endTime.placeholder = timeLabel(maximumTick);
    const toTick = (input, fallback) => {
      if (input.validity.badInput || input.validity.stepMismatch) return NaN;
      return input.value === "" ? fallback : Math.round(Number(input.value) * 10);
    };
    let firstTick = toTick(startTime, 0), lastTick = toTick(endTime, maximumTick);
    if (customRange && (!Number.isFinite(firstTick) || !Number.isFinite(lastTick) ||
      firstTick < 0 || lastTick > maximumTick || firstTick >= lastTick)) {
      const note = el("p", "请输入 0.0～" + timeLabel(maximumTick) +
        " 秒内的起止时间，精确到 0.1 秒，且终点须晚于起点。", "battle-records-note");
      note.setAttribute("role", "status");
      plot.append(note);
      return;
    }

    function buildSeries(record, index) {
      const events = new Map();
      for (const [side, entry] of (record ? [baseline, record] : [baseline]).entries()) {
        for (const [time, wins] of entry.kills) {
          const tick = killTick(time);
          if (tick > maximumTick) break;
          const counts = events.get(tick) || [0, 0];
          counts[side] += wins;
          events.set(tick, counts);
        }
      }
      let baselineWins = 0, comparedWins = 0;
      const points = [...events].sort(([a], [b]) => a - b).map(([tick, [baseWins, newWins]]) => {
        baselineWins += baseWins;
        comparedWins += newWins;
        const baseRate = rate(baselineWins, baseline.total);
        const newRate = record ? rate(comparedWins, record.total) : baseRate;
        const difference = (newRate - baseRate) * 100;
        const change = !record ? baseRate * 100
          : relative ? (baseRate > 0 ? difference / baseRate : null) : difference;
        return { tick, baseRate, newRate, change };
      });
      const color = curveColors[index] ?? `hsl(${(index * 137.507764) % 360} 65% 34%)`;
      return { record, points, color };
    }

    const series = onlyBaseline ? [buildSeries(null, 0)] : comparisons.map(buildSeries);
    const at = (curve, tick) => curve.points.findLast((point) => point.tick <= tick) ??
      { baseRate: 0, newRate: 0, change: relative ? null : 0 };
    let start = Infinity, finish = -Infinity;
    for (const { points } of series) {
      for (const { tick, change } of points) {
        if (change === null || change === 0) continue;
        start = Math.min(start, tick);
        finish = Math.max(finish, tick);
      }
    }
    const autoZoom = !onlyBaseline && !customRange && zoom.checked && Number.isFinite(start);
    if (autoZoom) {
      const padding = Math.max(5, Math.ceil((finish - start) * 0.15));
      firstTick = Math.max(0, start - padding);
      lastTick = Math.min(maximumTick, finish + padding);
      if (Number.isFinite(initialTime)) {
        const tick = Math.min(maximumTick, Math.max(0, Math.round(initialTime * 10)));
        firstTick = Math.min(firstTick, tick);
        lastTick = Math.max(lastTick, tick);
      }
    }
    const different = comparisons.some((record) => ["boss", "bossId", "bossAttacks", "duration", "targetHp"]
      .some((key) => baseline[key] !== record[key]));
    if (different)
      plot.append(el("p", "所选记录的战斗条件有差异，使用共同的时间范围（0～" +
        end.toFixed(1) + " 秒）。", "battle-records-note"));
    const rateLabel = grouped ? "理论组通过率" : "累计单场通过率";
    const comparisonLabel = relative ? "通过率相对变化（%）" : "通过率差（百分点）";
    const title = onlyBaseline ? baseline.name + " · 通过率"
      : comparisonLabel + " · 基准：" + baseline.name;
    plot.append(el("p", title, "battle-records-difference-label"));
    const right = 690, top = 16, bottom = 258;
    function visiblePoints(curve) {
      const visible = [{ tick: firstTick, change: at(curve, firstTick).change }];
      for (const point of curve.points) {
        if (point.tick <= firstTick) continue;
        if (point.tick > lastTick) break;
        const previous = visible.at(-1);
        if (point.change === previous.change) continue;
        // This is the 0.1 s sample grid with redundant points on horizontal segments omitted.
        if (point.tick - previous.tick > 1)
          visible.push({ tick: point.tick - 1, change: previous.change });
        visible.push(point);
      }
      const previous = visible.at(-1);
      if (lastTick > previous.tick) visible.push({ tick: lastTick, change: previous.change });
      return visible;
    }
    const traces = series.map((curve) => ({ curve, points: visiblePoints(curve) }));
    let peak = 0;
    if (!onlyBaseline) {
      for (const { points } of traces)
        for (const { change } of points) peak = Math.max(peak, Math.abs(change ?? 0));
    }
    const units = peak ? 10 ** Math.floor(Math.log10(peak)) : 1;
    const extent = onlyBaseline ? 100 : Math.max(0.02, Math.ceil(peak / units || 1) * units);
    const minimum = onlyBaseline ? 0 : -extent;
    const left = Math.max(72, (signed(extent).length + Number(relative)) * 8 + 12);
    const x = (tick) => left + (tick - firstTick) / Math.max(lastTick - firstTick, 1) * (right - left);
    const y = (value) => bottom - (value - minimum) / (extent - minimum) * (bottom - top);
    const svg = svgElement("svg", {
      viewBox: "0 0 720 298", role: "img",
      "aria-label": onlyBaseline ? rateLabel : relative ? "通过率相对变化百分比" : "通过率差（百分点）",
    });
    for (let i = 0; i <= 4; i++) {
      const value = minimum + (extent - minimum) * i / 4;
      const lineY = y(value);
      svg.append(
        svgElement("line", { x1: left, x2: right, y1: lineY, y2: lineY,
          class: value === 0 ? "battle-record-zero" : "battle-record-grid" }),
        svgElement("text", { x: left - 8, y: lineY + 4, "text-anchor": "end" }, onlyBaseline ? value + "%" : signed(value) + (relative ? "%" : "")),
      );
    }
    const ticks = new Set(Array.from({ length: 6 }, (_, i) =>
      firstTick + Math.round(i / 5 * (lastTick - firstTick))));
    for (const tick of ticks)
      svg.append(svgElement("text", { x: x(tick), y: bottom + 20, "text-anchor": "middle" }, timeLabel(tick)));
    svg.append(svgElement("text", { x: right, y: bottom + 37, "text-anchor": "end" }, "战斗时间（秒）"));
    for (const { curve, points } of traces) {
      const commands = [];
      let connected = false;
      for (const { tick, change } of points) {
        if (change === null) {
          connected = false;
          continue;
        }
        commands.push((connected ? "L" : "M") + x(tick) + " " + y(change));
        connected = true;
      }
      const path = commands.join(" ");
      const trace = svgElement("path", {
        d: path, fill: "none", stroke: curve.color, "stroke-width": 2.5,
      });
      trace.append(svgElement("title", {}, (curve.record || baseline).name));
      svg.append(trace);
    }
    const markers = svgElement("g", { "aria-hidden": "true" });
    const line = svgElement("line", { y1: top, y2: bottom,
      class: "battle-record-cursor battle-record-preview-line" });
    svg.append(markers, line);
    const slider = el("input");
    slider.type = "range";
    slider.min = timeLabel(firstTick);
    slider.max = timeLabel(lastTick);
    slider.step = "0.1";
    slider.setAttribute("aria-label", "查看时间点（秒）");
    const details = el("div", undefined, "battle-records-values");
    const preview = el("div", undefined, "battle-record-preview-point");
    const pinnedList = el("div", undefined, "battle-record-pinned-points");
    const pin = button("固定当前时间点", () => {
      pinnedTicks.add(currentTick);
      renderPins();
      inspect(currentTick / 10);
      pinnedList.querySelector('button[data-tick="' + currentTick + '"]')?.focus();
    });
    const sliderControls = el("div", undefined, "battle-record-slider-actions");
    sliderControls.append(pin);
    details.append(preview, pinnedList);
    let currentTick;
    function describePoint(tick, host) {
      const values = series.map((curve) => at(curve, tick));
      const { baseRate, change } = values[0];
      const delta = (value) => value === null ? "无法计算" : signed(value) + unit;
      host.replaceChildren(
        el("strong", "截至 " + timeLabel(tick) + " 秒 · " + (change === null
          ? "基准通过率为 0，无法计算相对变化"
          : onlyBaseline ? percent(baseRate)
          : comparisons.length === 1 ? (relative ? "相对变化 " : "") + delta(change)
          : comparisonLabel)),
        el("p", baseline.name + " · " + percent(baseRate)),
        ...comparisons.map((record, i) => {
          const { newRate, change } = values[i];
          const item = el("p", record.name + " · " + percent(newRate) + " · " + delta(change));
          const { color } = series[i];
          item.dataset.color = color;
          const swatch = svgElement("svg", { viewBox: "0 0 26 8", class: "battle-record-series-swatch", "aria-hidden": "true" });
          swatch.append(svgElement("line", { x1: 0, x2: 26, y1: 4, y2: 4, stroke: color,
            "stroke-width": 2.5 }));
          item.prepend(swatch);
          return item;
        }),
      );
    }
    function renderPins() {
      markers.replaceChildren();
      pinnedList.replaceChildren();
      const visible = [...pinnedTicks].filter((tick) => tick >= firstTick && tick <= lastTick)
        .sort((a, b) => a - b);
      for (const tick of visible) {
        markers.append(svgElement("line", { x1: x(tick), x2: x(tick),
          y1: top, y2: bottom, class: "battle-record-cursor" }));
        const item = el("div", undefined, "battle-record-pinned-point");
        describePoint(tick, item);
        const remove = button("移除", () => {
          pinnedTicks.delete(tick);
          renderPins();
          inspect(currentTick / 10);
          (pinnedList.querySelector("button") || pin).focus();
        });
        remove.dataset.tick = tick;
        remove.setAttribute("aria-label", "移除 " + timeLabel(tick) + " 秒时间点");
        item.append(remove);
        pinnedList.append(item);
      }
    }
    function inspect(value) {
      currentTick = Math.min(lastTick, Math.max(firstTick, Math.round(value * 10)));
      const fixed = pinnedTicks.has(currentTick);
      slider.value = timeLabel(currentTick);
      line.setAttribute("x1", x(currentTick));
      line.setAttribute("x2", x(currentTick));
      line.setAttribute("visibility", fixed ? "hidden" : "visible");
      preview.hidden = fixed;
      pin.disabled = fixed;
      pin.textContent = fixed ? "当前时间点已固定" : "固定当前时间点";
      describePoint(currentTick, preview);
    }
    slider.oninput = () => inspect(Number(slider.value));
    plot.append(svg, slider, sliderControls, details);
    renderPins();
    inspect(Number.isFinite(initialTime) ? initialTime :
      autoZoom ? start / 10 : lastTick / 10);
    addToGroup.disabled = false;
    imageButton.disabled = imageExporting;
  }
  mode.onchange = groupSize.oninput = zoom.onchange = drawPlot;

  document.querySelector("#open-battle-records").onclick = () => {
    document.querySelector("#other-features").open = false;
    try {
      records = read();
      const curves = curveRecords();
      const validIds = new Set(curves.map((record) => record.id));
      if (!validIds.has(baselineId)) baselineId = null;
      for (const id of comparisonIds)
        if (!validIds.has(id)) comparisonIds.delete(id);
      if (curves.length === 1) {
        displayMode.value = "baseline";
        if (!baselineId)
          groupSize.value = String(curves[0].groupSize > 1 ? curves[0].groupSize : 100);
        baselineId = curves[0].id;
        comparisonIds.clear();
      } else if (!baselineId && !comparisonIds.size && curves.length) {
        baselineId = curves[1].id;
        comparisonIds.add(curves[0].id);
        groupSize.value = String(curves[0].groupSize > 1 ? curves[0].groupSize : 100);
      }
      showView(view);
      dialog.showModal();
    } catch (error) {
      window.showToast("读取战斗记录失败：" + error.message);
    }
  };
  window.BattleRecords = { save };
})();
