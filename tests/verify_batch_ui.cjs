const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert"),
  path = require("path");
const nodes = [];
class Node {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.handlers = {};
    nodes.push(this);
  }
  append(...v) {
    this.children.push(...v);
  }
  replaceChildren(...v) {
    this.children = v;
  }
  setAttribute(name, value) {
    this.attributes ??= {};
    this.attributes[name] = value;
  }
  cloneNode() {
    const n = new Node(this.tag);
    n.children = this.children.map((c) => c.cloneNode());
    return n;
  }
  querySelector(tag) {
    return this.children.find((c) => c.tag === tag);
  }
  addEventListener(k, fn) {
    this.handlers[k] = fn;
  }
  checkValidity() {
    return true;
  }
  showModal() {
    this.open = true;
  }
  close() {
    this.open = false;
  }
}
const button = new Node("button"),
  body = new Node("body");
const text = (n) => [n.textContent || "", ...n.children.map(text)].join(" ");
const data = {
  all_alive_battles: 3,
  failure_breakdown: { timeout: 3, timed_wipe: 2, early_defeat: 2 },
  all_alive_rate: 30,
  total_battles: 10,
  passed_battles: 5,
  kill_time_distribution: { kills: [[1.5, 2], [3, 3]], deadline: 3, undefeated: 5 },
  pass_rate: 50,
  elapsed_seconds: 2.5,
  expected_damage: 50,
  max_damage: 100,
  min_damage: 0,
  percentiles: { 1: 99, 5: 95, 10: 90 },
  custom_percentile: 50,
  custom_percentile_damage: 50,
  sorted_damage: [0, 100],
  qualification: "击败目标",
  quantile_method: "从高到低线性插值",
  characters: [1, 2, 3, 4].map((index) => ({
    index,
    survived_battles: 7,
    survival_rate: 70,
    job: "法师",
    enabled: true,
    expected_damage: 12.5,
    effects: [{ slot: "weapon", equipment_name: "武器", name: "特效", mean_count: 2 }],
  })),
  warnings: [],
};
let urls = [],
  runningJob,
  runningOutput,
  exported,
  savedRecord;
