const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert");
const source = fs.readFileSync("frontend/js/app.js", "utf8");
const start = source.indexOf("function getForSave()"),
  end = source.indexOf("function getValid()", start);
let saved = { characters: [{ specialSources: { selectedPerson: null } }] },
  failure = false;
const ctx = {
  configurationLoading: false,
  collect: () => saved,
  normalize: (data) => {
    if (failure) throw Error("数值无效");
    return data;
  },
  toast: (message) => (ctx.message = message),
};
vm.createContext(ctx);
vm.runInContext(source.slice(start, end), ctx);
assert.strictEqual(ctx.getForSave(), saved);
failure = true;
assert.equal(ctx.getForSave(), null);
assert.equal(ctx.message, "数值无效");
assert(source.includes("const data = getForSave();"));
assert(source.includes("if (data) window.ConfigurationLibrary?.save(data);"));
assert(source.includes("window.getTeamConfiguration = () =>"));
const prepare = source.slice(source.indexOf("function simulationRoster("), source.indexOf("window.getTeamConfigurationForSave"));
(async () => {
  const reserve = { enabled: false, name: "备选" };
  const config = { characters: [{ enabled: true }, reserve, reserve, reserve, reserve] };
  const warnings = [];
  const ctx = {
    window: { ConfigurationLibrary: {
      currentName: () => "当前阵容",
      autoSave: async (data, stillCurrent) => {
        assert.equal(data.characters.length, 5);
        assert(stillCurrent());
        return { name: "已保存阵容" };
      },
    } },
    getValid: () => config,
    collect: () => config,
    normalize: (value) => value,
    configurationLoading: false,
    blank: () => ({}),
    toast: (message) => warnings.push(message),
  };
  vm.runInNewContext(prepare, ctx);
  const ready = await ctx.window.prepareTeamSimulation();
  assert.equal(ready.configurationName, "已保存阵容");
  assert.equal(ready.config.characters.length, 4);
  assert.equal(ready.config.characters[1].name, undefined);
  ctx.window.ConfigurationLibrary.autoSave = async () => { throw Error("断开连接"); };
  const fallback = await ctx.window.prepareTeamSimulation();
  assert.equal(fallback.config.characters.length, 4);
  assert(warnings[0].includes("自动保存失败"));
  ctx.getValid = () => null;
  assert.equal(await ctx.window.prepareTeamSimulation(), null);
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
assert(source.includes("data.characters.filter((c) => c.enabled)"));
assert(source.includes("window.getTeamConfigurationForSave = getForSave;"));
assert(fs.readFileSync("frontend/index.html", "utf8").includes("formnovalidate>保存配置"));
console.log("PASS: draft save bypasses battle completeness checks and retains numeric validation");
