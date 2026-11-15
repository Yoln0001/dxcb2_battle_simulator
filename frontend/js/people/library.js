"use strict";
(() => {
  const el = (tag, text) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const attrs = [
    ["strength", "力量"],
    ["magic", "魔力"],
    ["technique", "技巧"],
    ["speed", "速度"],
    ["constitution", "体质"],
    ["armor", "护甲"],
    ["resistance", "抗性"],
  ];
  const blank = () => ({
    name: "",
    job: "",
    attributes: Object.fromEntries(attrs.map(([k]) => [k, 0])),
  });
  let items = [],
    selected = "",
    draft = blank();
  const subscribers = new Set();
  let loaded = false,
    loadedLibrary = null;
  const dialog = el("dialog");
  dialog.id = "people-library";
  dialog.className = "configuration-dialog";
  const heading = el("div");
  heading.className = "configuration-heading";
  heading.append(el("h2", "人物库"));
  const close = el("button", "×");
  close.type = "button";
  close.onclick = () => dialog.close();
  heading.append(close);
  dialog.append(heading);
  const layout = el("div");
  layout.className = "trophy-layout";
  const sidebar = el("div"),
    form = el("form");
  layout.append(sidebar, form);
  dialog.append(layout);
  document.body.append(dialog);
  const search = el("input");
  search.placeholder = "搜索人物名称";
  search.setAttribute("aria-label", "搜索人物名称");
  const filter = el("select");
  filter.setAttribute("aria-label", "筛选人物职业");
  filter.append(el("option", "全部职业"));
  filter.children[0].value = "";
  for (const p of SkillModel.professions) {
    const o = el("option", p.name);
    o.value = p.name;
    filter.append(o);
  }
  filter.value = "";
  const list = el("div");
  list.className = "trophy-list-results";
  let composing = false;
  search.addEventListener("compositionstart", () => {
    composing = true;
  });
  search.addEventListener("compositionend", () => {
    composing = false;
    drawList();
  });
  search.oninput = () => {
    if (!composing) drawList();
  };
  filter.onchange = drawList;
  async function request(path = "", method = "GET", body) {
    if (window.AppRequests) await window.AppRequests.ready;
    const library = window.PlayerLibraries?.current.people || "";
    const r = await (window.AppRequests?.fetch || fetch)(
      "/api/people" +
        path +
        (window.PlayerLibraries?.current.people
          ? "?library=" + encodeURIComponent(window.PlayerLibraries.current.people)
          : ""),
      {
        method,
        headers: body ? { "Content-Type": "application/json" } : {},
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
      },
    );
    const v = await r.json();
    if (!r.ok) throw Error(v.error || "人物库接口失败");
    if (library !== (window.PlayerLibraries?.current.people || "")) return v;
    items = v.people;
    loaded = true;
    loadedLibrary = library;
    for (const update of subscribers) update();
    return v;
  }
  window.ConfigurationFilters?.register("people", { search, filter }, drawList);
  function drawList() {
    if (!sidebar.children.length) {
      const add = el("button", "＋ 新增人物");
      add.type = "button";
      add.onclick = () => {
        selected = "";
        draft = blank();
        drawForm();
      };
      sidebar.append(add, search, filter, list);
    }
    list.replaceChildren();
    const matching = items.filter(
      (i) =>
        i.name.toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase()) &&
        (!filter.value ||
          i.job === filter.value ||
          SkillModel.findProfession(i.job)?.name === filter.value),
    );
    for (const item of matching) {
      const b = el("button", item.name + " · " + item.job);
      b.type = "button";
      b.onclick = () => {
        selected = item.id;
        draft = structuredClone(item);
        drawForm();
      };
      list.append(b);
    }
    if (!matching.length) list.append(el("p", "没有匹配的人物"));
  }
  function drawForm() {
    form.replaceChildren();
    form.append(el("h3", selected ? "编辑人物" : "新增人物"));
    const name = el("input");
    name.placeholder = "人物名称";
    name.required = true;
    name.maxLength = 120;
    name.setAttribute("aria-label", "人物名称");
    name.value = draft.name;
    name.oninput = () => (draft.name = name.value);
    form.append(name);
    const job = el("select");
    job.required = true;
    job.setAttribute("aria-label", "人物职业");
    const placeholder = el("option", "请选择职业");
    placeholder.value = "";
    job.append(placeholder);
    for (const p of SkillModel.professions) {
      const group = el("optgroup");
      group.label = p.name;
      for (const value of [p.name, ...p.jobs]) {
        const o = el("option", value);
        o.value = value;
        group.append(o);
      }
      job.append(group);
    }
    job.value = draft.job;
    job.onchange = () => (draft.job = job.value);
    form.append(job);
    const grid = el("div");
    grid.className = "special-source-grid";
    form.append(grid);
    for (const [k, label] of attrs) {
      const row = el("label");
      row.className = "field";
      const input = el("input");
      input.type = "number";
      input.min = 0;
      input.step = "any";
      input.required = true;
      input.value = draft.attributes[k] ?? 0;
      input.setAttribute("aria-label", label);
      input.oninput = () => (draft.attributes[k] = Number(input.value));
      row.append(el("span", label), input);
      grid.append(row);
    }
    const actions = el("div");
    actions.className = "configuration-actions";
    const save = el("button", "保存人物");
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
        window.showToast("已复制，请修改后点击保存人物");
      };
      actions.append(copy);
      const del = el("button", "删除人物");
      del.type = "button";
      del.onclick = async () => {
        if (!confirm("确认删除人物“" + draft.name + "”？")) return;
        try {
          await request("/" + encodeURIComponent(selected), "DELETE");
          selected = "";
          draft = blank();
          drawList();
          drawForm();
          window.showToast("人物已删除");
        } catch (e) {
          window.showToast(e.message);
        }
      };
      actions.append(del);
    }
    form.append(actions);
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
        window.showToast("人物已保存");
      } catch (e) {
        window.showToast(e.message);
        save.disabled = false;
      }
    };
  }
  window.PeopleLibrary = {
    attach(host, s, card, onChange) {
      const picker = el("select");
      picker.setAttribute("aria-label", "从人物库选择");
      host.append(picker);
      const info = el("p");
      host.append(info);
      card.querySelector('[name="profession"]').disabled = true;
      if (s.selectedPerson)
        card.querySelector('[name="job"]').disabled = !SkillModel.professions.some(
          (p) => p.name === s.selectedPerson.job,
        );
      function render(sync = false) {
        if (sync && loaded && s.selectedPerson) {
          const latest =
            items.find((i) => i.id === s.selectedPerson.id) ||
            items.find((i) => i.name === s.selectedPerson.name && i.job === s.selectedPerson.job) ||
            null;
          if (JSON.stringify(latest) !== JSON.stringify(s.selectedPerson)) {
            picker.value = latest?.id || "";
            picker.onchange();
          }
        }
        picker.replaceChildren();
        const empty = el("option", "请选择人物库中的人物");
        empty.value = "";
        picker.append(empty);
        for (const item of items) {
          const o = el("option", item.name + " · " + item.job);
          o.value = item.id;
          picker.append(o);
        }
        if (s.selectedPerson && !items.some((i) => i.id === s.selectedPerson.id)) {
          const saved = el("option", s.selectedPerson.name + "（已保存的属性）");
          saved.value = s.selectedPerson.id;
          picker.append(saved);
        }
        picker.value = s.selectedPerson?.id || "";
        info.textContent = "人物库属性作为日10基准值，五维、护甲和抗性按×1.7计算日150属性。";
      }
      picker.onchange = () => {
        const item = items.find((i) => i.id === picker.value);
        s.selectedPerson = item ? structuredClone(item) : null;
        s.day10 = item
          ? structuredClone(item.attributes)
          : Object.fromEntries(attrs.map(([k]) => [k, 0]));
        if (item) {
          s.day10 = structuredClone(item.attributes);
          const family = card.querySelector('[name="profession"]'),
            job = card.querySelector('[name="job"]'),
            p = SkillModel.professions.find(
              (p) => p.name === item.job || p.jobs.includes(item.job),
            );
          if (p) {
            job.disabled = p.jobs.includes(item.job);
            family.value = p.name;
            family.dispatchEvent(new Event("change", { bubbles: true }));
            if (p.jobs.includes(item.job)) job.value = item.job;
            job.dispatchEvent(new Event("change", { bubbles: true }));
          }
        }
        onChange();
      };
      subscribers.add(() => render(true));
      render();
      if (loadedLibrary === (window.PlayerLibraries?.current.people || "")) render(true);
      else request().catch((e) => window.showToast(e.message));
    },
  };
  if (window.PlayerLibraries) {
    const bar = document.createElement("div");
    heading.after(bar);
    window.PlayerLibraries.mount(bar, "people", "默认人物库", async () => {
      await request();
      selected = "";
      draft = blank();
      drawList();
      drawForm();
    });
  }
  document.querySelector("#open-people-library").onclick = async () => {
    try {
      await request();
      drawList();
      drawForm();
      dialog.showModal();
    } catch (e) {
      window.showToast(e.message);
    }
  };
})();
