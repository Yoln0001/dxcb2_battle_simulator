const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert"),
  crypto = require("crypto"),
  path = require("path");
const root = path.resolve(__dirname, ".."),
  nodes = [];
class Node {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.handlers = {};
    this.value = "";
    this.attributes = {};
    this.classList = { toggle() {}, add() {} };
    nodes.push(this);
  }
  contains(target) {
    return this === target || this.children.some((child) => child.contains(target));
  }
  querySelectorAll(selector) {
    const all = this.children.flatMap((c) => [c, ...c.querySelectorAll("*")]);
    return selector === "*" ? all : all.filter((n) => n.className === selector.slice(1));
  }
  prepend(...items) {
    this.children.unshift(...items);
  }
  get options() {
    return this.children;
  }
  after() {}
  append(...items) {
    this.children.push(...items);
  }
  replaceChildren(...items) {
    this.children = items;
  }
  setAttribute(k, v) {
    this.attributes[k] = v;
  }
  addEventListener(k, fn) {
    (this.handlers[k] ??= []).push(fn);
  }
  reportValidity() {
    return true;
  }
  showModal() {}
  close() {}
  click() {
    for (const fn of this.handlers.click || []) fn();
  }
}
const open = new Node("button"),
  storage = {
    "dungeon2-skill-library-v1": JSON.stringify({
      skills: [
        { id: "ice", name: "冰锥", damageType: "magic", job: "寒霜法师" },
        { id: "heal", name: "静气凝神", damageType: "none", job: "寒霜法师" },
        { id: "other", name: "其他", job: "夜魇" },
      ],
    }),
  };
storage["dungeon2-equipment-library-v1"] = JSON.stringify({
  equipment: [
    {
      id: "staff",
      name: "世界树之杖",
      triggerEnabled: true,
      triggerEffects: [
        { name: "魔力增幅", triggerType: "magic", effect: { kind: "amplify" } },
        { name: "回复增幅", triggerType: "none", effect: { kind: "amplify" } },
        { name: "物理增幅", triggerType: "physical", effect: { kind: "amplify" } },
      ],
    },
  ],
});
let published;
const alerts = [];
const context = {
  document: {
    body: new Node("body"),
    createElement: (t) => new Node(t),
    querySelector: () => open,
  },
  location: { protocol: "file:" },
  SkillModel: require(root + "/frontend/js/skills/model.js"),
  window: {
    showToast: (message) => alerts.push(message),
    onSkillGroupLibraryChange: (g) => (published = g),
  },
  localStorage: { getItem: (k) => storage[k] || null, setItem: (k, v) => (storage[k] = v) },
  crypto,
  structuredClone,
  confirm: () => true,
  console,
};

