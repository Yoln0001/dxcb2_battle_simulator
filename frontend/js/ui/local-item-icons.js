"use strict";
(() => {
  let pending;
  const load = () =>
    (pending ??= fetch("/local-item-icons/catalog.json")
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null));
  const versions = new WeakMap();
  const rings = { fire: "炎之环", sky: "空之环", earth: "地之环", water: "水之环" };

  function lookup(catalog, kind, item) {
    const entries = catalog?.[kind];
    if (!entries || !item) return;
    let keys = [item.name];
    if (kind === "trophy") keys = [String(item.relicId), item.name];
    if (kind === "equipment") keys = [item.wikiId, item.name, item.name?.replace(/^[红金]/, "")];
    if (kind === "ring") keys.push(rings[item.kind]);
    if (kind === "contract") keys = [item.archetype];
    if (kind === "magicstone" && item.kind !== "唯一魔石") keys.push(item.kind);
    return keys.map((key) => (Object.hasOwn(entries, key) ? entries[key] : undefined)).find(Boolean);
  }

  async function source(kind, item) {
    const file = lookup(await load(), kind, item);
    return file ? "/local-item-icons/" + encodeURIComponent(file) : null;
  }

  function show(host, kind, item) {
    const version = {};
    const previous = versions.get(host);
    previous?.image?.remove();
    versions.set(host, version);
    if (!item) return;
    source(kind, item).then((url) => {
      if (!url || !host.isConnected || versions.get(host) !== version) return;
      const image = document.createElement("img");
      image.className = "local-item-icon";
      image.alt = "";
      image.width = image.height = 26;
      image.loading = "lazy";
      image.onerror = () => image.remove();
      image.src = url;
      const title = host.querySelector(":scope > span, :scope > strong");
      if (title && host.matches("label.field")) title.after(image);
      else host.prepend(image);
      version.image = image;
    });
  }

  window.LocalItemIcons = { show, source };
})();
