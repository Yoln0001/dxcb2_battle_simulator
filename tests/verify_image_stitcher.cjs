const fs = require("fs"), vm = require("vm"), assert = require("assert");
const nodes = [], revoked = [], draws = [], fills = [], messages = [];
class Node {
  constructor(tag) {
    this.tag = tag; this.children = []; this.handlers = {};
    this.style = {}; this.clientWidth = 800; this.clientHeight = 500;
    this.classes = new Set();
    this.classList = {
      toggle: (key, value) => value ? this.classes.add(key) : this.classes.delete(key),
      add: (key) => this.classes.add(key), remove: (key) => this.classes.delete(key),
    };
    nodes.push(this);
  }
  append(...children) { children.forEach((node) => { node.parent = this; this.children.push(node); }); }
  get lastChild() { return this.children.at(-1); }
  get options() { return this.children; }
  setAttribute(key, value) { this[key] = value; }
  addEventListener(key, handler) { (this.handlers[key] ||= []).push(handler); }
  removeEventListener(key, handler) { this.handlers[key] = (this.handlers[key] || []).filter((fn) => fn !== handler); }
  fire(key, values = {}) {
    const event = { target: this, button: 0, pointerId: 1, preventDefault() {}, ...values };
    for (const handler of [...(this.handlers[key] || [])]) handler(event);
  }
  setPointerCapture() {}
  showModal() { this.open = true; }
  close() { this.open = false; }
  click() {}
  remove() { this.parent.children = this.parent.children.filter((node) => node !== this); }
  contains(node) { return node === this || this.children.some((child) => child.contains(node)); }
  getContext() { return {
    drawImage: (...args) => draws.push(args), fillRect: (...args) => fills.push(args),
  }; }
}
class Picture extends Node {
  constructor() { super("img"); }
  set src(value) {
    this.source = value;
    const file = files.get(value);
    this.naturalWidth = file.width; this.naturalHeight = file.height;
    queueMicrotask(() => file.bad ? this.onerror() : this.onload());
  }
}
const files = new Map(), body = new Node("body"), open = new Node("button"), menu = {};
let number = 0, downloaded, fail = false;
const context = {
  document: { body, createElement: (tag) => new Node(tag),
    querySelector: (selector) => selector === "#open-image-stitcher" ? open : menu },
  Image: Picture,
  URL: { createObjectURL: (file) => { const url = "blob:" + number++; files.set(url, file); return url; },
    revokeObjectURL: (url) => revoked.push(url) },
  window: { showToast: (value) => messages.push(value), BatchResultExport: {
    downloadCanvas: async (canvas, name) => { if (fail) throw Error("test"); downloaded = { canvas, name }; },
  }},
};
vm.createContext(context);
vm.runInContext(fs.readFileSync("frontend/js/ui/image-stitcher.js", "utf8"), context);
const byText = (text) => nodes.find((node) => node.textContent === text);
const byLabel = (label) => nodes.find((node) => node["aria-label"] === label);
const picker = nodes.find((node) => node.type === "file");
const active = () => nodes.find((node) => node.className === "image-stitcher-board").children;
const png = byText("导出 PNG");
(async () => {
  assert(png.disabled);
  open.onclick();
  assert(byLabel("图片拼接").open);
  picker.files = [
    { type: "image/png", name: "a.png", width: 400, height: 200 },
    { type: "image/png", name: "b.png", width: 200, height: 100 },
  ];
  await picker.onchange();
  assert.equal(active().length, 2);
  assert(!png.disabled);
  await png.onclick();
  assert.equal(downloaded.name, "图片拼接.png");
  assert.equal(downloaded.canvas.width, 400);
  assert.equal(downloaded.canvas.height, 320);
  // Actual movement is independent of preview scale.
  const second = active()[1], zoom = byLabel("预览缩放");
  zoom.value = "50"; zoom.onchange();
  second.fire("pointerdown", { clientX: 0, clientY: 0 });
  second.fire("pointermove", { clientX: 180, clientY: -110 });
  second.fire("pointerup");
  draws.length = 0;
  await png.onclick();
  assert.equal(downloaded.canvas.width, 600);
  assert.equal(downloaded.canvas.height, 200);
  assert.deepEqual(draws[1].slice(1), [400, 0, 200, 100]);
  // Numeric resize and handle resize retain aspect ratio.
  const size = byLabel("所选图片尺寸百分比");
  size.value = "50"; size.onchange();
  assert.equal(second.style.width, "100px");
  second.fire("pointerdown", { target: second.children[1], clientX: 0, clientY: 0 });
  second.fire("pointermove", { clientX: 50, clientY: 25 });
  second.fire("pointerup");
  assert.equal(second.style.width, "200px");
  assert.equal(second.style.height, "100px");
  byText("下移一层").onclick();
  draws.length = 0;
  await png.onclick();
  assert.equal(draws[0][0].alt, "b.png");
  byText("上移一层").onclick();
  byText("纵向排列").onclick();
  await png.onclick();
  assert.equal(downloaded.canvas.height, 300);
  byText("横向排列").onclick();
  await png.onclick();
  assert.equal(downloaded.canvas.width, 600);
  const transparent = nodes.find((node) => node.type === "checkbox");
  transparent.checked = true; transparent.onchange();
  fills.length = 0;
  await png.onclick();
  assert.equal(fills.length, 0);
  // The background is not part of the output dimensions.
  byText("删除所选").onclick();
  assert.equal(active().length, 1);
  assert.equal(revoked.length, 1);
  const remaining = active()[0];
  zoom.value = "100"; zoom.onchange();
  remaining.fire("pointerdown", { clientX: 0, clientY: 0 });
  remaining.fire("pointermove", { clientX: 120, clientY: 100 });
  remaining.fire("pointerup");
  await png.onclick();
  assert.equal(downloaded.canvas.width, 400);
  assert.equal(downloaded.canvas.height, 200);
  fail = true;
  await png.onclick();
  assert(messages.at(-1).includes("test"));
  assert(!png.disabled);
  fail = false;
  picker.files = [{ type: "image/png", name: "bad.png", bad: true }];
  await picker.onchange();
  assert(messages.at(-1).includes("无法读取"));
  assert.equal(active().length, 1);
  byText("清空图片").onclick();
  assert.equal(active().length, 0);
  assert(png.disabled);
  assert.equal(revoked.length, 3);
  console.log("PASS: multiple imports, drag under zoom, aspect resize, layers, arrangements, cropping, transparency, delete, clear and failure recovery");
})().catch((error) => { console.error(error); process.exitCode = 1; });