const config = { characters: [{ stats: { speed: 1318 } }] };
const context = {
  document: {
    body,
    createElement: (t) => new Node(t),
    createElementNS: (_, t) => new Node(t),
    querySelector: (selector) => (selector === "#simulate-batch" ? button : null),
  },
  window: {
    prepareTeamSimulation: async () => ({
      config: structuredClone(config),
      configurationName: "测试配装",
    }),
    BattleRecords: {
      save(result, snapshot, name) {
        savedRecord = { result, snapshot, name };
      },
    },
    BatchResultExport: {
      download: async (result, snapshot) => {
        exported = { result, snapshot };
      },
    },
    BatchResultXlsx: {
      download: async (result, snapshot) => {
        exported = { result, snapshot, xlsx: true };
      },
    },
    showToast: () => {},
  },
  setTimeout: (resolve) => {
    runningOutput = text(body);
    resolve();
  },
  fetch: async (url, init) => {
    if (url.endsWith("/swallow-filter")) {
      const order = JSON.parse(init.body).order;
      urls.push(url);
      const { group_pass, ...filtered } = data;
      return { ok: true, json: async () => order[0] === 1 ? {
        total_battles: 0, swallow_filter: { order, total_battles: 10 },
      } : { ...filtered, total_battles: 2, passed_battles: 1, pass_rate: 50,
        swallow_filter: { order, total_battles: 10 } } };
    }
    urls.push(url);
    const isStatus = url === "/api/battle/batch/test";
    if (isStatus && runningJob) {
      const job = runningJob;
      runningJob = null;
      return { ok: true, json: async () => job };
    }
    return {
      ok: true,
      json: async () =>
        url.includes("/percentile")
          ? { percent: 25, damage: 4321 }
          : url.includes("simulate-batch") || url.includes("simulate-group-pass")
            ? { job_id: "test" }
            : {
                status: "complete",
                completed: data.group_pass ? config.battle.simulations * config.battle.groupCount : 10,
                total: data.total_battles,
                elapsed_seconds: 2.5,
                result: data,
              },
    };
  },
  console,
};
vm.createContext(context);
vm.runInContext(
  fs.readFileSync(path.resolve(__dirname, "../frontend/js/battle/batch.js"), "utf8"),
  context,
);
(async () => {
  await button.handlers.click();
  const chart = nodes.find((n) => n.className === "kill-time-chart");
  chart.open = true;
  chart.handlers.toggle();
  const bars = nodes.filter((n) => n.className === "kill-time-bar");
  assert.equal(bars.length, 2);
  const columns = nodes.filter((n) => n.className === "kill-time-column");
  assert(columns[0].title.includes("1.5 秒 · 击败 2 场"));
  assert(columns[1].title.includes("3 秒 · 击败 3 场 · 未击败 5 场"));
  assert.equal(bars[1].children.length, 2);
  const scalePicker = nodes.find((n) => n.tag === "select" && n.value === "linear");
  const cumulativePicker = nodes.find((n) => n.tag === "input" && n.type === "checkbox");
  const axis = nodes.find((n) => n.className === "kill-time-axis");
  assert.ok(scalePicker);
  assert(!cumulativePicker.checked);
  assert.equal(axis.children[0].textContent, "0");
  assert.equal(axis.children.at(-1).textContent, "8");
  assert.equal(bars[1].children[0].attributes.style, "height:75px");
  cumulativePicker.checked = true;
  cumulativePicker.handlers.change();
  assert.equal(axis.children.at(-1).textContent, "10");
  assert.equal(bars[1].children[0].attributes.style, "height:100px");
  assert(columns[1].title.includes("累计击败 5 场 · 未击败 5 场"));
  scalePicker.value = "log";
  scalePicker.handlers.change();
  assert.equal(axis.children[0].textContent, "1");
  assert.equal(axis.children.at(-1).textContent, "10");
  cumulativePicker.checked = false;
  cumulativePicker.handlers.change();
  assert(columns[1].title.includes("击败 3 场 · 未击败 5 场"));
  assert.equal(axis.children.at(-1).textContent, "1");
  const modePicker = nodes.find((n) => n.tag === "select" && n.value === "counts");
  assert.deepEqual(modePicker.children.map((n) => n.value), ["counts", "single"]);
  modePicker.value = "single";
  modePicker.handlers.change();
  assert.equal(axis.children.at(-1).textContent, "100%");
  assert(columns[0].title.includes("累计单场通过率 20%"));
  assert(columns[1].title.includes("累计单场通过率 50%"));
  const curve = nodes.find((n) => n.attributes?.class === "kill-time-curve");
  assert.equal(curve.children[0].attributes.d, "M 0 200 H 0.5 V 160 H 1.5 V 100 H 2");
  modePicker.value = "counts";
  modePicker.handlers.change();
  assert(columns[1].title.includes("未击败 5 场"));
  const output = text(body);
  assert(output.indexOf("总战斗次数") < output.indexOf("达标次数"));
  for (const label of [
    "通过率",
    "模拟用时",
    "期望伤害",
    "最高伤害",
    "最低伤害",
    "1% 分位",
    "5% 分位",
    "10% 分位",
    "自定义分位",
    "角色4",
    "次/场",
  ])
    assert(output.includes(label), label);
  const input = nodes.find((n) => n.tag === "input" && n.type !== "checkbox");
  input.value = "5";
  input.handlers.input();
  const custom = nodes.find((n) => n.className === "batch-custom");
  assert.equal(custom.children.at(-1).textContent, "95");
  assert.equal(button.disabled, false);
  assert.equal(urls.length, 2);
  assert(output.includes("全员存活场次 3"));
  assert(output.includes("到时未击败（伤害不足） 3 场（30%）"));
  assert(output.includes("其中被 Boss 全体定时击杀 2 场（20%）"));
  assert(output.includes("提前团灭 2 场（20%）"));
  assert(output.includes("角色存活率"));
  assert(output.includes("存活 7 / 10 场"));
  data.boss_attacks = true;
  data.all_alive_battles = 3;
  data.all_alive_rate = 30;
  for (const c of data.characters) {
    c.survival_rate = 70;
    c.survived_battles = 7;
  }
  data.characters[3].enabled = false;
  await button.handlers.click();
  assert(text(body).includes("全员存活场次 3"));
  assert(text(body).includes("全员存活比例 30%"));
  assert(text(body).includes("角色存活率"));
  assert(text(body).includes("70%"));
  assert(text(body).includes("存活 7 / 10 场"));
  assert(text(body).includes("未参战"));
  assert(urls.includes("/api/battle/simulate-batch"));
  assert(!urls.some((url) => url.includes("with-boss")));
  assert.equal(button.disabled, false);
  config.characters[0].stats.speed = 9999;
  const saveRecord = nodes.find((n) => n.title === "保存到战斗记录");
  assert.equal(saveRecord.hidden, false);
  assert.equal(saveRecord.textContent, undefined);
  assert.equal(saveRecord.children[0].tag, "svg");
  assert.equal(saveRecord.attributes["aria-label"], "保存到战斗记录");
  saveRecord.handlers.click();
  assert.equal(savedRecord.name, "测试配装");
  assert.equal(savedRecord.snapshot.characters[0].stats.speed, 1318);
  assert.equal(savedRecord.result.kill_time_distribution.deadline, 3);
  const exportButton = nodes.find((n) => n.title === "导出战斗结果 PNG");
  assert.equal(exportButton.hidden, false);
  assert.equal(exportButton.textContent, undefined);
  assert.equal(exportButton.children[0].tag, "svg");
  assert.equal(exportButton.title, "导出战斗结果 PNG");
  await exportButton.handlers.click();
  assert.equal(exported.snapshot.characters[0].stats.speed, 1318);
  assert.equal(exported.result.all_alive_rate, 30);
  assert.equal(exportButton.disabled, false);
  const xlsxButton = nodes.find((n) => n.title === "导出战斗结果 XLSX");
  assert.equal(xlsxButton.hidden, false);
  await xlsxButton.handlers.click();
  assert(exported.xlsx);
  assert.equal(exported.snapshot.characters[0].stats.speed, 1318);
  assert.equal(xlsxButton.disabled, false);
  // 场次很多时结果里不带完整伤害列表：自定义分位数改为向服务端请求精确值。
  delete data.sorted_damage;
  data.sorted_damage_omitted = true;
  await button.handlers.click();
  const remoteInput = nodes.filter((n) => n.tag === "input").at(-1);
  remoteInput.value = "25";
  await remoteInput.handlers.input();
  assert(urls.includes("/api/battle/batch/test/percentile?percent=25"));
  const remoteCustom = nodes.filter((n) => n.className === "batch-custom").at(-1);
  assert.equal(remoteCustom.children.at(-1).textContent, "4,321");
  data.group_pass = { size: 25, total: 3, passed: 2, rate: 100 * 2 / 3 };
  config.battle = { groupCount: 3, simulations: 25 };
  data.passed_battles = 3;
  data.total_battles = 75;
  data.pass_rate = 4;
  data.kill_time_distribution = { kills: [[1.5, 2], [3, 1]], deadline: 3, undefeated: 72,
    group_kills: [[1.5, 1], [3, 1]] };
  runningJob = { status: "running", completed: 49, total: 75, elapsed_seconds: 1 };
  await button.handlers.click();
  assert(runningOutput.includes("已完成 1 / 3 组"));
  assert(runningOutput.includes("查看模拟进度 · 1 / 3 组"));
  assert(text(body).includes("已完成 3 / 3 组"));
  assert(urls.includes("/api/battle/simulate-group-pass"));
  assert(text(body).includes("分组通关模拟结果"));
  assert(text(body).includes("每组 25 场"));
  assert(text(body).includes("通过组数 2"));
  assert(text(body).includes("实测组通过率 66.67%"));
  assert(text(body).includes("理论组通过率 63.96%"));
  data.statistics = { ...data.statistics, buffCoverage: true };
  data.buff_coverage = [{
    source: 0, target: 0, equipment_name: "黑暗面具", name: "黑暗之舞",
    mean_seconds: [3, 1], share: [75, 25],
  }];
  data.kill_time_distribution.details = [{
    time: 1.5, count: 2, cumulative_wins: 2, cumulative_count: 4,
    buff_coverage: [{ mean_seconds: [1, 0.5], share: [200 / 3, 100 / 3] }],
    characters: data.characters.map(() => ({
      survival_rate: 50, expected_damage: 8, hits: 4, misses: 2, effect_means: [1],
    })),
  }];
  for (const character of data.characters) {
    character.hits = 150;
    character.misses = 75;
  }
  await button.handlers.click();
  const groupChart = nodes.filter((n) => n.className === "kill-time-chart").at(-1);
  groupChart.open = true;
  groupChart.handlers.toggle();
  const selectedColumn = nodes.filter((n) => n.className === "kill-time-column").at(-2);
  const groupMode = nodes.filter((n) => n.tag === "select" && n.value === "counts").at(-1);
  groupMode.value = "groups";
  groupMode.handlers.change();
  assert(selectedColumn.title.includes("累计实测组通过率 33.33%"));
  assert(nodes.filter((n) => n.className === "kill-time-column").at(-1).title.includes("66.67%"));
  groupMode.value = "theory";
  groupMode.handlers.change();
  assert(selectedColumn.title.includes("累计理论组通过率 49.12%"));
  assert(nodes.filter((n) => n.className === "kill-time-column").at(-1).title.includes("63.96%"));
  selectedColumn.handlers.click();
  assert(text(body).includes("截至该时刻的实测组通过率 33.33%（1 / 3 组）"));
  assert(text(body).includes("截至 1.5 秒的单场通过率 2.67%"));
  assert(text(body).includes("截至该时刻的理论组通过率"));
  assert(text(body).includes("截至该时刻 50%"));
  assert(text(body).includes("截至该时刻 8"));
  const effectText = text(body).replace(/\s+/g, " ");
  assert(effectText.includes("攻击未命中 1 次/场（33.33%）"));
  assert(!text(body).includes("攻击未命中（共"));
  assert(effectText.includes("总攻击次数 3 次/场"));
  assert(!text(body).includes("总攻击次数（共"));
  assert(!text(body).includes("攻击命中（"));
  assert(text(body).includes("截至该时刻 0.5 次/场（33.33%）"));
  assert(text(body).includes("截至该时刻 1 次/场（66.67%）"));
  assert(text(body).includes("累计样本场次 4"));
  assert(text(body).includes("3 秒/场（75%）"));
  assert(text(body).includes("截至该时刻 1 秒/场（66.67%）"));
  assert(text(body).includes("截至该时刻 0.5 秒/场（33.33%）"));
  selectedColumn.handlers.click();
  assert(!text(body).includes("截至 1.5 秒的单场通过率"));
  assert(!text(body).includes("截至该时刻 1 秒/场（66.67%）"));
  assert(text(body).includes("3 秒/场（75%）"));

  config.battle = { groupCount: 3, simulations: 400_000 };
  await button.handlers.click();
  assert.equal(urls.at(-2), "/api/battle/simulate-group-pass");
  data.swallow_order = { available: true };
  data.total_battles = 10;
  config.characters = Array.from({ length: 4 }, () => ({ enabled: true, stats: {} }));
  await button.handlers.click();
  let picks = nodes.filter((n) => n.attributes?.["aria-label"]?.startsWith("第") &&
    n.attributes["aria-label"].endsWith("次吞人")).slice(-4);
  assert.equal(picks.length, 4);
  assert.deepEqual(picks[0].children.map((n) => n.textContent),
    ["不限", "未发生", "出战第1位", "出战第2位", "出战第3位", "出战第4位"]);
  picks[0].value = "4";
  await picks[0].handlers.change();
  assert(text(body).includes("符合筛选：2 / 10 场"));
  assert(!text(body).includes("总组数"));
  await exportButton.handlers.click();
  assert.equal(exported.result.swallow_filter.order[0], 4);
  assert.equal(exported.result.total_battles, 2);
  picks = nodes.filter((n) => n.attributes?.["aria-label"]?.endsWith("次吞人")).slice(-4);
  picks[0].value = "1";
  await picks[0].handlers.change();
  assert(text(body).includes("没有符合该吞人顺序的战斗"));
  assert(exportButton.hidden && xlsxButton.hidden && saveRecord.hidden);
  const reset = nodes.filter((n) => n.textContent === "清除筛选").at(-1);
  reset.handlers.click();
  assert(text(body).includes("符合筛选：10 / 10 场"));
  assert(!exportButton.disabled && !exportButton.hidden);
  console.log("PASS: four swallow filters, deployment labels, filtered exports, empty results and reset");
  console.log(
    "PASS: single batch endpoint with backend-decided Boss mode; requested statistics layout, elapsed, four roles, effect means and live custom percentile",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
