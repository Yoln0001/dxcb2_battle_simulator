"use strict";
(() => {
  const el = (tag, text) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    return n;
  };
  let items = [],
    loaded = false;
  const subscribers = new Set();
  const removedAttributes = new Set([
    "dodge",
    "ignoreArmor",
    "ignoreResistance",
    "abnormalBonus",
    "finalPhysicalDamage",
    "finalMagicDamage",
    "finalDotDamage",
    "finalHealingBonus",
    "unload",
    "load",
    "physicalBlock",
    "magicBlock",
  ]);
  const allLabels = () =>
    [
      ...fields,
      ...SpecialConfiguration.extras,
      ["adventureGoldBonus", "冒险金币收益 %", 0],
      ["adventureSoulBonus", "冒险魂收益 %", 0],
    ].map(([k, l, v]) => [
      k,
      k === "hitRate" ? "命中率 %" : k === "criticalMultiplier" ? "暴击伤害系数 %" : l,
      v,
    ]);
  const labels = () => allLabels().filter(([k]) => !removedAttributes.has(k));
  const labelFor = (k) => allLabels().find((x) => x[0] === k)?.[1] || k;
  async function request(path = "", method = "GET", body) {
    if (window.AppRequests) await window.AppRequests.ready;
    const library = window.PlayerLibraries?.current.trophies || "";
    const r = await (window.AppRequests?.fetch || fetch)(
      "/api/trophies" +
        path +
        (window.PlayerLibraries?.current.trophies
          ? "?library=" + encodeURIComponent(window.PlayerLibraries.current.trophies)
          : ""),
      {
        method,
        headers: body ? { "Content-Type": "application/json" } : {},
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
      },
    );
    const v = await r.json();
    if (!r.ok) throw Error(v.error || "战利品接口失败");
    if (library !== (window.PlayerLibraries?.current.trophies || "")) return v;
    items = v.trophies;
    loaded = true;
    for (const refresh of subscribers) refresh(true);
    return v;
  }
  const dialog = el("dialog");
  dialog.className = "configuration-dialog";
  dialog.id = "trophy-library";
  const heading = el("div");
  heading.className = "configuration-heading";
  heading.append(el("h2", "战利品库"));
  const close = el("button", "×");
  close.type = "button";
  close.onclick = () => dialog.close();
  heading.append(close);
  dialog.append(heading);
  const layout = el("div");
  layout.className = "trophy-layout";
  dialog.append(layout);
  const list = el("div"),
    form = el("form");
  layout.append(list, form);
  document.body.append(dialog);
  let selected = "",
    draft = { name: "", attributes: {} };
  const search = el("input");
  search.placeholder = "搜索战利品名称";
  search.setAttribute("aria-label", "搜索战利品名称");
  const filter = attributePicker("按属性筛选战利品", "全部属性");
  const results = el("div");
  results.className = "trophy-list-results";
  let pickersReady = false;
  let composing = false;
  search.addEventListener("compositionstart", () => {
    composing = true;
  });
  search.addEventListener("compositionend", () => {
    composing = false;
    updateVisibleItems();
  });
  search.oninput = () => {
    if (!composing) updateVisibleItems();
  };
  filter.onchange = updateVisibleItems;
  const sort = attributePicker("按战利品属性排序", "默认顺序", true);
  const direction = el("select");
  direction.setAttribute("aria-label", "战利品排序方向");
  for (const [value, label] of [
    ["desc", "从高到低"],
    ["asc", "从低到高"],
  ]) {
    const o = el("option", label);
    o.value = value;
    direction.append(o);
  }
  direction.value = "desc";
  function keys(value) {
    return String(value || "").split(",").filter(Boolean);
  }

  function attributePicker(label, placeholder, ordered = false) {
    const control = el("details");
    control.className = "trophy-attribute-picker";
    control.setAttribute("aria-label", label);
    const summary = el("summary", placeholder);
    const panel = el("div");
    panel.className = "trophy-attribute-options";
    const clear = el("button", "清空");
    clear.type = "button";
    panel.append(el("p", ordered ? "按勾选顺序排序，同值时比较下一项。" : "显示同时拥有所选属性的战利品。"), clear);
    control.append(summary, panel);
    const choices = new Map();
    let selected = [];

    function redraw() {
      selected = selected.filter((key) => choices.has(key));
      for (const [key, { input, title, caption }] of choices) {
        const position = selected.indexOf(key);
        input.checked = position >= 0;
        caption.textContent = ordered && input.checked ? (position + 1) + ". " + title : title;
      }
      const names = selected.map((key, index) => (ordered ? (index + 1) + ". " : "") + choices.get(key).title);
      summary.textContent = names.join("、") || placeholder;
      summary.title = summary.textContent;
      clear.disabled = !selected.length;
    }

    Object.defineProperty(control, "value", {
      get: () => selected.join(","),
      set: (value) => {
        selected = [...new Set(keys(value))];
        if (choices.size) redraw();
      },
    });
    const notify = () => {
      control.onchange?.();
      control.dispatchEvent(new Event("input"));
    };
    clear.onclick = () => {
      control.value = "";
      notify();
    };
    control.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && control.open) {
        event.preventDefault();
        event.stopPropagation();
        control.open = false;
        summary.focus();
      }
    });
    control.setChoices = (rows) => {
      for (const [key, label] of rows) {
        const title = label.replace(/ %$/, "");
        const row = el("label");
        const input = el("input");
        input.type = "checkbox";
        const caption = el("span", title);
        choices.set(key, { input, title, caption });
        row.append(input, caption);
        panel.append(row);
        input.onchange = (event) => {
          event?.stopPropagation();
          if (input.checked) selected.push(key);
          else selected = selected.filter((value) => value !== key);
          redraw();
          notify();
        };
      }
      redraw();
    };
    return control;
  }

  function filterAndSort(rows, { query, filter, sort, direction }) {
    const name = query.trim().toLocaleLowerCase();
    const filters = keys(filter);
    const priority = keys(sort);
    const result = rows.filter((item) =>
      item.name.toLocaleLowerCase().includes(name) &&
      filters.every((key) => key === "firstStrike"
        ? item.firstStrike === true
        : Object.hasOwn(item.attributes, key)),
    );
    const number = (item) => item.relicId ?? Number.MAX_SAFE_INTEGER;
    const sign = direction === "asc" ? 1 : -1;
    result.sort((a, b) => {
      for (const key of priority) {
        const av = a.attributes[key], bv = b.attributes[key];
        if (av === undefined && bv !== undefined) return 1;
        if (bv === undefined && av !== undefined) return -1;
        if (av !== bv) return (av - bv) * sign;
      }
      return number(a) - number(b);
    });
    return result;
  }
  function updateVisibleItems() {
    drawList();
    for (const refresh of subscribers) refresh();
  }
  sort.onchange = updateVisibleItems;
  direction.onchange = updateVisibleItems;
  function visibleItems() {
    return filterAndSort(items, {
      query: search.value,
      filter: filter.value,
      sort: sort.value,
      direction: direction.value,
    });
  }
  function drawList() {
    if (!pickersReady) {
      sort.setChoices(labels());
      filter.setChoices([...labels(), ["firstStrike", "先发制人"]]);
      pickersReady = true;
      window.ConfigurationFilters?.ready("trophies");
    }
    if (!list.children.length) {
      const add = el("button", "＋ 新增战利品");
      add.type = "button";
      add.onclick = () => {
        selected = "";
        draft = { name: "", attributes: {} };
        drawForm();
      };
      const filterField = el("div");
      filterField.className = "trophy-filter-field";
      filterField.append(el("span", "筛选"), filter);
      list.append(add, search, filterField, sort, direction, results);
    }
    results.replaceChildren();
    const matching = visibleItems();
    for (const item of matching) {
      const b = el("button", item.name);
      b.type = "button";
      b.onclick = () => {
        selected = item.id;
        draft = structuredClone(item);
        drawForm();
      };
      results.append(b);
      window.LocalItemIcons?.show(b, "trophy", item);
    }
    if (!matching.length) results.append(el("p", "没有匹配的战利品"));
  }
  function drawForm(focusAttribute = "") {
    form.replaceChildren();
    form.append(el("h3", selected ? "编辑战利品" : "新增战利品"));
    const name = el("input");
    name.placeholder = "战利品名称";
    name.setAttribute("aria-label", "战利品名称");
    name.required = true;
    name.maxLength = 120;
    name.value = draft.name;
    name.oninput = () => (draft.name = name.value);
    form.append(name, el("p", "五维属性填写百分比，其余属性按对应单位填写。"));
    const special = el("label"),
      toggle = el("input");
    special.className = "trophy-first-strike";
    toggle.type = "checkbox";
    toggle.checked = !!draft.firstStrike;
    toggle.onchange = () => (draft.firstStrike = toggle.checked);
    special.append(toggle, el("span", "先发制人"));
    if (draft.hasRandomAttributes) {
      form.append(el("p", "这件战利品含随机词条。导入时只计入已知固定值，请按实物面板填写属性总值。"));
    }
    form.append(special);
    const picker = el("select");
    picker.setAttribute("aria-label", "战利品属性");
    const available = labels().filter(([key]) => !Object.hasOwn(draft.attributes, key));
    const placeholder = el("option", available.length ? "请选择要添加的属性" : "已添加所有可选属性");
    placeholder.value = "";
    picker.append(placeholder);
    picker.disabled = !available.length;
    for (const [k, l] of available) {
      const o = el("option", l.replace(/ %$/, ""));
      o.value = k;
      picker.append(o);
    }
    let newAttribute;
    picker.onchange = () => {
      const key = picker.value;
      if (!available.some(([option]) => option === key)) return;
      draft.attributes[key] = 0;
      drawForm(key);
    };
    const tools = el("div");
    tools.className = "trophy-property-tools";
    tools.append(picker);
    form.append(tools);
    const grid = el("div");
    grid.className = "special-source-grid";
    form.append(grid);
    for (const [k, v] of Object.entries(draft.attributes)) {
      const row = el("div");
      row.className = "trophy-attribute";
      const field = el("label");
      field.className = "field";
      const l = labelFor(k),
        caption = el("span", l.replace(/ %$/, "")),
        input = el("input");
      input.type = "number";
      input.min = 0;
      input.step = "any";
      input.required = true;
      input.value = v;
      input.setAttribute("aria-label", l);
      input.oninput = () => (draft.attributes[k] = Number(input.value));
      if (k === focusAttribute) newAttribute = input;
      field.append(caption, input);
      if (SpecialConfiguration.five.includes(k) || l.includes("%")) {
        const unit = el("span", "%");
        unit.className = "field-unit";
        field.append(unit);
      }
      const remove = el("button", "删除属性");
      remove.type = "button";
      remove.onclick = () => {
        delete draft.attributes[k];
        drawForm();
      };
      row.append(field, remove);
      grid.append(row);
    }
    const actions = el("div");
    actions.className = "configuration-actions";
    const save = el("button", "保存战利品");
    save.type = "submit";
    save.className = "primary";
    actions.append(save);
    if (selected) {
      const copy = el("button", "另存为副本");
      copy.type = "button";
      copy.onclick = () => {
        draft = structuredClone(draft);
        selected = "";
        delete draft.id;
        const base = draft.name + "（副本）";
        let name = base,
          index = 2;
        while (items.some((item) => item.name === name)) name = base + " " + index++;
        draft.name = name.slice(0, 120);
        drawForm();
        window.showToast("已复制，请修改后点击保存战利品");
      };
      actions.append(copy);
      const del = el("button", "删除战利品");
      del.type = "button";
      del.onclick = async () => {
        if (!confirm("确认删除战利品“" + draft.name + "”？主界面已选入的该战利品也会移除。"))
          return;
        try {
          await request("/" + encodeURIComponent(selected), "DELETE");
          selected = "";
          draft = { name: "", attributes: {} };
          drawList();
          drawForm();
          window.showToast("战利品已删除");
        } catch (e) {
          window.showToast(e.message);
        }
      };
      actions.append(del);
    }
    form.append(actions);
    newAttribute?.focus();
    form.onsubmit = async (e) => {
      e.preventDefault();
      save.disabled = true;
      try {
        const result = await request(
          selected ? "/" + encodeURIComponent(selected) : "",
          selected ? "PUT" : "POST",
          draft,
        );
        selected = result.item.id;
        draft = structuredClone(result.item);
        drawList();
        drawForm();
        window.showToast("战利品已保存");
      } catch (error) {
        window.showToast(error.message);
        save.disabled = false;
      }
    };
  }
  function attach(host, s, onChange) {
    s.selectedTrophies ??= [];
    const picker = el("details");
    picker.className = "trophy-picker";
    const summary = el("summary");
    const options = el("div");
    options.className = "trophy-picker-options";
    options.setAttribute("role", "group");
    options.setAttribute("aria-label", "从战利品库选择");
    picker.append(summary, options);
    picker.addEventListener("toggle", () => {
      if (picker.open) drawOptions(visibleItems());
      else options.replaceChildren();
    });
    picker.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && picker.open) {
        event.preventDefault();
        picker.open = false;
        summary.focus();
      }
    });
    picker.addEventListener("focusout", (event) => {
      if (event.relatedTarget && !picker.contains(event.relatedTarget)) picker.open = false;
    });
    const chosen = el("div");
    host.append(picker, chosen);
    function refresh(sync = false) {
      if (sync && loaded) {
        const latest = s.selectedTrophies
          .map(
            (previous) =>
              items.find((i) => i.id === previous.id) ||
              items.find((i) => i.name === previous.name),
          )
          .filter(Boolean);
        if (JSON.stringify(latest) !== JSON.stringify(s.selectedTrophies)) {
          s.selectedTrophies = structuredClone(latest);
          onChange();
        }
        draw();
      }
      const matching = visibleItems();
      summary.textContent = !loaded
        ? "正在读取战利品库"
        : matching.length
          ? "请选择库中战利品"
          : "没有匹配的战利品";
      if (picker.open) drawOptions(matching);
    }
    function drawOptions(matching) {
      options.replaceChildren();
      if (!matching.length) {
        options.append(el("p", loaded ? "没有匹配的战利品" : "正在读取战利品库"));
        return;
      }
      for (const item of matching) {
        const option = el("button", item.name);
        option.type = "button";
        option.onclick = () => {
          if (s.selectedTrophies.length >= 100) {
            window.showToast("最多选择100件战利品");
            return;
          }
          picker.open = false;
          summary.focus();
          s.selectedTrophies.push(structuredClone(item));
          draw();
          onChange();
        };
        options.append(option);
        window.LocalItemIcons?.show(option, "trophy", item);
      }
    }
    function draw() {
      chosen.replaceChildren();
      s.selectedTrophies.forEach((item, index) => {
        const row = el("div");
        row.className = "trophy-selected";
        const caption = el("span", item.name + (item.firstStrike ? "（先发制人）" : ""));
        caption.title = Object.entries(item.attributes)
          .map(
            ([k, v]) =>
              labelFor(k).replace(/ %$/, "") +
              " " +
              v +
              (SpecialConfiguration.five.includes(k) || labelFor(k).includes("%") ? "%" : ""),
          )
          .join("，");
        row.append(caption);
        const del = el("button", "移除");
        del.type = "button";
        del.onclick = () => {
          s.selectedTrophies.splice(index, 1);
          draw();
          onChange();
        };
        row.append(del);
        chosen.append(row);
        window.LocalItemIcons?.show(row, "trophy", item);
      });
    }
    subscribers.add(refresh);
    refresh();
    draw();
  }
  if (window.PlayerLibraries) {
    const bar = document.createElement("div");
    heading.after(bar);
    window.PlayerLibraries.mount(bar, "trophies", "默认战利品库", async () => {
      await request();
      selected = "";
      draft = { name: "", attributes: {} };
      drawList();
      drawForm();
    });
  }
  window.ConfigurationFilters?.register(
    "trophies", { search, filter, sort, direction }, updateVisibleItems,
    { deferred: true, defaults: { filter: "", sort: "", direction: "desc" } },
  );
  window.TrophyLibrary = {
    attach,
    readItems: async () => (await request()).trophies,
    attributeLabels: labels,
    filterAndSort,
    attributePicker,
  };
  document.querySelector("#open-trophy-library").onclick = async () => {
    try {
      await request();
      drawList();
      drawForm();
      dialog.showModal();
    } catch (e) {
      window.showToast(e.message);
    }
  };
  request().catch((e) => {
    loaded = true;
    for (const fn of subscribers) fn();
    window.showToast("战利品库读取失败：" + e.message);
  });
})();
