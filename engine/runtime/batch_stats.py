"""Optional batch counters and the equipment buffs eligible for coverage."""

from .initialization import BattleConfigurationError


DEFAULTS = {
    "damage": True,
    "percentiles": True,
    "survival": True,
    "characterDamage": True,
    "effects": True,
    "attacks": True,
    "killTimes": True,
    "timeComparison": True,
    "buffCoverage": False,
    "rankEquivalence": False,
    "swallowOrder": False,
}
CHAR_DAMAGE, EFFECTS, ATTACKS, SURVIVAL = 1, 2, 4, 8
SWALLOW_ORDER = 16
ALL_COUNTERS = CHAR_DAMAGE | EFFECTS | ATTACKS | SURVIVAL
EARLY_DEFEAT, TIMED_WIPE = 1, 2
SLOTS = ("weapon", "armor", "accessory1", "accessory2", "stone")


def options(config):
    raw = config.get("battle", {}).get("statistics", {})
    if not isinstance(raw, dict) or any(k not in DEFAULTS or type(v) is not bool for k, v in raw.items()):
        raise BattleConfigurationError("批量统计设置无效")
    result = {**DEFAULTS, **raw}
    result["timeComparison"] &= result["killTimes"]
    return result


def coverage_entries(config, equipment):
    rows = {}
    for source, char in enumerate(config["characters"]):
        if not char["enabled"]:
            continue
        for slot in SLOTS:
            item = equipment.get(char["equipment"].get(slot))
            if not item or not item.get("triggerEnabled"):
                continue
            for trigger in item.get("triggerEffects", []):
                effect = trigger.get("effect") or {}
                if effect.get("kind") != "buff" or not effect.get("duration"):
                    continue
                name = trigger["name"] or item["name"]
                regen = effect.get("type") == "regeneration"
                recipients = [source]
                if effect.get("recipient") != "self" and effect.get("recipient") is not None:
                    recipients = [i for i, row in enumerate(config["characters"]) if row["enabled"]]
                    if effect["recipient"] == "singleAlly":
                        recipients.remove(source)
                for target in recipients:
                    key = (source, target, slot, item["id"], name, regen)
                    rows[key] = max(rows.get(key, 0), 1 if regen else effect.get("maxStacks", 1))
    return [
        {"source": source, "target": target, "slot": slot, "item_id": item,
         "equipment_name": equipment[item]["name"], "name": name,
         "regeneration": regen, "max_stacks": cap}
        for (source, target, slot, item, name, regen), cap in rows.items()
    ]
