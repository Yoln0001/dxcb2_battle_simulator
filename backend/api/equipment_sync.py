"""Sync equipment definitions across existing same-name records, preserving personal rolls."""

from copy import deepcopy
from contextlib import ExitStack
from .library_sets import store_for
from ..equipment.validation import validate_equipment
from ..wiki_equipment.store import WikiEquipmentStore, validate_item, progress
from ..skills.store import SkillError


def definition(item):
    value = deepcopy(item)
    value.pop("id", None)
    value.pop("wikiId", None)
    for stat in value.get("baseAttributes", {}).values():
        stat.pop("ownedValue", None)
    return value


def merged_definition(item, previous):
    value = deepcopy(item)
    value["id"] = previous["id"]
    for stat in value.get("baseAttributes", {}).values():
        stat.pop("ownedValue", None)
    for key, stat in previous.get("baseAttributes", {}).items():
        if "ownedValue" in stat:
            value.setdefault("baseAttributes", {}).setdefault(key, deepcopy(stat))["ownedValue"] = (
                stat["ownedValue"]
            )
    return value


def saved_response(request, result):
    """带 ?response=item 时只返回保存的这一件装备，不回传整个装备库。"""
    if request.query_params.get("response") == "item":
        return {"item": result["item"], "syncedEquipmentCount": result["syncedEquipmentCount"]}
    return result


def save_synced(request, source, value, update_id=None):
    registry = request.app.state.library_sets
    with registry.lock, ExitStack() as locks:
        stores = [source, request.app.state.equipment_store, request.app.state.wiki_equipment_store]
        stores += [
            store_for(request, "equipment", lib["id"])
            for lib in registry.read()["libraries"]
            if lib["kind"] == "equipment"
        ]
        stores = list({str(store.path.resolve()): store for store in stores}.values())
        source = next(store for store in stores if store.path.resolve() == source.path.resolve())
        for store in sorted(stores, key=lambda s: str(s.path.resolve())):
            locks.enter_context(store.lock)
        current = source.read()
        previous = (
            next((row for row in current["equipment"] if row["id"] == update_id), None)
            if update_id
            else None
        )
        if update_id and previous is None:
            raise SkillError("装备不存在", 404)
        validator = validate_item if isinstance(source, WikiEquipmentStore) else validate_equipment
        item = validator(value, update_id is None)
        from .equipment_identity import link_rows, identity_resolver

        wiki = request.app.state.wiki_equipment_store.read()["equipment"]
        item = link_rows(
            [
                {
                    **item,
                    **(
                        {"wikiId": previous["wikiId"]}
                        if previous and previous.get("wikiId")
                        else {}
                    ),
                }
            ],
            wiki,
        )[0]
        if update_id and item["id"] != update_id:
            raise SkillError("路径ID与装备ID不一致")
        if not update_id and any(row["id"] == item["id"] for row in current["equipment"]):
            raise SkillError("装备ID已存在，请使用更新接口", 409)
        resolve = identity_resolver(wiki)
        shared_changed = previous is None or definition(previous) != definition(item)
        plans = []
        synced = 0
        for store in stores:
            data = current if store is source else (store.read() if shared_changed else None)
            if data is None:
                continue
            changed = False
            if store is source:
                if previous:
                    data["equipment"] = [
                        item if row["id"] == update_id else row for row in data["equipment"]
                    ]
                else:
                    if len(data["equipment"]) >= 5000:
                        raise SkillError("装备库最多5000条")
                    data["equipment"].append(item)
                changed = True
            elif shared_changed:
                for i, row in enumerate(data["equipment"]):
                    if resolve(row) == item["wikiId"]:
                        candidate = merged_definition(item, row)
                        data["equipment"][i] = (
                            validate_item
                            if isinstance(store, WikiEquipmentStore)
                            else validate_equipment
                        )(candidate)
                        changed = True
                        synced += 1
            if changed:
                if isinstance(store, WikiEquipmentStore):
                    data["progress"] = progress(data["equipment"])
                plans.append((store, data))
        master = request.app.state.wiki_equipment_store
        if not any(row["id"] == item["wikiId"] for row in wiki) and source is not master:
            master_data = next(
                (data for store, data in plans if store.path.resolve() == master.path.resolve()),
                deepcopy(master.read()),
            )
            master_item = deepcopy(item)
            master_item["id"] = item["wikiId"]
            for key, stat in master_item.get("baseAttributes", {}).items():
                stat.pop("ownedValue", None)
                stat.setdefault("label", key)
            master_data["equipment"].append(validate_item(master_item))
            master_data["progress"] = progress(master_data["equipment"])
            plans = [
                (store, data)
                for store, data in plans
                if store.path.resolve() != master.path.resolve()
            ] + [(master, master_data)]
        # Validate every affected library before any file is replaced.
        originals = {
            str(store.path): store.path.read_bytes() if store.path.exists() else None
            for store, _ in plans
        }
        written = []
        try:
            for store, data in plans:
                store._write(data)
                written.append(store)
        except Exception:
            import json

            for store in reversed(written):
                original = originals[str(store.path)]
                if original is None:
                    store.path.unlink(missing_ok=True)
                else:
                    store._write(json.loads(original))
            raise
        return {
            **next(data for store, data in plans if store is source),
            "item": item,
            "syncedEquipmentCount": synced,
        }


def promote_to_libraries(request, item_id):
    """Copy an encyclopedia item into every player equipment library atomically."""
    from .equipment_identity import identity_resolver
    import json

    registry = request.app.state.library_sets
    master = request.app.state.wiki_equipment_store
    base = request.app.state.equipment_store
    with registry.lock, ExitStack() as locks:
        stores = [base] + [
            store_for(request, "equipment", row["id"])
            for row in registry.read()["libraries"] if row["kind"] == "equipment"
        ]
        for store in sorted([master, *stores], key=lambda store: str(store.path.resolve())):
            locks.enter_context(store.lock)
        wiki = master.read()["equipment"]
        source = next((row for row in wiki if row["id"] == item_id), None)
        if source is None:
            raise SkillError("百科装备不存在", 404)
        resolve = identity_resolver(wiki)
        plans = []
        base_result = None
        for store in stores:
            data = store.read()
            existing = next(
                (row for row in data["equipment"] if resolve(row) == item_id
                 or row["name"].strip() == source["name"].strip()), None,
            )
            if existing is None and len(data["equipment"]) >= 5000:
                raise SkillError("装备库最多5000条，所有装备库均未更改")
            if existing is not None and store is not base:
                item = merged_definition(source, existing)
            else:
                item = deepcopy(source)
                item["id"] = existing["id"] if existing else item_id
            item["wikiId"] = item_id
            item = validate_equipment(item)
            if existing:
                data["equipment"] = [item if row["id"] == existing["id"] else row for row in data["equipment"]]
            else:
                if any(row["id"] == item["id"] for row in data["equipment"]):
                    raise SkillError("装备ID冲突，所有装备库均未更改", 409)
                data["equipment"].append(item)
            plans.append((store, data))
            if store is base:
                base_result = {**data, "item": item, "replaced": existing is not None}
        originals = {
            str(store.path): store.path.read_bytes() if store.path.exists() else None
            for store, _ in plans
        }
        written = []
        try:
            for store, data in plans:
                written.append(store)
                store._write(data)
        except Exception:
            for store in reversed(written):
                previous = originals[str(store.path)]
                if previous is None:
                    store.path.unlink(missing_ok=True)
                else:
                    store._write(json.loads(previous))
            raise
        return {**base_result, "savedLibraryCount": len(plans)}
