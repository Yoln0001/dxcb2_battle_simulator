const fs = require("fs"),
  vm = require("vm"),
  assert = require("assert"),
  path = require("path"),
  os = require("os");
let clicked = false,
  revoked = false,
  downloaded;
const context = {
  window: {},
  TextEncoder,
  Blob,
  document: {
    body: { append() {} },
    createElement() {
      return {
        click() {
          assert(this.download.endsWith(".xlsx"));
          clicked = true;
        },
        remove() {},
      };
    },
  },
  URL: {
    createObjectURL: (blob) => {
      downloaded = blob;
      return "blob:test";
    },
    revokeObjectURL: () => {
      revoked = true;
    },
  },
  setTimeout: (fn) => fn(),
};
vm.createContext(context);
vm.runInContext(
  fs.readFileSync(path.resolve(__dirname, "../frontend/js/battle/result-xlsx.js"), "utf8"),
  context,
);
const config = {
  target: { name: "圣者<&幻影" },
  characters: Array.from({ length: 4 }, () => ({
    stats: {
      strength: 204.7,
      magic: 10753.4,
      technique: 6933.8,
      speed: 1318.6,
      constitution: 3962.2,
      armor: 518.75,
      resistance: 582.125,
      weaponPower: 1793.25,
      hitRate: 54.3456,
      physicalDamage: 27.0,
      magicDamage: 21.2,
      criticalMultiplier: 17.4,
    },
  })),
};
const result = {
  seed: 123,
  boss_attacks: true,
  total_battles: 1000,
  passed_battles: 123,
  pass_rate: 12.3,
  all_alive_battles: 456,
  all_alive_rate: 45.6,
  failure_breakdown: { timeout: 500, timed_wipe: 456, early_defeat: 377 },
  expected_damage: 10000000.7,
  characters: Array.from({ length: 4 }, (_, i) => ({
    index: i + 1,
    survival_rate: 70,
    survived_battles: 700,
    job: i === 3 ? "=角色" : "灵魂贤者",
    enabled: i !== 3,
    expected_damage: 1000000.67,
  })),
};
(async () => {
  const blob = context.window.BatchResultXlsx.build(result, config);
  assert(blob.type.includes("spreadsheetml"));
  const bytes = Buffer.from(await blob.arrayBuffer());
  assert.equal(bytes.readUInt32LE(), 0x04034b50);
  assert(bytes.includes(Buffer.from("角色存活率")));
  assert(bytes.includes(Buffer.from("角色存活场次")));
  for (const label of ["到时未击败（伤害不足）", "其中被 Boss 全体定时击杀", "提前团灭"])
    assert(bytes.includes(Buffer.from(label)));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "battle-xlsx-test-"));
  fs.writeFileSync(path.join(dir, "boss.xlsx"), bytes);
  fs.writeFileSync(
    path.join(dir, "normal.xlsx"),
    Buffer.from(
      await context.window.BatchResultXlsx.build(
        { ...result, boss_attacks: false },
        config,
      ).arrayBuffer(),
    ),
  );
  await context.window.BatchResultXlsx.download(result, config);
  assert(clicked && revoked);
  context.window.BatchResultXlsx.downloadPeople(
    [
      { name: "血法师", stats: { strength: 247, hitRate: 44.5, domainRing: "26魔火" } },
      { name: "寒霜法师", stats: { strength: 204, physicalDamage: 0 } },
    ],
    [
      { key: "strength", title: "力量", percent: false },
      { key: "hitRate", title: "命中", percent: true },
      { key: "physicalDamage", title: "物理伤害", percent: true },
      { key: "domainRing", title: "域之环", percent: false },
    ],
  );
  const people = Buffer.from(await downloaded.arrayBuffer());
  const xlsx = people.toString("utf8");
  assert.match(xlsx, /r="A1"[^>]*><is><t[^>]*>属性<\/t>/);
  assert.match(xlsx, /r="B1"[^>]*><is><t[^>]*>血法师<\/t>/);
  assert.match(xlsx, /r="C1"[^>]*><is><t[^>]*>寒霜法师<\/t>/);
  assert.match(xlsx, /r="A2"[^>]*><is><t[^>]*>力量<\/t>/);
  assert(xlsx.includes('<c r="B2" s="0"><v>247</v></c><c r="C2" s="0"><v>204</v></c>'));
  assert(xlsx.includes('<c r="B3" s="8"><v>0.445</v></c>'));
  assert(!xlsx.includes('r="C3"'));
  assert(xlsx.includes("域之环") && xlsx.includes("26魔火"));
  assert(xlsx.includes('numFmtId="169" formatCode="0.0%"'));
  assert(xlsx.includes('<c r="C4" s="8"><v>0</v></c>'));
  fs.writeFileSync(path.join(dir, "people.xlsx"), people);
  console.log(dir);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
