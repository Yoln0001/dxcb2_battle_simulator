(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.SpecialConfiguration = factory();
})(typeof window !== "undefined" ? window : globalThis, () => {
  const five = ["strength", "magic", "technique", "speed", "constitution"],
    ranged = [...five, "weaponPower", "armor", "resistance"];
  const holyDefaults = {
    战士: { constitution: 1360, strength: 880, technique: 880, speed: 680 },
    法师: { constitution: 680, magic: 1560, technique: 1560 },
    潜行者: { constitution: 680, strength: 400, technique: 1560, speed: 1160 },
    火枪手: { constitution: 680, strength: 880, technique: 1560, speed: 680 },
    圣职: { constitution: 1160, magic: 1560, technique: 1080 },
    野蛮人: { constitution: 680, strength: 1560, technique: 400, speed: 1160 },
  };
  function holyFor(profession) {
    return Object.fromEntries(five.map((k) => [k, holyDefaults[profession]?.[k] || 0]));
  }
  const imprintKeys = [
    "finalPhysicalDamage",
    "finalMagicDamage",
    "finalDotDamage",
    "finalHealingBonus",
    "hitRate",
    "criticalRate",
    "abnormalBonus",
  ];
  const imprintDefaults = {
    战士: [3, 0, 6, 5, 3, 5, 20],
    法师: [0, 5, 2, 15, 5, 5, 20],
    潜行者: [4, 0, 6, 5, 3, 5, 25],
    火枪手: [4, 0, 3, 5, 3, 5, 20],
    圣职: [1, 4, 2, 20, 3, 0, 20],
    野蛮人: [7, 0, 2, 5, 5, 5, 20],
  };
  function imprintFor(profession, job = "") {
    const v = Object.fromEntries(
      imprintKeys.map((k, i) => [k, imprintDefaults[profession]?.[i] || 0]),
    );
    if (job === "剑魔") v.finalPhysicalDamage += 3;
    if (["寒霜法师", "霜寒法师", "血法师"].includes(job)) v.finalMagicDamage += 3;
    if (job === "幻术刺客") v.finalPhysicalDamage += 5;
    if (["夜魇", "夜魔"].includes(job)) v.finalPhysicalDamage += 3;
    if (job === "毁灭者") v.hitRate += 3;
    return v;
  }
  const extras = [
    ["armor", "护甲", 0],
    ["resistance", "抗性", 0],
    ["dodgeRate", "闪避率 %", 0],
    ["dodge", "闪避", 0],
    ["load", "负重", 0],
    ["physicalBlock", "物理格挡", 0],
    ["magicBlock", "魔法格挡", 0],
  ];
  function blank() {
    return {
      day10: {},
      stone: {},
      contract: {},
      holy: {},
      imprint: {},
      ring: {},
      trophies: {},
      saturation: {},
    };
  }
  function number(value, min = 0, max = Number.MAX_VALUE) {
    value = value ?? 0;
    if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max)
      throw Error("属性来源数值无效");
    return value;
  }
  function defaultGearEntry(a) {
    return a.ownedValue === undefined || a.ownedValue === null
      ? 100
      : { mode: "value", value: a.ownedValue };
  }
  function gearValue(entry, a, label) {
    const low = a.min ?? 0,
      high = a.max ?? low;
    if (a.min === null || a.max === null) throw Error(label + "缺少数值，请先补齐装备属性");
    if (entry && typeof entry === "object") {
      if (entry.mode === "value") {
        const v = entry.value;
        if (typeof v !== "number" || !Number.isFinite(v) || v < low || v > high)
          throw Error(label + "必须在 " + low + "～" + high + " 范围内");
        return v;
      }
      if (entry.mode !== "percent") throw Error("装备属性输入方式无效");
      entry = entry.value;
    }
    return low + ((high - low) * number(entry ?? 100, 0, 100)) / 100;
  }
  function calculate(sources, equipment, library, keys, context = {}) {
    const s = { ...blank(), ...sources },
      gear = {},
      crystal = Object.fromEntries(five.map((k) => [k, 0]));
    for (const group of ["day10", "stone", "contract", "holy", "imprint", "ring", "trophies"])
      for (const n of Object.values(s[group] || {})) number(n);
    const trophyValues = { ...s.trophies };
    if (!Array.isArray(s.selectedTrophies ?? []) || (s.selectedTrophies || []).length > 100)
      throw Error("所选战利品格式无效（最多100件）");
    for (const item of s.selectedTrophies || [])
      for (const [k, v] of Object.entries(item.attributes || {})) {
        if (![...keys, "adventureGoldBonus", "adventureSoulBonus"].includes(k))
          throw Error("未知战利品属性");
        trophyValues[k] = (trophyValues[k] || 0) + number(v);
      }
    for (const [slot, id] of Object.entries(equipment || {})) {
      if (!id) continue;
      const item = library.find((i) => i.id === id);
      if (!item) throw Error("所选装备未找到，请重新选择");
      for (const [key, a] of Object.entries(item.baseAttributes || {})) {
        let v;
        if (ranged.includes(key)) {
          if (item.wikiId || s.gearPercentEnabled === false) {
            if (a.ownedValue === undefined || a.ownedValue === null) {
              if (a.min === a.max && a.min !== null) v = a.min;
              else
                throw Error(item.name + "的" + (a.label || key) + "未填写我的数值，请到装备库补齐");
            } else
              v = gearValue(
                { mode: "value", value: a.ownedValue },
                a,
                item.name + "的" + (a.label || key),
              );
          } else
            v = gearValue(
              s.saturation?.[slot]?.[key] ?? defaultGearEntry(a),
              a,
              item.name + "的" + (a.label || key),
            );
        } else v = a.value ?? a.min ?? 0;
        if (!Number.isFinite(v)) throw Error("装备属性数值无效");
        gear[key] = (gear[key] || 0) + v;
        if (key === "lifesteal")
          for (const target of [
            "physicalSingleLifesteal",
            "physicalAreaLifesteal",
            "magicSingleLifesteal",
            "magicAreaLifesteal",
          ])
            gear[target] = (gear[target] || 0) + v;
      }
      if (item.crystal?.enabled)
        for (const key of five) crystal[key] += item.crystal.attributes?.[key] || 0;
    }
    const ringBonuses = {};
    const stats = {};
    for (const key of keys) {
      const base = number(s.day10[key]);
      stats[key] = five.includes(key)
        ? (base *
            1.7 *
            (1 +
              ((s.selectedContract?.category === key ? number(s.selectedContract.baseBonus) : 0) +
                crystal[key] +
                number(s.stone[key])) /
                100) +
            number(s.holy[key]) +
            ((s.selectedRing?.mainAttribute === key ? s.selectedRing.mainValue : 0) +
              (s.selectedRing?.secondaryAttribute === key ? s.selectedRing.secondaryValue : 0)) +
            (gear[key] || 0)) *
          (1 + number(trophyValues[key]) / 100)
        : base * (["armor", "resistance"].includes(key) ? 1.7 : 1) +
          (gear[key] || 0) +
          number(trophyValues[key]) +
          number(s.imprint[key]) +
          (key === "hitRate" ? number(s.stone.hitRate) : 0);
      stats[key] = Number(Math.max(0, stats[key] + (ringBonuses[key] || 0)).toFixed(8));
    }
    return {
      stats,
      crystal,
      ringPanelBonuses: ringBonuses,
      ringBattleMultipliers: Object.fromEntries(
        five.map((k) => [k, 1 + number(trophyValues[k]) / 100]),
      ),
    };
  }
  function attach({ card, sources, fields, slots, getLibrary, onChange }) {
    const all = [...fields, ...extras],
      labels = Object.fromEntries(all.map(([k, l]) => [k, l])),
      s = { ...blank(), ...structuredClone(sources || {}) };
    const holyInputs = {},
      imprintInputs = {},
      dayInputs = {},
      stoneInputs = {};
    let panelReady = false;
    card.specialSources = s;
    const panelError = document.createElement("p");
    panelError.className = "character-panel-error";
    panelError.setAttribute("role", "alert");
    panelError.hidden = true;
    card.querySelector(".card-body").append(panelError);
    card.choiceHosts = {};
    for (const key of ["stone", "trophies"]) {
      const choice = document.createElement("div");
      choice.className = "character-choice character-choice-" + key;
      card.choiceHosts[key] = choice;
      card.querySelector(".card-body").append(choice);
    }
    const host = document.createElement("details");
    host.className = "special-sources";
    host.open = true;
    const summary = document.createElement("summary");
    summary.textContent = "特殊配置 · 属性来源";
    host.append(summary);
    card.querySelector(".card-body").append(host);
    const status = document.createElement("p");
    status.className = "special-source-status";
    host.append(status);
    function row(parent, key, label, value, changed, percent = false, max = null) {
      const r = document.createElement("label");
      r.className = "field";
      const caption = document.createElement("span");
      caption.textContent = label.replace(/ %$/, "");
      const input = document.createElement("input");
      input.type = "number";
      input.min = 0;
      input.step = "any";
      if (max !== null) input.max = max;
      input.value = value ?? 0;
      input.setAttribute("aria-label", label);
      input.addEventListener("input", () => {
        changed(Number(input.value || 0));
        update();
        onChange();
      });
      r.append(caption, input);
      if (percent) {
        const unit = document.createElement("span");
        unit.className = "field-unit";
        unit.textContent = "%";
        r.append(unit);
      }
      parent.append(r);
      return input;
    }
    function section(title) {
      const d = document.createElement("details"),
        h = document.createElement("summary"),
        grid = document.createElement("div");
      h.textContent = title;
      grid.className = "special-source-grid";
      d.append(h, grid);
      host.append(d);
      return grid;
    }
    for (const [group, title, keys, percentage] of [
      ["day10", "人物基础属性（日10）", [...five, "armor", "resistance"], false],
      ["contract", "契约五维加成", five, true],
      ["stone", "魔石属性", [...five, "hitRate"], true],
      ["holy", "圣迹固定属性", five, false],
      ["imprint", "辉印属性", imprintKeys, true],
      ["ring", "域之环固定属性", [...five, "physicalDamage", "magicDamage", "dotDamage"], false],
    ]) {
      const g = section(title);
      if (group === "day10" && typeof window !== "undefined" && window.PeopleLibrary)
        window.PeopleLibrary.attach(
          (() => {
            const identity = card.querySelector(".identity");
            if (!identity) return g;
            const host = document.createElement("div");
            host.className = "special-person-picker";
            const label = document.createElement("strong");
            label.textContent = "选择出战人物";
            host.append(label);
            identity.prepend(host);
            return host;
          })(),
          s,
          card,
          () => {
            for (const [k, input] of Object.entries(dayInputs)) input.value = s.day10[k] ?? 0;
            update();
            onChange();
          },
        );
      if (group === "stone" && typeof window !== "undefined" && window.StoneLibrary)
        window.StoneLibrary.attach(card.choiceHosts.stone, s, () => {
          for (const [k, input] of Object.entries(stoneInputs)) input.value = s.stone[k] ?? 0;
          update();
          onChange();
        });
      if (["holy", "imprint"].includes(group) && typeof window !== "undefined") {
        const sourceLibrary = group === "holy" ? window.HolyLibrary : window.ImprintLibrary;
        sourceLibrary?.attach(g, s, () => {
          for (const [k, input] of Object.entries(group === "holy" ? holyInputs : imprintInputs)) {
            input.value = s[group][k] ?? 0;
            input.readOnly = !!(group === "holy"
              ? s.selectedHoly
              : s.selectedImprint || s.selectedExtraImprint);
          }
          update();
          onChange();
        });
      }
      for (const key of keys) {
        const input = row(
          g,
          key,
          labels[key],
          s[group][key],
          (n) => {
            s[group][key] = n;
            if (group === "holy") s.holyCustom = true;
            if (group === "imprint") s.imprintCustom = true;
          },
          percentage || labels[key].includes("%"),
        );
        if (group === "day10") {
          dayInputs[key] = input;
          if (typeof window !== "undefined" && window.PeopleLibrary) input.readOnly = true;
        }
        if (group === "stone") {
          stoneInputs[key] = input;
          if (typeof window !== "undefined" && window.StoneLibrary) input.readOnly = true;
        }
        if (group === "holy") {
          holyInputs[key] = input;
          input.readOnly = !!s.selectedHoly;
        }
        if (group === "imprint") {
          imprintInputs[key] = input;
          input.readOnly = !!(s.selectedImprint || s.selectedExtraImprint);
        }
      }
    }
    const crystalText = document.createElement("p");
    host.append(crystalText);
    const gearHost = section("装备属性数值");
    let gearSignature = "",
      previousEquipment = null;
    function equipment() {
      return Object.fromEntries(
        slots.map(([key]) => [
          key,
          card.querySelector('.equipment select[name="' + key + '"]').value,
        ]),
      );
    }
    function gearControls(eq) {
      const signature =
        JSON.stringify(eq) + JSON.stringify(getLibrary().map((i) => [i.id, i.baseAttributes]));
      if (signature === gearSignature) return;
      gearSignature = signature;
      if (previousEquipment)
        for (const [slot] of slots)
          if (previousEquipment[slot] !== eq[slot]) delete s.saturation[slot];
      previousEquipment = { ...eq };
      if (getLibrary().some((item) => item.wikiId)) {
        s.gearPercentEnabled = false;
        s.saturation = {};
      }
      gearHost.replaceChildren();
      const switchLabel = document.createElement("label");
      switchLabel.className = "gear-percent-toggle";
      const toggle = document.createElement("input");
      toggle.type = "checkbox";
      toggle.setAttribute("aria-label", "装备属性使用百分比");
      if (s.gearPercentEnabled === undefined)
        s.gearPercentEnabled = !Object.values(s.saturation).some((slot) =>
          Object.values(slot).some(
            (entry) => entry && typeof entry === "object" && entry.mode === "value",
          ),
        );
      toggle.checked = s.gearPercentEnabled;
      const caption = document.createElement("span");
      caption.textContent = "使用百分比";
      switchLabel.append(toggle, caption);
      gearHost.append(switchLabel);
      if (getLibrary().some((item) => item.wikiId)) switchLabel.hidden = true;
      toggle.addEventListener("change", () => {
        const pending = [];
        try {
          for (const [slot] of slots) {
            const item = getLibrary().find((i) => i.id === eq[slot]);
            if (!item) continue;
            for (const key of ranged) {
              const a = item.baseAttributes?.[key];
              if (!a || a.min === a.max) continue;
              const actual = gearValue(
                s.saturation[slot]?.[key] ?? defaultGearEntry(a),
                a,
                item.name + "的" + (labels[key] || key),
              );
              pending.push([
                slot,
                key,
                toggle.checked
                  ? ((actual - a.min) / (a.max - a.min)) * 100
                  : { mode: "value", value: actual },
              ]);
            }
          }
        } catch (e) {
          toggle.checked = s.gearPercentEnabled;
          status.textContent = e.message;
          return;
        }
        for (const [slot, key, value] of pending) {
          s.saturation[slot] ??= {};
          s.saturation[slot][key] = value;
        }
        s.gearPercentEnabled = toggle.checked;
        gearSignature = "";
        update();
        onChange();
      });
      for (const [slot, label] of slots) {
        const item = getLibrary().find((i) => i.id === eq[slot]);
        if (!item) continue;
        const title = document.createElement("strong");
        title.textContent = label + " · " + item.name;
        gearHost.append(title);
        s.saturation[slot] ??= {};
        for (const key of ranged) {
          const a = item.baseAttributes?.[key];
          if (!a || a.min === a.max) continue;
          const exact = !s.gearPercentEnabled,
            name = (labels[key] || a.label || key).replace(/ %$/, "");
          let entry = s.saturation[slot][key] ?? defaultGearEntry(a);
          const entryExact = entry && typeof entry === "object" && entry.mode === "value";
          if (exact !== entryExact) {
            try {
              const actual = gearValue(entry, a, name);
              entry = exact
                ? { mode: "value", value: actual }
                : ((actual - a.min) / (a.max - a.min)) * 100;
              s.saturation[slot][key] = entry;
            } catch (e) {
              /* Keep invalid values visible for correction. */
            }
          }
          const wrapper = document.createElement("div");
          gearHost.append(wrapper);
          const input = row(
            wrapper,
            key,
            name + (exact ? "数值" : "饱和度"),
            exact ? (a.ownedValue ?? "") : typeof entry === "object" ? entry.value : entry,
            (n) => (s.saturation[slot][key] = exact ? { mode: "value", value: n } : n),
            !exact,
            exact ? a.max : 100,
          );
          input.min = exact ? a.min : 0;
          if (exact) {
            input.readOnly = true;
            input.placeholder = "请在装备库填写我的数值";
          }
          const hint = document.createElement("small");
          hint.textContent = "词条范围：" + a.min + "～" + a.max;
          wrapper.append(hint);
        }
      }
    }
    const trophy = section("战利品属性");
    if (typeof window !== "undefined" && window.TrophyLibrary)
      window.TrophyLibrary.attach(card.choiceHosts.trophies, s, () => {
        update();
        onChange();
      });
    const select = document.createElement("select"),
      add = document.createElement("button");
    select.setAttribute("aria-label", "添加战利品属性");
    for (const [key, label] of all) {
      const o = document.createElement("option");
      o.value = key;
      o.textContent = label.replace(/ %$/, "");
      select.append(o);
    }
    add.type = "button";
    add.textContent = "＋ 添加属性";
    trophy.append(select, add);
    const trophyRows = document.createElement("div");
    trophyRows.className = "special-source-grid";
    trophy.append(trophyRows);
    function drawTrophies() {
      trophyRows.replaceChildren();
      for (const key of Object.keys(s.trophies)) {
        if (!labels[key]) continue;
        const wrapper = document.createElement("div");
        row(
          wrapper,
          key,
          labels[key],
          s.trophies[key],
          (n) => (s.trophies[key] = n),
          five.includes(key) || labels[key].includes("%"),
        );
        const del = document.createElement("button");
        del.type = "button";
        del.textContent = "删除";
        del.addEventListener("click", () => {
          delete s.trophies[key];
          drawTrophies();
          update();
          onChange();
        });
        wrapper.append(del);
        trophyRows.append(wrapper);
      }
    }
    add.addEventListener("click", () => {
      s.trophies[select.value] ??= 0;
      drawTrophies();
      onChange();
    });
    drawTrophies();
    for (const [key, label] of extras) {
      if (!card.querySelector('.stats [name="' + key + '"]'))
        row(card.querySelector(".stats"), key, label, 0, () => {}, label.includes("%")).name = key;
    }
    card.querySelectorAll(".stats input").forEach((i) => (i.readOnly = true));
    function update() {
      // A library can refresh its selected item synchronously during attachment.
      if (!panelReady) return;
      const profession = card.querySelector('[name="profession"]')?.value || "";
      const holyResolved =
        typeof window !== "undefined" && window.HolyLibrary?.resolve(s, profession);
      if (
        !holyResolved &&
        holyDefaults[profession] &&
        !s.holyCustom &&
        (s.holyProfession || !Object.values(s.holy).some((v) => v !== 0))
      ) {
        s.holy = holyFor(profession);
        s.holyProfession = profession;
        for (const [k, input] of Object.entries(holyInputs)) input.value = s.holy[k];
      }
      const job = card.querySelector('[name="job"]')?.value || "";
      const imprintResolved =
        typeof window !== "undefined" && window.ImprintLibrary?.resolve(s, profession, job);
      if (!imprintResolved && imprintDefaults[profession] && !s.imprintCustom) {
        s.imprint = imprintFor(profession, job);
        for (const [k, input] of Object.entries(imprintInputs)) input.value = s.imprint[k];
      }
      for (const [k, input] of Object.entries(holyInputs)) input.value = s.holy[k] ?? 0;
      for (const [k, input] of Object.entries(imprintInputs)) input.value = s.imprint[k] ?? 0;
      const eq = equipment();
      gearControls(eq);
      try {
        const result = calculate(
          s,
          eq,
          getLibrary(),
          all.map(([k]) => k),
          typeof window !== "undefined" ? window.getRingPanelContext?.() || {} : {},
        );
        s.ringPanelBonuses = { ...result.ringPanelBonuses };
        s.ringBattleMultipliers = { ...result.ringBattleMultipliers };
        for (const [key, value] of Object.entries(result.stats)) {
          const input = card.querySelector('.stats [name="' + key + '"]');
          input.dataset ??= {};
          input.dataset.calculatedValue = String(value);
          input.value = ranged.includes(key) ? Math.round(value) : Number(value.toFixed(8));
        }
        crystalText.textContent =
          "装备晶络合计：" + five.map((k) => labels[k] + " " + result.crystal[k] + "%").join("，");
        status.textContent =
          "日150五维、护甲、抗性＝日10×1.7；五维按契约、晶络、魔石、圣迹、装备和战利品自动计算；域之环双属性计入面板，增伤等增益在开战时生效。";
        card.specialError = "";
        panelError.hidden = true;
        panelError.textContent = "";
        if (
          typeof window !== "undefined" &&
          [window.HolyLibrary, window.ImprintLibrary].some((lib) => lib?.isReady && !lib.isReady())
        ) {
          card.specialError = "辉印、圣迹库尚未加载完成，请稍后重试";
          status.textContent = card.specialError;
        }
        if (typeof window !== "undefined" && window.PeopleLibrary && !s.selectedPerson) {
          card.specialError = "请从人物库选择人物";
          status.textContent = card.specialError;
        }
      } catch (e) {
        status.textContent = e.message;
        card.specialError = e.message;
        panelError.textContent = "面板暂不可计算：" + e.message;
        panelError.hidden = false;
        for (const input of card.querySelectorAll(".stats input")) {
          input.value = "";
          delete input.dataset?.calculatedValue;
          input.placeholder = "待补齐";
        }
      }
    }
    card.refreshSpecial = update;
    card.querySelectorAll(".equipment select").forEach((select) =>
      select.addEventListener("change", () => {
        update();
        onChange();
      }),
    );
    panelReady = true;
    update();
  }
  return {
    five,
    ranged,
    extras,
    holyDefaults,
    holyFor,
    imprintKeys,
    imprintFor,
    blank,
    calculate,
    attach,
  };
});
