"""Named state and layer checks shared by conditional skill groups."""

import operator
from backend.skill_groups.validation import STATUS_OPERATORS

COMPARISONS = (
    lambda layers, _: layers > 0,
    lambda layers, _: layers == 0,
    operator.lt, operator.le, operator.eq, operator.ge, operator.gt, operator.ne,
)
EXTRA_NEGATIVES = {
    "力量衰减": "strengthDecay",
    "魔力衰减": "magicDecay",
    "技巧衰减": "techniqueDecay",
    "速度衰减": "speedDecay",
    "生命流逝": "lifeLoss",
}


def status_subjects(characters, actor, check):
    subject = check["subject"]
    roster = [member for member in characters if member.enabled]
    if subject == "self":
        return [member for member in roster if member.index == actor]
    if subject == "position":
        return roster[check["position"] - 1:check["position"]]
    if subject == "anyMember":
        return roster
    return [
        member for member in roster if member.index != actor
        and (subject == "anyAlly" or member.job == check["job"])
    ]


def status_reference(battle, check):
    from .simulation import DEBUFF_NAMES

    if check.get("metric") == "health":
        return "health", None, -1
    name = check["name"]
    saved_source = check.get("source")
    if check["effect"] == "buff":
        if check["subject"] == "boss":
            skill = next(
                (i for i, entry in enumerate(getattr(battle, "boss_group", {}).get("skills", []))
                 if entry["name"] == name and (entry.get("effect") or {}).get("kind") == "buff"),
                -1,
            )
            return "bossBuff", skill, -1
        if name == "月之宗主":
            name = "月之宗主回春"
        return "allyBuff", name, saved_source["type"] if saved_source else -1

    canonical = {label: kind for kind, label in DEBUFF_NAMES.items()} | EXTRA_NEGATIVES
    if check["subject"] == "boss":
        return "bossDebuff", canonical.get(name), -1
    if saved_source:
        for i, skill in enumerate(getattr(battle, "boss_group", {}).get("skills", [])):
            effect = skill.get("effect") or {}
            if skill["id"] == saved_source["skillId"] and effect.get("type") == saved_source["type"]:
                return "allyDebuff", saved_source["type"], i
        return "allyDebuff", None, -1
    if name == "群体献祭":
        return "sacrifice", None, -1
    if name in canonical:
        return "allyDebuff", canonical[name], -1
    for i, skill in enumerate(getattr(battle, "boss_group", {}).get("skills", [])):
        effect = skill.get("effect") or {}
        if skill["name"] == name and effect.get("kind") == "debuff":
            return "allyDebuff", effect["type"], i
    return "allyDebuff", None, -1


def remaining_until(expires_at, now):
    return float("inf") if expires_at is None else max(0.0, round(expires_at - now, 12))


def on_member(battle, member, kind, key, source, metric, delay, source_state="魔力淬炼"):
    runtime = getattr(battle, "boss_runtime", None)
    now = battle.state.time
    if metric == "sourceLayers":
        return next(
            (buff.source_buff_layers.get(source_state, 0) for buff in member.buffs
             if buff.name == key
             and (buff.expires_at is None or buff.expires_at > now)),
            None,
        )
    if kind == "health":
        return member.current_hp / member.maximum_hp * 100 if member.maximum_hp else None
    if kind == "allyBuff":
        values = [
            (buff.stacks, buff.expires_at) for buff in member.buffs
            if buff.name == key and (source == -1 or buff.attribute == source)
        ]
        if source in (-1, "regeneration"):
            values.extend(
                (member.contract_heal_stacks if buff.get("constitution_contract") else 1, buff["expires_at"])
                for buff in member.regeneration_buffs
                if buff["name"] == key
                and (buff["expires_at"] is None or buff["next_tick_at"] <= buff["expires_at"])
            )
    elif kind == "sacrifice":
        values = [(1, None)] if any(d.name == "群体献祭" for d in member.debuffs) else []
    else:
        values = []
        if runtime is not None and key is not None:
            from .compiled.boss import KINDS

            status = runtime[4][member.index - 1, KINDS.index(key)]
            if status[0] and (source < 0 or status[5] == source) and now + 1e-9 >= status[6] + delay:
                values = [(status[0], status[1])]
    if metric == "remaining":
        return max((remaining_until(expires, now) for _, expires in values), default=0)
    return max((layers for layers, _ in values), default=0)


def on_boss(battle, kind, key, metric):
    from .simulation import DEBUFF_NAMES

    now = battle.state.time
    if kind == "health":
        maximum = battle.state.target.get("hitPoint", 0)
        hp = battle.state.target_current_hp
        return hp / maximum * 100 if maximum and hp is not None else None
    if kind == "bossDebuff":
        buff = battle.boss_debuffs.get(DEBUFF_NAMES.get(key))
        if buff:
            return remaining_until(buff["expires_at"], now) if metric == "remaining" else buff["stacks"]
    elif key >= 0 and hasattr(battle, "boss_runtime"):
        expires, layers = battle.boss_runtime[3][key]
        if layers:
            return remaining_until(expires, now) if metric == "remaining" else layers
    return 0


def status_checks_match(battle, actor, condition):
    all_checks = condition.get("logic", "all") == "all"
    same_member = condition.get("sameMember", False)
    combined = None
    for check in condition["checks"]:
        kind, key, source = status_reference(battle, check)
        metric = check.get("metric", "layers")
        compare = COMPARISONS[STATUS_OPERATORS.index(check["comparison"])]
        limit = check.get("value", check.get("layers", 0))
        if check["subject"] == "boss":
            current = on_boss(battle, kind, key, metric)
            row_matched = current is not None and compare(current, limit)
        else:
            delay = condition.get("recognitionDelay", 0)
            eligible = {}
            subjects = [member for member in status_subjects(battle.state.characters, actor, check) if member.alive]
            for member in subjects:
                if member.alive:
                    value = on_member(battle, member, kind, key, source, metric, delay, check.get("sourceState", "魔力淬炼"))
                    if value is not None and compare(value, limit):
                        eligible[member.index] = member
            if same_member:
                if combined is None:
                    combined = eligible
                elif all_checks:
                    combined = {index: member for index, member in combined.items() if index in eligible}
                else:
                    combined.update(eligible)
                continue
            row_matched = (
                bool(subjects) and len(eligible) == len(subjects)
                if check.get("match") == "all"
                else bool(eligible) != check.get("negate", False)
            )
        if row_matched != all_checks:
            return row_matched, []
    if same_member:
        return bool(combined), list((combined or {}).values())
    return all_checks, []
