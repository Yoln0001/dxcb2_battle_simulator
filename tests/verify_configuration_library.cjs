const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert"),
  path = require("path");
const nodes = [];
class Node {
  constructor(tag, text = "") {
    this.tag = tag;
    this.textContent = text;
    this.value = "";
    this.children = [];
    this.handlers = {};
    nodes.push(this);
  }
  append(...n) {
    this.children.push(...n);
  }
  replaceChildren(...n) {
    this.children = n;
  }
  setAttribute(k, v) {
    this[k] = v;
  }
  addEventListener(k, fn) {
    this.handlers[k] = fn;
  }
  showModal() {
    this.open = true;
  }
  close() {
    this.open = false;
  }
  click() {
    this.handlers.click?.();
  }
}
const open = new Node("button"),
  state = new Node("span"),
  body = new Node("body");
const alerts = [];
let nameRequest;
let library = {
    configurations: [],
    activeId: "",
    libraries: [
      {
        id: "default_regular",
        name: "默认常规配置库",
        configurationType: "regular",
        default: true,
      },
      {
        id: "default_special",
        name: "默认特殊配置库",
        configurationType: "special",
        default: true,
      },
    ],
  },
  applied = null,
  current = { schemaVersion: 1, characters: [{ magic: 42 }] },
  seq = 0;
