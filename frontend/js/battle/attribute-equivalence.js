"use strict";
(() => {
  const labels = {
    strength: "力量", magic: "魔力", technique: "技巧", speed: "速度",
    constitution: "体质", weaponPower: "武威", hitRate: "命中率",
    physicalDamage: "物理伤害", magicDamage: "魔法伤害",
    criticalMultiplier: "暴伤系数增加",
  };
  const panelRows = ["strength", "magic", "technique", "speed", "constitution", "weaponPower"];
  const trophyRows = ["hitRate", "physicalDamage", "magicDamage", "criticalMultiplier"];
  const pointAttributes = new Set(panelRows);
  const unitFor = (key) => pointAttributes.has(key) ? "点" : "百分点";
  const el = (tag, content) => {
    const node = document.createElement(tag);
    if (content !== undefined) node.textContent = content;
    return node;
  };
  const format = (value) => value.toLocaleString("zh-CN", { maximumFractionDigits: 4, useGrouping: false });

  const characterJob = (character) => character.job || "未选职业";
  const selectedSkills = new Map();

  function showResults(results, config, output) {
    const controls = el("div");
    controls.className = "battle-records-options attribute-equivalence-skills";
    const scroll = el("div");
    scroll.className = "attribute-equivalence-scroll";
    const table = el("table");
    table.setAttribute("aria-label", "队伍等价属性对照");
    const header = el("tr");
    const head = el("thead");
    head.append(header);
    table.append(head);

    const body = el("tbody");
    const rows = [
      ["panel", "面板比较基准（点）"],
      ...panelRows.map((key) => [key, labels[key] + "（" + unitFor(key) + "）"]),
      ["trophy", "战利品比较基准（百分点）"],
      ...trophyRows.map((key) => [key, labels[key] + "（" + unitFor(key) + "）"]),
    ];
    const rowElements = new Map(rows.map(([key, title]) => {
      const row = el("tr");
      const label = el("th", title);
      label.scope = "row";
      if (key === "panel" || key === "trophy") row.className = "attribute-equivalence-reference";
      row.append(label);
      body.append(row);
      return [key, row];
    }));
    table.append(body);
    header.append(el("th", "属性"));

    for (const result of results) {
      const character = config.characters[result.characterIndex];
      const job = characterJob(character);
      const column = el("th", job);
      column.scope = "col";
      header.append(column);

      const cells = new Map();
      for (const [key, row] of rowElements) {
        const cell = el("td", "—");
        cells.set(key, cell);
        row.append(cell);
      }
      if (result.error) {
        cells.get("panel").textContent = result.error;
        continue;
      }

      const primary = labels[result.primary];
      cells.get("panel").textContent = primary + " +1";
      cells.get("trophy").textContent = result.trophyBonus == null
        ? "填写当前战利品加成"
        : "战利品" + primary + " +1";
      if (result.trophyBonus != null) {
        cells.get("trophy").title = "当前战利品加成 " + format(result.trophyBonus) + "%";
      }

      const applySkill = (skill) => {
        for (const { key, gain, equivalent } of skill.rows) {
          const cell = cells.get(key);
          if (!cell) continue;
          cell.textContent = equivalent === null ? (gain <= 0 ? "0" : "—") : format(equivalent);
        }
      };
      const [firstSkill] = result.skills;
      if (result.skills.length === 1) {
        applySkill(firstSkill);
        continue;
      }

      const selectionKey = JSON.stringify([result.characterIndex, character.skillGroup]);
      const byId = new Map(result.skills.map((skill) => [skill.id ?? skill.name, skill]));
      const picker = el("select");
      picker.setAttribute("aria-label", "第 " + (result.characterIndex + 1) + " 位" + job + "的攻击技能");
      for (const [id, skill] of byId) {
        const option = el("option", skill.name);
        option.value = id;
        picker.append(option);
      }
      const current = selectedSkills.get(selectionKey);
      picker.value = byId.has(current) ? current : (firstSkill.id ?? firstSkill.name);
      applySkill(byId.get(picker.value));
      picker.onchange = () => {
        selectedSkills.set(selectionKey, picker.value);
        applySkill(byId.get(picker.value));
      };
      const label = el("label", job + "攻击技能");
      label.append(picker);
      controls.append(label);
    }

    scroll.append(table);
    output.replaceChildren(...(controls.childElementCount ? [controls, scroll] : [scroll]));
  }

  async function exportTable(table, {
    title = "均值等价属性",
    subtitle = "",
    filename = "等价属性对照.png",
  } = {}) {
    const rows = Array.from(table.rows, (row, index) => ({
      heading: index === 0,
      reference: row.classList.contains("attribute-equivalence-reference"),
      cells: Array.from(row.cells, (cell) => cell.textContent),
    }));
    if (document.fonts?.ready) await document.fonts.ready;
    const canvas = el("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("当前浏览器无法绘制图片");

    const padding = 24;
    const lineHeight = 22;
    const cellPadding = 10;
    const widths = rows[0].cells.map((_, index) => index === 0 ? 228 : 208);
    const width = widths.reduce((sum, col) => sum + col, 2 * padding);
    const font = '15px "Microsoft YaHei", "PingFang SC", sans-serif';
    const wrap = (value, available) => {
      const lines = [];
      let line = "";
      for (const char of value) {
        if (line && ctx.measureText(line + char).width > available) {
          lines.push(line);
          line = "";
        }
        line += char;
      }
      if (line) lines.push(line);
      return lines;
    };

    ctx.font = font;
    const subtitleLines = wrap(subtitle, width - 2 * padding);
    let top = subtitleLines.length ? 70 + subtitleLines.length * lineHeight : 66;
    for (const row of rows) {
      ctx.font = row.heading ? "600 " + font : font;
      row.lines = row.cells.map((text, index) => wrap(text, widths[index] - 2 * cellPadding));
      row.top = top;
      row.height = Math.max(1, ...row.lines.map((lines) => lines.length)) * lineHeight + 2 * cellPadding;
      top += row.height;
    }
    const height = top + padding;

    canvas.width = width * 2;
    canvas.height = height * 2;
    ctx.scale(2, 2);
    ctx.textBaseline = "top";
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.font = '600 24px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillStyle = "#284553";
    ctx.fillText(title, padding, padding);
    ctx.font = font;
    ctx.fillStyle = "#607781";
    subtitleLines.forEach((line, index) => ctx.fillText(line, padding, 58 + index * lineHeight));

    for (const row of rows) {
      if (row.heading || row.reference) {
        ctx.fillStyle = row.heading ? "#f5f8f9" : "#edf8f5";
        ctx.fillRect(padding, row.top, width - 2 * padding, row.height);
      }
      ctx.fillStyle = "#284553";
      ctx.font = row.heading ? "600 " + font : font;
      let left = padding;
      row.lines.forEach((lines, index) => {
        lines.forEach((line, i) => {
          ctx.fillText(line, left + cellPadding, row.top + cellPadding + i * lineHeight);
        });
        left += widths[index];
      });
      ctx.fillStyle = "#dce6ec";
      ctx.fillRect(padding, row.top + row.height - 1, width - 2 * padding, 1);
    }
    await window.BatchResultExport.downloadCanvas(canvas, filename);
  }

  window.AttributeEquivalence = { showResults, exportTable };

  document.querySelector("#open-attribute-equivalence").onclick = () => {
    document.querySelector("#other-features").open = false;
    const config = window.getTeamConfiguration();
    if (!config) return;
    const active = [...config.characters.entries()].filter(([, character]) => character.enabled);
    const dialog = el("dialog");
    dialog.className = "configuration-dialog attribute-equivalence-dialog";
    dialog.setAttribute("aria-label", "均值等价属性");
    const heading = el("div");
    heading.className = "dialog-head";
    const close = el("button", "×");
    close.type = "button";
    close.setAttribute("aria-label", "关闭均值等价属性");
    close.onclick = () => dialog.close();
    const actions = el("div");
    actions.className = "batch-window-controls";
    const exportButton = el("button");
    exportButton.type = "button";
    exportButton.className = "batch-export-button";
    exportButton.title = "导出等价属性对照 PNG";
    exportButton.setAttribute("aria-label", exportButton.title);
    exportButton.disabled = true;
    exportButton.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M5 16v5h14v-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    actions.append(exportButton, close);
    heading.append(el("h2", "均值等价属性"), actions);

    const form = el("form");
    const run = el("button", "重新计算");
    run.type = "submit";
    const inputs = new Map();
    if (config.configurationType !== "special" && active.length) {
      const settings = el("details");
      settings.append(el("summary", "填写当前战利品主属性加成"));
      const fields = el("div");
      fields.className = "battle-records-options";
      for (const [index, character] of active) {
        const label = el("label", characterJob(character) + "（%）");
        const input = el("input");
        input.type = "number";
        input.min = "0";
        input.step = "any";
        input.placeholder = "沿用已记录加成";
        inputs.set(index, input);
        label.append(input);
        fields.append(label);
      }
      settings.append(fields, run);
      form.append(settings);
    } else {
      run.hidden = true;
      form.append(run);
    }

    const status = el("p");
    status.setAttribute("role", "status");
    const output = el("div");
    const controller = new AbortController();
    let exporting = false;
    exportButton.onclick = async () => {
      const table = output.querySelector("table");
      if (!table) return;
      exporting = exportButton.disabled = true;
      try {
        await exportTable(table);
      } catch (error) {
        status.textContent = "导出图片失败：" + error.message;
      } finally {
        exporting = false;
        exportButton.disabled = run.disabled;
      }
    };
    dialog.append(heading, form, status, output);
    document.body.append(dialog);
    dialog.showModal();
    dialog.addEventListener("close", () => {
      controller.abort();
      dialog.remove();
    }, { once: true });

    const calculate = async () => {
      const overrides = Object.fromEntries(
        [...inputs].filter(([, input]) => input.value !== "").map(([index, input]) => [index, input.valueAsNumber]),
      );
      run.disabled = exportButton.disabled = true;
      dialog.setAttribute("aria-busy", "true");
      status.textContent = "正在计算 " + active.length + " 名参战角色…";
      try {
        const response = await (window.AppRequests?.fetch || fetch)("/api/battle/attribute-equivalence", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...config, trophyPrimaryBonuses: overrides }),
          signal: controller.signal,
        });
        const result = await response.json();
        if (!response.ok) throw Error(result.error || "等价属性计算失败");
        showResults(result.characters, config, output);
        status.textContent = "";
        run.hidden = !inputs.size;
      } catch (error) {
        if (controller.signal.aborted) return;
        status.textContent = error.message;
        run.hidden = false;
      } finally {
        run.disabled = false;
        exportButton.disabled = exporting || !output.querySelector("table");
        dialog.removeAttribute("aria-busy");
      }
    };

    form.onsubmit = (event) => {
      event.preventDefault();
      if (!run.disabled) calculate();
    };
    if (active.length) calculate();
    else status.textContent = "请先选择参战角色。";
  };
})();