context.window.getSkillGroupContext = () => ({
  configuration: {
    characters: [{ enabled: true, skillGroup: "legacy", equipment: { weapon: "chosen" }, contract: "月之宗主" }],
  },
  equipment: [
    { id: "chosen", triggerEnabled: true, triggerEffects: [
      { name: "当前装备增益", effect: { kind: "buff" } },
    ] },
    { id: "unused", triggerEnabled: true, triggerEffects: [
      { name: "未装备的无关增益", effect: { kind: "buff" } },
    ] },
  ],
});
context.location.protocol = "http:";
const defs = JSON.parse(storage["dungeon2-skill-library-v1"]).skills;
defs.find((s) => s.id === "heal").effect = { kind: "buff", type: "regeneration" };
defs.find((s) => s.id === "heal").healingRecipient = "self";
let savedGroups = [{
  schemaVersion: 2, id: "legacy", name: "图52圣者专用", job: "寒霜法师",
  scope: { kind: "boss", libraryId: "map52", libraryName: "图52", bossId: "phantom", bossName: "圣者的幻影" },
  entry: "opening", selfBuff: [], opening: [],
  subgroups: [{
    id: "sub", nextGroup: "sub", conditionsEnabled: true,
    skills: [{
      id: "opening", skillId: "ice", next: "",
      decision: {
        cases: [{
          kind: "memberStatus", threshold: 20, skillId: "heal", targetSelection: "matchedMember",
          includeSelf: true, recognitionDelay: 0.3, operationDelay: 0.5,
          requiredDebuff: { type: "lifeLoss", skillId: "extract", skillName: "生命萃取" },
          absentBuff: { type: "regeneration", skillId: "heal", skillName: "静气凝神" },
        }],
        elseSkillId: "ice",
      },
    }],
  }],
}];
context.fetch = async (url, options) => {
  let value;
  if (url === "/api/library-sets/bosses") value = { libraries: [{ id: "map52", name: "图52" }] };
  else if (url.startsWith("/api/bosses"))
    value = {
      bosses: url.includes("map52")
        ? [
            {
              id: "phantom",
              name: "圣者的幻影",
              skillGroup: {
                skills: [
                  { id: "extract", name: "生命萃取", effect: { kind: "debuff", type: "lifeLoss" } },
                ],
              },
            },
          ]
        : [],
    };
  else if (url === "/api/skills") value = { skills: defs };
  else if (url === "/api/equipment") value = JSON.parse(storage["dungeon2-equipment-library-v1"]);
  else if (options.method === "POST" || options.method === "PUT") {
    const g = JSON.parse(options.body);
    savedGroups = [g];
    value = { groups: savedGroups, item: g };
  } else value = { groups: savedGroups };
  return { ok: true, json: async () => structuredClone(value) };
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(root + "/frontend/js/skill-groups/editor.js", "utf8"), context);
(async () => {
  await new Promise((r) => setTimeout(r, 10));
  const byLabel = (label) => nodes.filter((n) => n.attributes["aria-label"] === label).at(-1);
  const change = async (n, value) => {
    n.value = value;
    for (const fn of n.handlers.change || []) await fn();
  };
  assert.equal(byLabel("技能适用范围").value, "general");
  await change(byLabel("筛选技能组职业大类"), "法师");
  await change(byLabel("筛选技能组转职"), "寒霜法师");
  await change(byLabel("已保存的技能组"), "legacy");
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(byLabel("子技能组1条件1类型"), undefined);
  assert.equal(byLabel("子技能组1条件1判断1的对象").value, "anyMember");
  assert.deepEqual(
    byLabel("子技能组1条件1判断1的对象").options.filter((item) => !item.disabled).map((item) => item.value),
    ["boss", "self", "anyMember", "position"],
  );
  assert(byLabel("子技能组1条件1判断1的范围匹配").options.some((item) => item.value === "all"));
  assert.equal(byLabel("子技能组1条件1判断1的状态名称").value, "生命萃取");
  const metric = byLabel("子技能组1条件1判断2的状态指标");
  const comparison = byLabel("子技能组1条件1判断2的比较方式");
  const value = byLabel("子技能组1条件1判断2的比较值");
  const comparisonField = nodes.find((n) => n.children.includes(comparison));
  const valueField = nodes.find((n) => n.children.includes(value));
  assert.equal(metric.value, "absent");
  assert.equal(comparisonField.hidden, true);
  assert.equal(valueField.hidden, true);
  assert.deepEqual(comparison.options.map((o) => o.value), ["lt", "lte", "eq", "gte", "gt", "ne"]);
  await change(metric, "layers");
  assert.equal(comparisonField.hidden, false);
  assert.equal(valueField.hidden, false);
  assert.equal(value.step, "1");
  await change(metric, "remaining");
  assert.equal(value.step, "0.1");
  assert.equal(valueField.children[0].textContent, "剩余时间（秒）");
  await change(metric, "exists");
  assert.equal(comparisonField.hidden, true);
  assert.equal(valueField.hidden, true);
  await change(metric, "absent");
  assert.equal(byLabel("子技能组1条件1技能释放对象").disabled, false);
  assert.equal(byLabel("子技能组1条件1技能释放对象").value, "matchedMember");
  byLabel("子技能组1条件1状态识别延迟").value = "0.3";
  byLabel("子技能组1条件1操作耗时").value = "0.5";
  assert(!context.document.body.querySelectorAll("*").some((node) =>
    node.attributes["aria-label"] === "子技能组1结束后跳转到",
  ));
  const jump = byLabel("子技能组1条件1释放后跳转");
  jump.value = jump.options[1].value;
  const failureJump = byLabel("子技能组1未触发指定特效时跳转到");
  assert(failureJump);
  failureJump.value = failureJump.options[1].value;
  const form = nodes.find((n) => n.tag === "form");
  await form.handlers.submit[0]({ preventDefault() {} });
  assert.equal(savedGroups.length, 1, alerts.join(";"));
  const g = savedGroups[0],
    c = g.subgroups[0].skills[0].decision.cases[0];
  assert.equal(g.scope.kind, "boss");
  assert.equal(g.scope.libraryId, "map52");
  assert.equal(g.scope.bossId, "phantom");
  assert.equal(g.scope.bossName, "圣者的幻影");
  assert.equal(c.recognitionDelay, 0.3);
  assert.equal(c.operationDelay, 0.5);
  assert.equal(byLabel("子技能组1条件1状态识别延迟").value, 0.3);
  assert.equal(byLabel("子技能组1条件1操作耗时").value, 0.5);
  assert.equal(c.kind, "statusChecks");
  assert.equal(c.sameMember, true);
  assert.equal(c.logic, "all");
  assert.equal(c.checks[0].source.type, "lifeLoss");
  assert.equal(c.checks[1].source.skillId, "heal");
  assert.equal(c.checks[1].metric, "layers");
  assert.equal(c.checks[1].comparison, "absent");
  assert.equal(byLabel("子技能组1条件1判断2的状态指标").value, "absent");
  assert.equal(c.targetSelection, "matchedMember");
  assert.equal(g.subgroups[0].nextGroup, g.subgroups[0].id);
  assert.equal(byLabel("适用Boss").value, "phantom");
  assert.equal(byLabel("子技能组1条件1技能释放对象").value, "matchedMember");
  assert(byLabel("已保存的技能组").options.some((o) => o.textContent.includes("圣者的幻影专用")));
  const candidates = nodes.filter((node) => node.tag === "datalist").at(-1).children.map((node) => node.value);
  assert(candidates.includes("当前装备增益"));
  assert(candidates.includes("月之宗主回春"));
  assert(candidates.includes("生命萃取"));
  assert(!candidates.includes("未装备的无关增益"));
  assert(!candidates.includes("灼烧"));
  await change(byLabel("子技能组1条件1判断2的状态指标"), "sourceLayers");
  byLabel("子技能组1条件1判断2的施加者增益名称").value = "当前装备增益";
  byLabel("子技能组1条件1判断2的比较值").value = "2";
  await form.handlers.submit[0]({ preventDefault() {} });
  const sourceCheck = savedGroups[0].subgroups[0].skills[0].decision.cases[0].checks[1];
  assert.equal(sourceCheck.metric, "sourceLayers");
  assert.equal(sourceCheck.sourceState, "当前装备增益");
  assert.equal(byLabel("子技能组1条件1判断2的施加者增益名称").value, "当前装备增益");
  await change(byLabel("子技能组1条件1是否需要触发装备特效"), "yes");
  const branchEffect = byLabel("子技能组1条件1跳转装备特效");
  branchEffect.value = branchEffect.options.find((item) => item.textContent.includes("回复增幅")).value;
  await form.handlers.submit[0]({ preventDefault() {} });
  const procCase = savedGroups[0].subgroups[0].skills[0].decision.cases[0];
  assert.equal(procCase.jumpCondition.effectName, "回复增幅");
  assert.equal(savedGroups[0].subgroups[0].skills[0].jumpCondition, null);
  assert.equal(savedGroups[0].subgroups[0].skills[0].decision.elseJumpCondition, null);
  assert.equal(byLabel("子技能组1条件1是否需要触发装备特效").value, "yes");
  assert.equal(byLabel("子技能组1else是否需要触发装备特效").value, "no");
  console.log(
    "PASS: scenario selection, Boss-derived effects, same-member condition, targeted heal and save/reload",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
