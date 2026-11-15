"use strict";
(() => {
  const defaults = [
    "strength", "magic", "technique", "speed", "constitution", "weaponPower",
    "hitRate", "physicalDamage", "magicDamage", "dotDamage", "criticalMultiplier",
  ];
  const el = (tag, text) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (text, action) => {
    const node = el("button", text);
    node.type = "button";
    node.onclick = action;
    return node;
  };

  document.querySelector("#open-people-export").onclick = () => {
    document.querySelector("#other-features").open = false;
    const panel = window.getPartyPanelsForExport();
    if (!panel) return;
    if (!panel.people.length) {
      window.showToast("请先开启至少一名角色的参战开关。");
      return;
    }
    showPicker(panel);
  };

  function showPicker({ people, attributes }) {
    const dialog = el("dialog");
    dialog.className = "battle-record-export";
    dialog.setAttribute("aria-label", "导出人物信息");
    const heading = el("div");
    heading.className = "dialog-head";
    const close = button("×", () => dialog.close());
    close.setAttribute("aria-label", "关闭导出人物信息");
    heading.append(el("h2", "导出人物信息"), close);

    const priority = new Map(defaults.map((key, index) => [key, index]));
    const ordered = [...attributes].sort(([a], [b]) =>
      (priority.get(a) ?? defaults.length) - (priority.get(b) ?? defaults.length),
    );
    const fields = el("fieldset");
    fields.className = "people-export-fields";
    fields.append(el("legend", "导出属性"));
    const columns = ordered.map(([key, label]) => {
      const percent = label.endsWith(" %");
      const title = percent ? label.slice(0, -2) : label;
      const row = el("label");
      const input = el("input");
      input.type = "checkbox";
      input.checked = priority.has(key);
      row.append(input, el("span", title));
      fields.append(row);
      return { key, title, percent, input };
    });
    const download = button("导出 XLSX", () => {
      const selected = columns.filter(({ input }) => input.checked);
      if (!selected.length) return;
      try {
        window.BatchResultXlsx.downloadPeople(
          ["角色", ...selected.map(({ title }) => title)],
          people.map(({ name, stats }) => [name, ...selected.map(({ key }) => stats[key] ?? null)]),
          selected.flatMap(({ percent }, index) => percent ? [index + 1] : []),
        );
      } catch (error) {
        window.showToast("导出失败：" + error.message);
      }
    });
    download.className = "primary";
    for (const { input } of columns) input.onchange = () => {
      download.disabled = !columns.some((column) => column.input.checked);
    };
    dialog.append(heading, el("p", "导出当前 " + people.length + " 名参战角色的开战前面板。"), fields, download);
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();
  }
})();
