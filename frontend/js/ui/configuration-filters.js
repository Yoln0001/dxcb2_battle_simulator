"use strict";
(() => {
  const groups = new Map();
  let saved = {};
  function apply(key, group) {
    const values = saved[key] || {};
    for (const [field, control] of Object.entries(group.controls)) {
      const fallback = group.defaults[field];
      const value = typeof values[field] === "string" ? values[field] : fallback;
      control.value = value;
      if (control.tagName === "SELECT" && control.selectedIndex < 0) control.value = fallback;
      group.afterSet[field]?.();
    }
    group.redraw();
  }
  window.ConfigurationFilters = {
    register(key, controls, redraw, { defaults = {}, afterSet = {}, deferred = false } = {}) {
      const group = {
        controls, redraw, afterSet, deferred,
        defaults: { ...Object.fromEntries(Object.entries(controls).map(([field, control]) => [field, control.value])), ...defaults },
      };
      groups.set(key, group);
      for (const control of Object.values(controls)) {
        control.addEventListener(control.tagName === "SELECT" ? "change" : "input", () => {
          window.markConfigurationFiltersChanged?.();
        });
      }
    },
    collect() {
      return Object.fromEntries([...groups].map(([key, group]) => [
        key,
        group.deferred ? { ...group.defaults, ...saved[key] } : Object.fromEntries(
          Object.entries(group.controls).map(([field, control]) => [field, control.value]),
        ),
      ]));
    },
    restore(state) {
      saved = state || {};
      for (const [key, group] of groups) {
        if (!group.deferred) apply(key, group);
      }
    },
    ready(key) {
      const group = groups.get(key);
      if (!group?.deferred) return;
      group.deferred = false;
      apply(key, group);
    },
  };
})();
