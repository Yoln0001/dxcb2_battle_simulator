"use strict";
(() => {
  const E = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  const format = (n) => Number(n).toLocaleString("zh-CN", { maximumFractionDigits: 2 });
  const slots = {
    weapon: "武器",
    armor: "防具",
    accessory1: "饰品1",
    accessory2: "饰品2",
    stone: "魔石",
  };
  const dialog = E("dialog", undefined, "batch-dialog"),
    head = E("div", undefined, "dialog-head"),
    close = E("button", "×");
  close.type = "button";
  close.setAttribute("aria-label", "关闭批量模拟结果");
  close.addEventListener("click", cancelCurrent);
  const controls = E("div", undefined, "batch-window-controls"),
    minimize = E("button", "−");
  minimize.type = "button";
  minimize.setAttribute("aria-label", "最小化模拟窗口");
  const exportButton = E("button", undefined, "batch-export-button");
  const exportIcon = document.createElementNS("http://www.w3.org/2000/svg", "svg"),
    exportPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
  exportIcon.setAttribute("viewBox", "0 0 24 24");
  exportIcon.setAttribute("width", "20");
  exportIcon.setAttribute("height", "20");
  exportIcon.setAttribute("aria-hidden", "true");
  exportPath.setAttribute("d", "M12 3v12m-5-5 5 5 5-5M5 16v5h14v-5");
  exportPath.setAttribute("fill", "none");
  exportPath.setAttribute("stroke", "currentColor");
  exportPath.setAttribute("stroke-width", "1.8");
  exportPath.setAttribute("stroke-linecap", "round");
  exportPath.setAttribute("stroke-linejoin", "round");
  exportIcon.append(exportPath);
  exportButton.append(exportIcon);
  exportButton.title = "导出战斗结果 PNG";
  exportButton.type = "button";
  exportButton.hidden = true;
  exportButton.setAttribute("aria-label", "导出战斗结果 PNG");
  const xlsxButton = E("button", undefined, "batch-export-button");
  const xlsxIcon = exportIcon.cloneNode(true);
  xlsxIcon.querySelector("path").setAttribute("d", "M4 3h16v18H4zM4 9h16M10 9v12M4 15h16");
  xlsxButton.append(xlsxIcon);
  xlsxButton.type = "button";
  xlsxButton.title = "导出战斗结果 XLSX";
  xlsxButton.setAttribute("aria-label", "导出战斗结果 XLSX");
  xlsxButton.hidden = true;
  const saveRecord = E("button", undefined, "batch-export-button");
  const recordIcon = exportIcon.cloneNode(true);
  recordIcon.querySelector("path").setAttribute("d", "M6 3h11l3 3v15H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 3v6h8V3m-8 18v-7h8v7");
  saveRecord.append(recordIcon);
  saveRecord.title = "保存到战斗记录";
  saveRecord.setAttribute("aria-label", saveRecord.title);
  saveRecord.type = "button";
  saveRecord.hidden = true;
  controls.append(saveRecord, exportButton, xlsxButton, minimize, close);
  const title = E("h2", "批量模拟结果");
  head.append(title, controls);
  let exportResult = null,
    exportConfig = null,
    exportJobId = null,
    recordConfigName = "";
  saveRecord.addEventListener("click", async () => {
    if (!exportResult) return;
    saveRecord.disabled = true;
    try {
      await window.BattleRecords?.save(exportResult, exportConfig, recordConfigName, exportJobId);
    } finally {
      saveRecord.disabled = false;
    }
  });
  exportButton.addEventListener("click", async () => {
    if (!exportResult) return;
    exportButton.disabled = true;
    try {
      await window.BatchResultExport.download(exportResult, exportConfig);
    } catch (error) {
      window.showToast(error.message);
    } finally {
      exportButton.disabled = false;
    }
  });
  xlsxButton.addEventListener("click", async () => {
    if (!exportResult) return;
    xlsxButton.disabled = true;
    try {
      await window.BatchResultXlsx.download(exportResult, exportConfig);
    } catch (error) {
      window.showToast(error.message);
    } finally {
      xlsxButton.disabled = false;
    }
  });
  let activeTask = null,
    minimized = false;
  const restore = E("button", "查看模拟进度", "batch-restore");
  restore.type = "button";
  restore.hidden = true;
  restore.setAttribute("aria-label", "恢复模拟窗口");
  document.body.append(restore);
  minimize.addEventListener("click", () => {
    minimized = true;
    dialog.close();
    restore.hidden = false;
  });
  restore.addEventListener("click", () => {
    minimized = false;
    restore.hidden = true;
    if (!dialog.open) dialog.showModal();
  });
  async function cancelCurrent() {
    minimized = false;
    restore.hidden = true;
    dialog.close();
    const task = activeTask;
    if (!task) return;
    task.cancelled = true;
    if (task.id) {
      try {
        const response = await (window.AppRequests?.fetch || fetch)(
          "/api/battle/batch/" + encodeURIComponent(task.id) + "/cancel",
          { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
        );
        if (!response.ok) {
          const data = await response.json();
          throw Error(data.error || "取消模拟失败");
        }
        window.showToast("批量模拟已取消");
      } catch (error) {
        window.showToast(error.message);
      }
    }
  }
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    cancelCurrent();
  });
  const progress = E("p", undefined, "batch-progress");
  progress.setAttribute("role", "status");
  progress.setAttribute("aria-live", "polite");
  const content = E("div");
  dialog.append(head, progress, content);
  document.body.append(dialog);
  const metric = (name, value) => {
    const item = E("div", undefined, "batch-metric");
    item.append(E("span", name), E("strong", value));
    return item;
  };
  const row = () => E("div", undefined, "batch-stat-row");
  const dataMode = (data) => (data.boss_attacks ? "包含Boss攻击 · " : "");
  const theoreticalGroupRate = (rate, groupSize) =>
    -Math.expm1(groupSize * Math.log1p(-rate)) * 100;

  function killTimeChart(distribution, total, group, onSelect) {
    const { kills, deadline, undefeated, details, group_kills: groupKills } = distribution;
    const chart = E("details", undefined, "kill-time-chart");
    chart.append(E("summary", "查看击杀时间分布"));
    chart.addEventListener("toggle", () => {
      if (!chart.open || chart.children.length > 1) return;
      const buckets = new Map(kills);
      if (undefeated && !buckets.has(deadline)) buckets.set(deadline, 0);
      const times = [...buckets].sort((a, b) => a[0] - b[0]);
      const maximumPerTime = times.reduce((max, [time, wins]) =>
        Math.max(max, wins + (time === deadline ? undefeated : 0)), 1);
      const axis = E("div", undefined, "kill-time-axis");
      const scroll = E("div", undefined, "kill-time-scroll");
      const bars = E("div", undefined, "kill-time-bars");
      const modes = [
        ["counts", "场次柱状图", "悬停查看场次"],
        ["single", "累计单场通过率", "截至该时刻击败 Boss 的场次 ÷ 总场次"],
      ];
      if (group && Array.isArray(groupKills))
        modes.push(["groups", "累计实测组通过率", "截至该时刻至少通过一场的组数 ÷ 总组数"]);
      if (group)
        modes.push(["theory", "累计理论组通过率", "按单场累计通过率和每组场次推算，假定各场独立"]);
      const modePicker = E("select");
      for (const [value, label] of modes) {
        const option = E("option", label);
        option.value = value;
        modePicker.append(option);
      }
      modePicker.value = "counts";
      const modeLabel = E("label", "显示方式 ");
      modeLabel.append(modePicker);
      const createSvg = (tag) => document.createElementNS("http://www.w3.org/2000/svg", tag);
      const curve = createSvg("svg");
      curve.setAttribute("class", "kill-time-curve");
      curve.setAttribute("viewBox", "0 0 " + Math.max(times.length, 1) + " 200");
      curve.setAttribute("preserveAspectRatio", "none");
      curve.setAttribute("aria-hidden", "true");
      const path = createSvg("path");
      path.setAttribute("vector-effect", "non-scaling-stroke");
      curve.append(path);
      const note = E("p", undefined, "batch-help");
      const help = E("p", undefined, "batch-help");
      const scalePicker = E("select");
      for (const [value, text] of [["linear", "线性刻度"], ["log", "对数刻度"]]) {
        const option = E("option", text);
        option.value = value;
        scalePicker.append(option);
      }
      scalePicker.value = "linear";
      const scaleLabel = E("label", "纵轴刻度 ");
      scaleLabel.append(scalePicker);
      const cumulativePicker = E("input");
      cumulativePicker.type = "checkbox";
      const cumulativeLabel = E("label");
      cumulativeLabel.append(cumulativePicker, E("span", "累计场次"));
      const controls = E("div", undefined, "kill-time-controls");
      controls.append(modeLabel, scaleLabel, cumulativeLabel);
      const columns = [];
      const winsByGroupTime = Array.isArray(groupKills) ? new Map(groupKills) : null;
      let cumulativeGroups = 0;
      const byTime = new Map((details || []).map((bucket) => [bucket.time, bucket]));
      let cumulativeWins = 0;
      let cumulativeCount = 0;
      let selected;
      const labelEvery = Math.max(3, Math.ceil(times.length / 10));
      times.forEach(([time, wins], index) => {
        const misses = time === deadline ? undefeated : 0;
        cumulativeWins += wins;
        cumulativeCount += wins + misses;
        cumulativeGroups += winsByGroupTime?.get(time) ?? 0;
        const summary = { ...(byTime.get(time) ?? {
          time, count: wins + misses,
          cumulative_wins: cumulativeWins, cumulative_count: cumulativeCount,
        }), cumulative_groups: winsByGroupTime ? cumulativeGroups : null };
        const column = E("button", undefined, "kill-time-column");
        column.type = "button";
        const bar = E("span", undefined, "kill-time-bar");
        const timeLabel = String(time);
        column.setAttribute("aria-pressed", "false");
        column.addEventListener("click", () => {
          const next = selected === column ? null : column;
          selected?.setAttribute("aria-pressed", "false");
          selected = next;
          selected?.setAttribute("aria-pressed", "true");
          onSelect(selected ? summary : null);
        });
        const won = E("span", undefined, "kill-time-won");
        const missed = E("span", undefined, "kill-time-missed");
        if (cumulativeWins) bar.append(won);
        if (cumulativeCount > cumulativeWins) bar.append(missed);
        columns.push({
          column, timeLabel, wins, misses, won, missed,
          bar, cumulativeWins, cumulativeGroups, cumulativeMisses: cumulativeCount - cumulativeWins,
        });
        const label = index === 0 || (index % labelEvery === 0 && index <= times.length - 3) || index === times.length - 1;
        column.append(bar, E("span", label ? timeLabel : "", "kill-time-tick"));
        bars.append(column);
      });
      bars.append(curve);
      function updatePlot() {
        const mode = modePicker.value;
        const rates = mode !== "counts";
        scaleLabel.hidden = cumulativeLabel.hidden = rates;
        curve.setAttribute("style", rates ? "" : "display:none");
        note.textContent = "纵轴：" + (rates ? "通过率（%）" : "场次") +
          " · 横轴：战斗时间（秒，按有记录的时点排列）";
        help.textContent = rates
          ? modes.find(([key]) => key === mode)[2] + "。悬停查看通过率，点击时点查看累计统计。"
          : "蓝色：击败 Boss · 灰色：未击败，统一计入设定结束时间。悬停查看场次，点击柱子查看截至该时刻的统计，再点一次取消。";
        if (rates) {
          const [, label] = modes.find(([key]) => key === mode);
          const steps = ["M 0 200"];
          axis.replaceChildren();
          for (let tick = 0; tick <= 100; tick += 25) {
            const tickLabel = E("span", tick + "%");
            tickLabel.setAttribute("style", "bottom:" + tick * 2 + "px");
            axis.append(tickLabel);
          }
          columns.forEach(({ column, bar, timeLabel, cumulativeWins, cumulativeGroups }, index) => {
            const single = cumulativeWins / total;
            const rate = mode === "groups" ? cumulativeGroups / group.total * 100
              : mode === "theory" ? theoreticalGroupRate(single, group.size) : single * 100;
            steps.push("H " + (index + 0.5) + " V " + (200 - rate * 2));
            column.title = timeLabel + " 秒 · " + label + " " + format(rate) + "%";
            column.setAttribute("aria-label", column.title);
            bar.setAttribute("style", "visibility:hidden");
          });
          steps.push("H " + times.length);
          path.setAttribute("d", steps.join(" "));
          return;
        }
        const cumulative = cumulativePicker.checked;
        const maximum = cumulative ? Math.max(cumulativeCount, 1) : maximumPerTime;
        const logarithmic = scalePicker.value === "log";
        // Use a positive baseline so the smallest nonzero count remains visible.
        const scale = logarithmic
          ? (count) => (count > 0 ? Math.log10(count * 2) / Math.log10(maximum * 2) * 200 : 0)
          : (count) => count / maximum * 200;
        const ticks = [];
        if (logarithmic) {
          for (let tick = 1; tick <= maximum; tick *= 10) ticks.push(tick);
        } else {
          for (let i = 0; i <= 4; i++) ticks.push(Math.floor(maximum * i / 4));
        }
        axis.replaceChildren();
        for (const tick of new Set(ticks)) {
          const label = E("span", format(tick));
          label.setAttribute("style", "bottom:" + scale(tick) + "px");
          axis.append(label);
        }
        for (const entry of columns) {
          const { column, bar, timeLabel, won, missed } = entry;
          bar.setAttribute("style", "");
          const wins = cumulative ? entry.cumulativeWins : entry.wins;
          const misses = cumulative ? entry.cumulativeMisses : entry.misses;
          const winsHeight = scale(wins);
          won.setAttribute("style", "height:" + winsHeight + "px");
          missed.setAttribute("style", "height:" + (scale(wins + misses) - winsHeight) + "px");
          column.title = timeLabel + " 秒 · " + (cumulative ? "累计击败 " : "击败 ") +
            format(wins) + " 场" + (misses ? " · 未击败 " + format(misses) + " 场" : "");
          column.setAttribute("aria-label", column.title);
        }
      }
      modePicker.addEventListener("change", updatePlot);
      scalePicker.addEventListener("change", updatePlot);
      cumulativePicker.addEventListener("change", updatePlot);
      updatePlot();
      scroll.append(bars);
      const plot = E("div", undefined, "kill-time-plot");
      plot.append(axis, scroll);
      chart.append(
        controls,
        note,
        plot,
        help,
      );
    });
    return chart;
  }
  let filterRequest = 0;
  function render(data, config, jobId, original = data) {
    ++filterRequest;
    exportResult = data;
    exportConfig = config;
    exportJobId = jobId;
    exportButton.hidden = false;
    xlsxButton.hidden = false;
    saveRecord.hidden = !window.BattleRecords;
    content.replaceChildren();
    if (original.swallow_order?.available) {
      const panel = E("section", undefined, "batch-swallow-filter");
      panel.append(E("h3", "按吞人顺序筛选"));
      const controls = row(), selects = [];
      const current = data.swallow_filter?.order || [null, null, null, null];
      for (let index = 0; index < 4; index++) {
        const label = E("label", undefined, "batch-custom"), select = E("select");
        select.setAttribute("aria-label", "第" + (index + 1) + "次吞人");
        for (const [value, text] of [
          ["", "不限"], ["0", "未发生"],
          ...config.characters.map((character, i) => [String(i + 1), "出战第" + (i + 1) + "位"])
            .filter((_, i) => config.characters[i].enabled),
        ]) {
          const option = E("option", text);
          option.value = value;
          select.append(option);
        }
        select.value = current[index] == null ? "" : String(current[index]);
        label.append(E("span", "第" + (index + 1) + "次吞人"), select);
        controls.append(label);
        selects.push(select);
      }
      const status = E("p", "符合筛选：" + format(data.total_battles) + " / " +
        format(original.total_battles) + " 场（" +
        format(data.total_battles / original.total_battles * 100) + "%）", "batch-help");
      const reset = E("button", "清除筛选");
      reset.type = "button";
      reset.addEventListener("click", () => render(original, config, jobId));
      controls.append(reset);
      panel.append(controls, status, E("p",
        "按实际吞人的出战位次筛选单场战斗。战斗提前结束或尚未到吞人时间记为未发生；下方统计仅使用符合筛选的场次。",
        "batch-help"));
      content.append(panel);
      for (const select of selects) select.addEventListener("change", async () => {
        const order = selects.map((node) => node.value === "" ? null : Number(node.value));
        if (order.every((value) => value === null)) {
          render(original, config, jobId);
          return;
        }
        const request = ++filterRequest;
        status.textContent = "正在筛选…";
        exportButton.disabled = xlsxButton.disabled = saveRecord.disabled = true;
        try {
          const response = await (window.AppRequests?.fetch || fetch)(
            "/api/battle/batch/" + encodeURIComponent(jobId) + "/swallow-filter", {
              method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ order }),
            });
          const answer = await response.json();
          if (!response.ok) throw Error(answer.error || "吞人顺序筛选失败");
          if (request === filterRequest) render(answer, config, jobId, original);
        } catch (error) {
          if (request === filterRequest) {
            selects.forEach((node, i) => { node.value = current[i] == null ? "" : String(current[i]); });
            status.textContent = error.message;
            window.showToast(error.message);
          }
        } finally {
          if (request === filterRequest)
            exportButton.disabled = xlsxButton.disabled = saveRecord.disabled = false;
        }
      });
      if (!data.total_battles) {
        exportButton.hidden = xlsxButton.hidden = saveRecord.hidden = true;
        content.append(E("p", "没有符合该吞人顺序的战斗，请调整筛选。", "batch-help"));
        return;
      }
    }
    exportButton.disabled = xlsxButton.disabled = saveRecord.disabled = false;
    const group = data.group_pass;
    if (group) {
      const grouped = row();
      const singlePassRate = data.passed_battles / data.total_battles;
      const theoreticalRate = theoreticalGroupRate(singlePassRate, group.size);
      grouped.append(
        metric("总组数", format(group.total)),
        metric("通过组数", format(group.passed)),
        metric("实测组通过率", format(group.rate) + "%"),
        metric("理论组通过率", format(theoreticalRate) + "%"),
      );
      content.append(
        grouped,
        E(
          "p",
          "每组 " + format(group.size) +
            " 场，至少通关 1 场即算该组通过。理论值按各场独立且通过率相同计算：1 − (1 − 单场通过率)^每组场次。下方为单场统计。",
          "batch-help",
        ),
      );
    }
    const counts = row();
    counts.append(
      metric("总战斗次数", format(data.total_battles)),
      metric("达标次数", format(data.passed_battles)),
      metric("通过率", format(data.pass_rate) + "%"),
      metric("模拟用时", format(data.elapsed_seconds) + " 秒"),
    );
    content.append(counts);
    const failures = data.failure_breakdown;
    if (failures) {
      const summary = row();
      const countAndRate = (count) =>
        format(count) + " 场（" + format(count / data.total_battles * 100) + "%）";
      summary.append(
        metric("到时未击败（伤害不足）", countAndRate(failures.timeout)),
        metric("其中被 Boss 全体定时击杀", countAndRate(failures.timed_wipe)),
        metric("提前团灭", countAndRate(failures.early_defeat)),
      );
      content.append(summary);
    }
    const timeSummary = E("div");
    timeSummary.setAttribute("aria-live", "polite");
    const comparisons = [];
    let selectedTime = null;
    function compareAtTime(host, read) {
      const detail = E("div", undefined, "batch-time-comparison");
      detail.hidden = true;
      host.append(detail);
      comparisons.push(() => {
        const value = selectedTime?.characters ? read(selectedTime) : null;
        detail.hidden = value == null;
        detail.textContent = detail.hidden ? "" : "截至该时刻 " + value;
      });
    }
    if (data.kill_time_distribution) {
      content.append(
        killTimeChart(data.kill_time_distribution, data.total_battles, group, (bucket) => {
          selectedTime = bucket;
          timeSummary.replaceChildren();
          if (bucket) {
            const rate = bucket.cumulative_wins / data.total_battles;
            const stats = row();
            stats.append(
              metric("截至 " + format(bucket.time) + " 秒的单场通过率", format(rate * 100) + "%"),
              metric("本柱场次", format(bucket.count)),
              metric("累计样本场次", format(bucket.cumulative_count)),
            );
            if (group) {
              if (bucket.cumulative_groups != null)
                stats.append(metric("截至该时刻的实测组通过率",
                  format(bucket.cumulative_groups / group.total * 100) + "%" +
                  "（" + format(bucket.cumulative_groups) + " / " + format(group.total) + " 组）"));
              const theory = theoreticalGroupRate(rate, group.size);
              stats.append(metric("截至该时刻的理论组通过率", format(theory) + "%"));
            }
            timeSummary.append(
              stats,
              E("p", bucket.characters
                ? "下方对照全场统计与截至该时刻的场均值。未击败场次在结束时刻计入。"
                : "本次未统计时间柱的角色对照。", "batch-help"),
            );
          }
          for (const update of comparisons) update();
        }),
        timeSummary,
      );
    }
    if (typeof data.all_alive_rate === "number") {
      const survival = row();
      survival.append(
        metric("全员存活场次", format(data.all_alive_battles)),
        metric("全员存活比例", format(data.all_alive_rate) + "%"),
      );
      content.append(
        survival,
        E(
          "p",
          "存活率按全体定时击杀释放前的状态统计，因该技能死亡仍算存活；未触发则按战斗结束状态。全员存活要求四名队员均参战，比例按总场次计算。",
          "batch-help",
        ),
      );
    }
    if (data.engine === "numba_njit")
      content.append(
        E(
          "p",
          "计算内核：Numba njit · " +
            data.worker_count +
            " 个线程" +
            (data.compilation_seconds > 0
              ? " · 内核加载/编译 " + format(data.compilation_seconds) + " 秒（已计入模拟用时）"
              : ""),
          "batch-help",
        ),
      );
    if (typeof data.expected_damage === "number") {
      const damage = row();
      damage.append(
        metric("期望伤害", format(data.expected_damage)),
        metric("最高伤害", format(data.max_damage)),
        metric("最低伤害", format(data.min_damage)),
      );
      content.append(damage);
    }
    if (data.percentiles) {
      const quantiles = row();
      for (const percent of ["1", "5", "10"])
        quantiles.append(metric(percent + "% 分位", format(data.percentiles[percent])));
      const custom = E("label", undefined, "batch-custom"),
        input = E("input");
      input.type = "number";
      input.min = "0";
      input.max = "100";
      input.step = "any";
      input.value = data.custom_percentile;
      input.setAttribute("aria-label", "自定义分位数百分比");
      const value = E("strong", format(data.custom_percentile_damage));
      custom.append(E("span", "自定义分位"), input, E("span", "%"), value);
      quantiles.append(custom);
      content.append(quantiles);
      let percentileRequest = 0;
      input.addEventListener("input", async () => {
        if (input.value === "" || !input.checkValidity()) return;
        const percent = Number(input.value);
        if (!Number.isFinite(percent) || percent < 0 || percent > 100) return;
        if (!Array.isArray(data.sorted_damage)) {
          // 场次很多时完整伤害列表留在服务端，由服务端用同一份数据精确计算。
          const request = ++percentileRequest;
          try {
            const response = await (window.AppRequests?.fetch || fetch)(
              "/api/battle/batch/" +
                encodeURIComponent(jobId) +
                "/percentile?percent=" +
                encodeURIComponent(percent) +
                (data.swallow_filter ? "&order=" + encodeURIComponent(JSON.stringify(data.swallow_filter.order)) : ""),
            );
            const answer = await response.json();
            if (!response.ok) throw Error(answer.error || "分位数计算失败");
            if (request === percentileRequest) value.textContent = format(answer.damage);
          } catch (error) {
            if (request === percentileRequest) window.showToast(error.message);
          }
          return;
        }
        const pos = ((data.sorted_damage.length - 1) * (100 - percent)) / 100,
          lo = Math.floor(pos),
          hi = Math.ceil(pos);
        value.textContent = format(
          data.sorted_damage[lo] + (data.sorted_damage[hi] - data.sorted_damage[lo]) * (pos - lo),
        );
      });
    }
    content.append(
      E(
        "p",
        "达标：" + data.qualification + "。" + (data.percentiles ? "分位数：" + data.quantile_method + "。" : ""),
        "batch-help",
      ),
    );
    if (typeof data.all_alive_rate === "number") {
      content.append(E("h3", "角色存活率"));
      const survivalCards = E("div", undefined, "batch-character-means");
      for (const c of data.characters) {
        const card = metric(
          "角色" + c.index + " · " + (c.job || "未选职业"),
          c.enabled ? format(c.survival_rate) + "%" : "未参战",
        );
        if (c.enabled)
          card.append(
            E(
              "span",
              "存活 " + format(c.survived_battles) + " / " + format(data.total_battles) + " 场",
            ),
          );
        if (c.enabled)
          compareAtTime(card, (bucket) => format(bucket.characters[c.index - 1].survival_rate) + "%");
        survivalCards.append(card);
      }
      content.append(survivalCards);
    }
    if (data.statistics?.characterDamage !== false) {
      content.append(E("h3", "角色期望伤害"));
      const characters = E("div", undefined, "batch-character-means");
      for (const c of data.characters) {
        const card = metric(
          "角色" + c.index + " · " + (c.job || "未选职业") + (c.enabled ? "" : "（未参战）"),
          format(c.expected_damage),
        );
        if (c.enabled)
          compareAtTime(card, (bucket) => format(bucket.characters[c.index - 1].expected_damage));
        characters.append(card);
      }
      content.append(characters);
    }
    if (data.statistics?.effects !== false || data.statistics?.attacks !== false) {
      content.append(
        E("h3", "装备特效平均触发次数"),
        E("p", "未命中和特效括号内的百分比均以总攻击次数为分母。", "batch-help"),
      );
      const perBattle = (mean) => format(mean) + " 次/场";
      const perBattleWithRate = (mean, attacksPerBattle) =>
        perBattle(mean) + (attacksPerBattle > 0 ? "（" + format(mean / attacksPerBattle * 100) + "%）" : "（—）");
      for (const c of data.characters) {
        const section = E("section", undefined, "batch-effects");
        section.append(E("h4", "角色" + c.index + " · " + (c.job || "未选职业")));
        if (!c.enabled) {
          section.append(E("p", "未参战"));
        } else {
          const list = E("div", undefined, "batch-effect-list");
          function appendStat(label, totalValue, timeValue) {
            const item = E("div", undefined, "batch-effect");
            const values = E("div");
            values.append(E("strong", totalValue));
            compareAtTime(values, timeValue);
            item.append(E("span", label), values);
            list.append(item);
          }
          const totalAttacks = c.hits + c.misses;
          const attackTotal = (stats) => stats.hits + stats.misses;
          if (Number.isFinite(totalAttacks)) {
            appendStat(
              "总攻击次数",
              perBattle(totalAttacks / data.total_battles),
              (bucket) => perBattle(attackTotal(bucket.characters[c.index - 1]) / bucket.cumulative_count),
            );
            appendStat(
              "攻击未命中",
              perBattleWithRate(c.misses / data.total_battles, totalAttacks / data.total_battles),
              (bucket) => {
                const stats = bucket.characters[c.index - 1];
                return perBattleWithRate(
                  stats.misses / bucket.cumulative_count,
                  attackTotal(stats) / bucket.cumulative_count,
                );
              },
            );
          }
          c.effects.forEach((effect, index) => {
            appendStat(
              slots[effect.slot] + " · " + effect.equipment_name + " · " + effect.name,
              Number.isFinite(totalAttacks)
                ? perBattleWithRate(effect.mean_count, totalAttacks / data.total_battles)
                : perBattle(effect.mean_count),
              (bucket) => {
                const stats = bucket.characters[c.index - 1];
                return perBattleWithRate(stats.effect_means[index], attackTotal(stats) / bucket.cumulative_count);
              },
            );
          });
          if (data.statistics?.effects !== false && !c.effects.length)
            section.append(E("p", "没有启用的装备触发特效"));
          section.append(list);
        }
        content.append(section);
      }
    }
    if (data.statistics?.buffCoverage) {
      content.append(E("h3", "持续装备 Buff 覆盖"));
      if (!data.buff_coverage?.length) {
        content.append(E("p", "参战角色没有符合条件的持续装备 Buff。", "batch-help"));
      } else {
        content.append(E("p", "按受益角色的累计存活时间计算占比。战斗结束或角色死亡后停止计时。", "batch-help"));
        const layerValue = (buff, layer) =>
          format(buff.mean_seconds[layer]) + " 秒/场（" + format(buff.share[layer]) + "%）";
        for (const [buffIndex, buff] of data.buff_coverage.entries()) {
          const details = E("details", undefined, "batch-buff-coverage");
          const recipient = buff.target === buff.source ? "" : " → 角色" + (buff.target + 1);
          details.append(E("summary", "角色" + (buff.source + 1) + recipient + " · " + buff.equipment_name + " · " + buff.name));
          const layers = row();
          buff.mean_seconds.forEach((_, layer) => {
            const item = E("div", undefined, "batch-metric");
            const values = E("div");
            values.append(E("strong", layerValue(buff, layer)));
            item.append(E("span", layer + " 层"), values);
            compareAtTime(values, (bucket) => {
              const coverage = bucket.buff_coverage?.[buffIndex];
              return coverage ? layerValue(coverage, layer) : null;
            });
            layers.append(item);
          });
          details.append(layers);
          content.append(details);
        }
      }
    }
    for (const warning of data.warnings) content.append(E("p", warning, "batch-warning"));
  }
  // 是否包含Boss攻击由后端按所选Boss有无技能组决定，结果中的 boss_attacks 标明实际模式。
  const button = document.querySelector("#simulate-batch");
  if (button) {
    // 批量按钮位于“开始单次模拟”右侧的下拉菜单里：选中后或点击菜单外部时收起菜单。
    const menu = button.closest?.("details");
    document.addEventListener?.("click", (event) => {
      if (menu?.open && !menu.contains(event.target)) menu.open = false;
    });
    button.addEventListener("click", async () => {
      if (menu) menu.open = false;
      if (activeTask || button.disabled) return;
      button.disabled = true;
      const current = { id: null, cancelled: false };
      try {
        const prepared = await window.prepareTeamSimulation();
        if (!prepared) return;
        const { config, configurationName } = prepared;
        const groupCount = config.battle?.groupCount ?? 1;
        const grouped = groupCount > 1;
        recordConfigName = configurationName;
        ++filterRequest;
        exportResult = null;
        exportConfig = null;
        exportButton.hidden = true;
        xlsxButton.hidden = true;
        saveRecord.hidden = true;
        title.textContent = grouped ? "分组通关模拟结果" : "批量模拟结果";
        activeTask = current;
        minimized = false;
        restore.hidden = true;
        restore.textContent = "查看模拟进度";
        content.replaceChildren();
        progress.textContent = "正在准备批量计算内核，首次运行需要加载或编译…";
        dialog.showModal();
        const url = grouped ? "/api/battle/simulate-group-pass" : "/api/battle/simulate-batch";
        const response = await (window.AppRequests?.fetch || fetch)(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(config),
        });
        const task = await response.json();
        if (!response.ok) throw Error(task.error || "批量模拟启动失败");
        current.id = task.job_id;
        if (current.cancelled) {
          await (window.AppRequests?.fetch || fetch)(
            "/api/battle/batch/" + encodeURIComponent(task.job_id) + "/cancel",
            { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
          );
          return;
        }
        while (!current.cancelled) {
          const response = await (window.AppRequests?.fetch || fetch)(
            "/api/battle/batch/" + encodeURIComponent(task.job_id),
          );
          const job = await response.json();
          if (!response.ok) throw Error(job.error || "读取模拟进度失败");
          if (current.cancelled || job.status === "cancelled") break;
          const completed = grouped
            ? Math.floor(job.completed / config.battle.simulations)
            : job.completed;
          const total = grouped ? groupCount : job.total;
          const progressCount = format(completed) + " / " + format(total) + (grouped ? " 组" : " 场");
          progress.textContent =
            job.status === "running" && !job.completed
              ? "正在准备计算内核（首次运行需编译，约30～60秒，之后无需等待）· 已等待 " +
                format(job.elapsed_seconds) +
                " 秒"
              : "已完成 " + progressCount + " · 用时 " + format(job.elapsed_seconds) + " 秒";
          restore.textContent = "查看模拟进度 · " + progressCount;
          if (job.status === "failed") throw Error(job.error || "批量模拟失败");
          if (job.status === "complete") {
            render(job.result, config, task.job_id);
            progress.textContent = dataMode(job.result) + (grouped ? "已完成 " + progressCount : "模拟完成");
            restore.textContent = grouped ? "已完成 " + progressCount + " · 查看结果" : "模拟完成 · 查看结果";
            if (!dialog.open && !minimized) dialog.showModal();
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
      } catch (error) {
        progress.textContent = error.message;
        restore.textContent = "模拟异常 · 查看详情";
        window.showToast(error.message);
      } finally {
        if (activeTask === current) activeTask = null;
        button.disabled = false;
      }
    });
  }
})();