const ctx = {
  document: {
    body,
    createElement: (t) => new Node(t),
    querySelector: (s) => (s === "#save-state" ? state : open),
  },
  window: {
    PlayerLibraries: {
      nameDialog: (title, value, description, save) => {
        nameRequest = { title, value, save };
      },
    },
    showToast: (m) => alerts.push(m),
    getTeamConfiguration: () => {
      throw Error("Saving must not use battle validation");
    },
    getTeamConfigurationForSave: () => current,
    newTeamConfiguration: (configurationType) => ({
      schemaVersion: 1,
      configurationType,
      characters: [{ magic: 0 }],
    }),
    normalizeTeamConfiguration: (c) => structuredClone(c),
    applyTeamConfiguration: (c) => {
      applied = structuredClone(c);
      current = structuredClone(c);
    },
  },
  localStorage: { getItem: () => null },
  structuredClone,
  confirm: () => true,
  Blob,
  URL: { createObjectURL: () => "", revokeObjectURL() {} },
  setTimeout,
  console,
  fetch: async (url, opt) => {
    let value;
    if (url.includes("/libraries")) {
      const p = opt.body ? JSON.parse(opt.body) : {};
      const id = url.split("/").at(-1);
      if (opt.method === "POST") {
        const lib = {
          id: "l" + ++seq,
          name: p.name,
          configurationType: p.configurationType,
          default: false,
        };
        library.libraries.push(lib);
        if (p.copy)
          for (const item of [...library.configurations])
            if (item.libraryId === p.copyFrom)
              library.configurations.push({
                ...structuredClone(item),
                id: "c" + ++seq,
                libraryId: lib.id,
              });
        value = { ...library, library: lib };
      } else if (opt.method === "PUT") {
        const lib = library.libraries.find((l) => l.id === id);
        lib.name = p.name;
        value = library;
      } else {
        library.libraries = library.libraries.filter((l) => l.id !== id);
        library.configurations = library.configurations.filter((i) => i.libraryId !== id);
        value = library;
      }
    } else if (opt.method === "GET") value = library;
    else if (opt.method === "DELETE") {
      const id = url.split("/").at(-1);
      library.configurations = library.configurations.filter((x) => x.id !== id);
      if (library.activeId === id) library.activeId = "";
      library.initialized = true;
      value = library;
    } else {
      const p = JSON.parse(opt.body);
      if (url.endsWith("/name")) {
        const item = library.configurations.find((x) => x.id === url.split("/").at(-2));
        item.name = p.name;
        value = { ...library, item };
      } else if (url.endsWith("/activate")) {
        library.activeId = url.split("/").at(-2);
        value = { item: library.configurations.find((x) => x.id === library.activeId) };
      } else {
        let item =
          opt.method === "PUT"
            ? library.configurations.find((x) => x.id === url.split("/").at(-1))
            : null;
        if (!item) {
          item = { id: "c" + ++seq };
          library.configurations.push(item);
        }
        Object.assign(item, {
          name: p.name,
          configuration: structuredClone(p.configuration),
          libraryId: p.libraryId,
        });
        if (p.activate !== false) library.activeId = item.id;
        value = { ...library, item };
      }
    }
    return { ok: true, json: async () => structuredClone(value) };
  },
};
vm.createContext(ctx);
vm.runInContext(
  fs.readFileSync(path.join(__dirname, "../frontend/js/configurations/library.js"), "utf8"),
  ctx,
);
const wait = () => new Promise((r) => setTimeout(r, 15));
const button = (t) => nodes.find((n) => n.tag === "button" && n.textContent === t);
const select = () => nodes.find((n) => n.tag === "select");
const name = () => nodes.find((n) => n["aria-label"] === "配置名称");
(async () => {
  await wait();
  const auto = await ctx.window.ConfigurationLibrary.autoSave(current);
  assert.equal(auto.name, "自动保存的常规配置");
  assert.equal(library.activeId, auto.id);
  assert(!nodes.find((n) => n.id === "configuration-library").open);
  state.textContent = "有未保存的修改";
  const again = await ctx.window.ConfigurationLibrary.autoSave(current, () => false);
  assert.equal(again.id, auto.id);
  assert.equal(library.configurations.length, 1);
  assert.equal(state.textContent, "有未保存的修改");
  await open.handlers.click();
  await button("删除配置").handlers.click();
  nodes.find((n) => n.id === "configuration-library").close();
  seq = 0;
  await ctx.window.ConfigurationLibrary.save(current);
  await wait();
  name().value = "队伍A";
  button("保存当前配置").click();
  await wait();
  assert.equal(library.configurations.length, 1);
  assert.equal(library.configurations[0].configuration.characters[0].magic, 42);
  const beforeRename = JSON.stringify(library.configurations[0].configuration);
  const getConfig = ctx.window.getTeamConfiguration;
  ctx.window.getTeamConfiguration = () => {
    throw Error("rename must not validate the current team");
  };
  name().value = "新名称";
  name().handlers.input();
  assert(button("保存配置名称"));
  button("保存配置名称").click();
  await wait();
  assert.equal(library.configurations.length, 1);
  assert.equal(library.configurations[0].name, "新名称");
  assert.equal(JSON.stringify(library.configurations[0].configuration), beforeRename);
  assert(alerts.at(-1).includes("名称已保存"));
  ctx.window.getTeamConfiguration = getConfig;
  button("复制配置").click();
  await wait();
  assert.equal(library.configurations.length, 2);
  assert.equal(applied.characters[0].magic, 42);
  current.characters[0].magic = 99;
  ctx.window.ConfigurationLibrary.save(current);
  await wait();
  assert.equal(library.configurations[0].configuration.characters[0].magic, 42);
  assert.equal(library.configurations[1].configuration.characters[0].magic, 99);
  button("新增配置").click();
  await wait();
  assert.equal(applied.characters[0].magic, 0);
  assert.equal(library.configurations.length, 3);
  const file = nodes.find((n) => n.type === "file");
  file.files = [
    {
      name: "备份.json",
      size: 100,
      text: async () =>
        JSON.stringify({
          name: "备份",
          configuration: { schemaVersion: 1, characters: [{ magic: 7 }] },
        }),
    },
  ];
  file.handlers.change();
  await wait();
  assert.equal(library.configurations.length, 4);
  assert.equal(library.activeId, "c3");
  assert.equal(applied.characters[0].magic, 0);
  button("加载配置").click();
  await wait();
  assert.equal(applied.characters[0].magic, 7);
  assert.equal(library.activeId, "c4");
  ctx.confirm = () => false;
  button("删除配置").click();
  await wait();
  assert.equal(library.configurations.length, 4);
  ctx.confirm = () => true;
  button("删除配置").click();
  await wait();
  assert.equal(library.configurations.length, 3);
  assert.equal(library.activeId, "");
  assert.equal(applied.characters[0].magic, 7);
  ctx.window.ConfigurationLibrary.save(current);
  await wait();
  name().value = "重新保存";
  button("保存当前配置").click();
  await wait();
  assert.equal(library.configurations.length, 4);
  const category = nodes.find((n) => n["aria-label"] === "配置库分类"),
    sets = nodes.find((n) => n["aria-label"] === "选择配置库");
  category.value = "special";
  category.handlers.change();
  assert.equal(sets.children.length, 1);
  assert.equal(sets.children[0].value, "default_special");
  button("＋ 新建库").click();
  await nameRequest.save("攻略队伍");
  assert.equal(sets.children.length, 2);
  const specialLibrary = sets.value;
  button("新增配置").click();
  await wait();
  assert.equal(library.configurations.at(-1).libraryId, specialLibrary);
  assert.equal(library.configurations.at(-1).configuration.configurationType, "special");
  button("重命名库").click();
  await nameRequest.save("高难攻略");
  assert.equal(library.libraries.find((l) => l.id === specialLibrary).name, "高难攻略");
  button("复制当前库").click();
  await nameRequest.save("攻略备份");
  assert.notEqual(sets.value, specialLibrary);
  assert.equal(library.configurations.filter((i) => i.libraryId === sets.value).length, 1);
  category.value = "regular";
  category.handlers.change();
  assert.equal(sets.children.length, 1);
  assert.equal(sets.value, "default_regular");
  assert.equal(button("删除库").disabled, true);
  console.log(
    "PASS: configuration dialog save, new, independent copy, import without replacement and explicit load",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
