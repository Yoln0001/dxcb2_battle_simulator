const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert"),
  crypto = require("crypto"),
  path = require("path");
const nodes = [];
class Node {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this._value = "";
    this.dataset = {};
    nodes.push(this);
  }
  get value() {
    return this._value || (this.tag === "select" ? this.children[0]?.value || "" : "");
  }
  set value(v) {
    this._value = String(v);
  }
  get options() {
    return this.children;
  }
  append(...items) {
    this.children.push(...items);
  }
  prepend(...items) {
    this.children.unshift(...items);
  }
  replaceChildren(...items) {
    this.children = items;
    this._value = "";
  }
  setAttribute(k, v) {
    this[k] = v;
  }
  showModal() {
    this.open = true;
  }
  close() {
    this.open = false;
  }
  reportValidity() {
    return true;
  }
}
const open = new Node("button"),
  cards = [],
  storage = {};
const context = {
  document: {
    body: new Node("body"),
    createElement: (t) => new Node(t),
    querySelector: () => open,
    querySelectorAll: () => cards,
  },
  location: { protocol: "file:" },
  window: { showToast() {}, PlayerLibraries: { current: {}, mount() {} } },
  localStorage: { getItem: (k) => storage[k] || null, setItem: (k, v) => (storage[k] = v) },
  crypto,
  structuredClone,
  confirm: () => true,
  Event: class {},
  console,
};
vm.createContext(context);
vm.runInContext(
  fs.readFileSync(path.join(__dirname, "../frontend/js/contracts/library.js"), "utf8"),
  context,
);
(async () => {
  await new Promise((r) => setImmediate(r));
  open.onclick();
  const dialog = nodes.find((n) => n.tag === "dialog");
  assert(dialog.open);
  const fields = Object.fromEntries(nodes.filter((n) => n.name).map((n) => [n.name, n]));
  for (const [category, expected] of Object.entries({
    strength: ["狂怒兽神", "饮命者", "旧日支配者"],
    magic: ["至高妖精", "饮命者（魔力）", "旧日支配者（魔力）"],
    technique: ["炎钢羽神", "饮魂者"],
    speed: ["黑雾潜者", "饮命者（速度）", "旧日支配者（速度）"],
    constitution: ["安详女神", "吸血伯爵", "月之宗主"],
  })) {
    fields.category.value = category;
    fields.category.onchange();
    assert.deepEqual(
      Array.from(fields.archetype.options, (o) => o.value),
      expected,
    );
    assert(expected.includes(fields.archetype.value));
  }
  fields.category.value = "technique";
  fields.category.onchange();
  fields.archetype.value = "饮魂者";
  fields.archetype.onchange();
  assert.equal(fields.category.value, "technique");
  assert.equal(fields.level.value, "1");
  assert(!fields.multiplier);
  assert(!fields.baseBonus.readOnly);
  fields.baseBonus.value = "23.4";
  fields.level.value = "2";
  fields.level.onchange();
  nodes.find((n) => n.textContent === "另存为副本").onclick();
  fields.name.value = "二级饮魂者";
  await nodes.find((n) => n.tag === "form").onsubmit({ preventDefault() {} });
  const data = JSON.parse(storage["dungeon2-contract-library-v1"]);
  assert.equal(data.length, 15);
  assert.equal(data.at(-1).level, 2);
  assert.equal(data.at(-1).baseBonus, 23.4);
  assert.equal(data.at(-1).multiplier, 3);
  const host = new Node("div"),
    active = new Node("select"),
    negative = new Node("select"),
    multiplier = new Node("input");
  active.append(Object.assign(new Node("option"), { value: "不激活" }));
  negative.append(Object.assign(new Node("option"), { value: "无" }));
  host.querySelector = (s) =>
    s.includes("negativeEffect") ? negative : s.includes("skillMultiplier") ? multiplier : active;
  const card = {
    querySelector: () => host,
    dispatchEvent() {},
    specialSources: {},
    refreshSpecial() {
      this.refreshes = (this.refreshes || 0) + 1;
    },
  };
  cards.push(card);
  context.window.ContractLibrary.attach(card, {});
  const wear = host.children[0].children[1];
  const state = host.children[1].children[1];
  assert.equal(host.children[0].children[0].textContent, "契约");
  assert.equal(state.checked, false);
  assert.equal(state.disabled, true);
  wear.value = data.at(-1).id;
  wear.onchange();
  assert.equal(card.selectedContract.category, "technique");
  assert.equal(Number(multiplier.value), 3);
  assert(active.options.some((o) => o.value === "饮魂者-技"));
  assert.equal(negative.options.length, 3);
  assert.equal(state.checked, false);
  state.checked = true;
  state.onchange();
  assert.equal(active.value, "饮魂者-技");
  const otherHost = new Node("div"),
    otherActive = new Node("select"),
    otherNegative = new Node("select"),
    otherMultiplier = new Node("input");
  otherActive.append(Object.assign(new Node("option"), { value: "不激活" }));
  otherHost.querySelector = (s) =>
    s.includes("negativeEffect") ? otherNegative : s.includes("skillMultiplier") ? otherMultiplier : otherActive;
  const otherCard = { querySelector: () => otherHost, dispatchEvent() {}, specialSources: {} };
  cards.push(otherCard);
  context.window.ContractLibrary.attach(otherCard, { selectedContract: data.at(-1) });
  const otherState = otherHost.children[1].children[1];
  otherState.checked = true;
  otherState.onchange();
  assert.equal(active.value, "不激活");
  assert.equal(state.checked, false);
  assert.equal(otherActive.value, "饮魂者-技");
  state.checked = true;
  state.onchange();
  assert.equal(otherState.checked, false);
  assert.equal(otherActive.value, "不激活");
  fields.baseBonus.value = "32";
  fields.level.value = "4";
  fields.level.onchange();
  fields.name.value = "更新契约";
  await nodes.find((n) => n.tag === "form").onsubmit({ preventDefault() {} });
  assert.equal(card.selectedContract.baseBonus, 32);
  assert.equal(card.specialSources.selectedContract.name, "更新契约");
  assert.equal(Number(multiplier.value), 4);
  assert.equal(active.value, "饮魂者-技");
  assert(card.refreshes > 0);
  nodes.find((n) => n.textContent === "删除契约").onclick();
  await new Promise((r) => setImmediate(r));
  assert.equal(card.selectedContract, null);
  assert.equal(card.specialSources.selectedContract, null);
  assert.equal(active.value, "不激活");
  wear.value = data.find((i) => i.category === "constitution").id;
  wear.onchange();
  assert.equal(card.specialSources.selectedContract.category, "constitution");
  assert.equal(active.options.length, 2);
  assert.equal(state.disabled, false);
  assert.equal(active.value, "不激活");
  state.checked = true;
  state.onchange();
  assert.equal(active.value, card.selectedContract.archetype);
  console.log(
    "PASS: contract library initializes, saves level/category/bonus, and role wear selection supplies activation, negative effects and upgraded coefficient",
  );
})();
