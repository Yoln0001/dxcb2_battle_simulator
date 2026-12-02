const fs = require("fs");
const vm = require("vm");
const assert = require("assert");
const path = require("path");
const nodes = [];
const drawn = [];
class Node {
  constructor(tag) { this.tag = tag; this.children = []; this.handlers = {}; nodes.push(this); }
  append(...items) { this.children.push(...items); }
  setAttribute(key, value) { this[key] = value; }
  addEventListener(key, fn) { this.handlers[key] = fn; }
  showModal() { this.open = true; }
  close() { this.handlers.close?.(); }
  remove() {}
  getContext() {
    return {
      measureText: (value) => ({ width: String(value).length * 20 }),
      scale() {}, fillRect() {},
      fillText: (text) => drawn.push(text),
    };
  }
}
const open = new Node("button");
const menu = {};
const body = new Node("body");
const messages = [];
const panel = {
  people: [
    { name: "血法师", stats: { strength: 123456, speed: 1048, hitRate: 44.5, armor: 0, domainRing: "26魔火", equipment_weapon: "黑星★", equipment_armor: "森之法袍★", equipment_accessory1: "饰品甲", equipment_accessory2: "饰品乙" } },
    { name: "寒霜法师", stats: { strength: 204, speed: 1318, hitRate: 0, armor: null, domainRing: "未装备", equipment_weapon: "未装备" } },
    { name: "灵魂贤者", stats: { strength: 187, speed: 935, hitRate: 54.5, armor: 575 } },
    { name: "夜魇", stats: { strength: 2443, speed: 10306, hitRate: 52, armor: 600 } },
  ],
  attributes: [["equipment_weapon", "武器"], ["equipment_armor", "防具"], ["equipment_accessory1", "饰品1"], ["equipment_accessory2", "饰品2"], ["domainRing", "域之环"], ["armor", "护甲"], ["hitRate", "命中 %"], ["speed", "速度"], ["strength", "力量"]],
};
let downloaded, spreadsheet, fail = false;
const context = {
  document: {
    body, fonts: { ready: Promise.resolve() },
    createElement: (tag) => new Node(tag),
    querySelector: (selector) => selector === "#open-people-export" ? open : menu,
  },
  window: {
    getPartyPanelsForExport: () => panel,
    showToast: (message) => messages.push(message),
    BatchResultXlsx: { downloadPeople: (...args) => { spreadsheet = args; } },
    BatchResultExport: { downloadCanvas: async (canvas, name) => {
      if (fail) throw Error("测试失败");
      downloaded = { canvas, name };
    } },
  },
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, "../frontend/js/people/export.js"), "utf8"), context);
(async () => {
  open.onclick();
  const png = nodes.find((node) => node.textContent === "导出 PNG");
  const xlsx = nodes.find((node) => node.textContent === "导出 XLSX");
  const fields = nodes.find((node) => node.tag === "fieldset");
  const options = fields.children.filter((node) => node.tag === "label");
  await png.onclick();
  assert.equal(downloaded.name, "人物信息.png");
  assert.deepEqual(drawn.slice(0, 5), ["属性", "血法师", "寒霜法师", "灵魂贤者", "夜魇"]);
  assert(drawn.includes("44.5%") && drawn.includes("0.0%"));
  assert(drawn.includes("域之环") && drawn.includes("26魔火") && drawn.includes("未装备"));
  assert(drawn.includes("123456") && !drawn.includes("护甲"));
  assert(downloaded.canvas.width > 0 && downloaded.canvas.height === (5 * 46 + 40) * 2);
  const armor = options.find((option) => option.children[1].textContent === "护甲").children[0];
  armor.checked = true;
  armor.onchange();
  drawn.length = 0;
  await png.onclick();
  assert(drawn.includes("护甲") && drawn.includes("—") && drawn.includes("0"));
  assert.equal(downloaded.canvas.height, (6 * 46 + 40) * 2);
  const title = nodes.find((node) => node["aria-label"] === "人物信息图片标题");
  title.value = "  图52圣者配装  ";
  drawn.length = 0;
  await png.onclick();
  assert.equal(drawn[0], "图52圣者配装");
  assert.equal(downloaded.canvas.height, (6 * 46 + 40 + 52) * 2);
  title.value = "很长的人物信息对照标题".repeat(20);
  drawn.length = 0;
  await png.onclick();
  const headerIndex = drawn.indexOf("属性");
  assert(headerIndex > 1);
  assert.equal(drawn.slice(0, headerIndex).join(""), title.value);
  title.value = "   ";
  drawn.length = 0;
  await png.onclick();
  assert.equal(drawn[0], "属性");
  assert.equal(downloaded.canvas.height, (6 * 46 + 40) * 2);
  xlsx.onclick();
  assert.equal(spreadsheet[1].length, 5);
  const equipmentFields = nodes.filter((node) => node.tag === "fieldset")[1];
  const equipmentOptions = equipmentFields.children.filter((node) => node.tag === "label");
  assert.deepEqual(equipmentOptions.map((node) => node.children[1].textContent),
    ["武器", "防具", "饰品1", "饰品2"]);
  assert(equipmentOptions.every((node) => !node.children[0].checked));
  const weapon = equipmentOptions[0].children[0];
  weapon.checked = true;
  weapon.onchange();
  drawn.length = 0;
  await png.onclick();
  assert(drawn.includes("武器") && drawn.includes("黑星★") && drawn.includes("未装备"));
  assert(!drawn.includes("防具"));
  xlsx.onclick();
  assert(spreadsheet[1].some((item) => item.key === "equipment_weapon" && !item.percent));
  for (const option of options) option.children[0].checked = false;
  weapon.onchange();
  assert(!png.disabled && !xlsx.disabled);
  drawn.length = 0;
  await png.onclick();
  assert(drawn.includes("武器") && !drawn.includes("力量"));
  weapon.checked = false;
  armor.checked = true;
  weapon.onchange();
  fail = true;
  await png.onclick();
  assert(messages.at(-1).includes("测试失败"));
  assert.equal(png.disabled, false);
  for (const option of options) option.children[0].checked = false;
  armor.onchange();
  assert(png.disabled && xlsx.disabled);
  console.log("PASS: selected attributes, job headers, vertical rows, percentage/zero/missing values, XLSX parity and PNG errors");
})().catch((error) => { console.error(error); process.exitCode = 1; });
