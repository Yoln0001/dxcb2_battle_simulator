"""Expected direct skill damage with instantaneous and persistent equipment effects."""

from copy import deepcopy
from functools import partial
from math import isclose

from .amplification import attack_snapshot
from .attribute_buff_expectation import expected_attack_damage, self_buff
from .damage import calculate_damage, calculate_equipment_damage, calculate_hit_chance
from .initialization import (
    START_SLOTS,
    BattleConfigurationError,
    apply_contract_blindness,
    initialize_battle,
    nonnegative,
)

ATTRIBUTES = (
    "strength", "magic", "technique", "speed", "constitution", "weaponPower",
    "hitRate", "criticalRate", "physicalDamage", "magicDamage", "criticalMultiplier",
)
TROPHY_COMPARISONS = ("hitRate", "physicalDamage", "magicDamage", "criticalMultiplier")


def equipment_states(character, equipment, damage_type, observed=None):
    remaining = 1.0
    states = []
    if observed is not None:
        counts = observed["effects"].copy()
        attacks = observed["hits"] + observed["misses"]
    for slot in (*START_SLOTS, "stone"):
        item = equipment.get(character.equipment.get(slot))
        if not item or not item.get("triggerEnabled"):
            continue
        for row in item.get("triggerEffects", []):
            effect = row.get("effect")
            if not effect or row["triggerType"] != damage_type:
                continue
            name = row["name"] or item["name"]
            if observed is not None:
                key = (slot, item["id"], name, damage_type, effect["kind"])
                weight = min(remaining, counts.pop(key, 0) / attacks)
            else:
                weight = remaining * row["probability"] / 100
            if weight > 0:
                states.append((weight, name.strip(), effect))
            remaining -= weight
    if remaining > 0:
        states.append((remaining, None, None))
    return states


def mean_attack(character, skill, target, states, hit_offset=0.0, hit_only=False):
    total = 0
    for weight, _, effect in states:
        effects = [effect] if effect and effect["kind"] == "amplify" else []
        stats = attack_snapshot(character, effects)
        hit = calculate_hit_chance(stats, skill, target)["probability"]
        if hit_only:
            total += weight * hit
            continue
        hit = min(1.0, max(0.0, hit + hit_offset))
        first = calculate_damage(stats, skill, target, critical_roll=0)
        crit = first["critical_rate"]["probability"]
        mean = first["final_damage"]
        if 0 < crit < 1:
            normal = calculate_damage(stats, skill, target, critical_roll=crit)
            mean = crit * mean + (1 - crit) * normal["final_damage"]
        damage = hit * mean
        if effect:
            damage_type = {
                "trueDamage": skill["damageType"],
                "physicalTrueDamage": "physical",
                "magicTrueDamage": "magic",
            }.get(effect["kind"])
            if damage_type:
                # Equipment true damage still lands when the skill misses.
                damage += calculate_equipment_damage(stats, effect, target, damage_type)["final_damage"]
        total += weight * damage
    return total


def estimate(config, equipment, index, primary, skills, trophy_bonus=None, observed=None):
    blindness = next(
        (
            row["negativeEffect"]
            for source, row in enumerate(config["characters"])
            if row.get("enabled")
            and row.get("contract", "不激活") != "不激活"
            and (
                row.get("negativeEffect") == "群体盲目"
                or (source == index and row.get("negativeEffect") == "盲目")
            )
        ),
        None,
    )
    changed = deepcopy(config)
    for character in changed["characters"]:
        character["contract"] = "不激活"

    def initialize():
        state = initialize_battle(changed, equipment)
        apply_contract_blindness(state.characters[index].stats, blindness)
        return state

    baseline_state = initialize()
    stats = changed["characters"][index]["stats"]
    # Panel = pre-trophy value * (1 + bonus / 100).
    points_per_trophy_percent = (
        stats.get(primary, 0) / (100 + trophy_bonus) if trophy_bonus is not None else None
    )
    step = 0.001
    changed_states = {}
    for key in ATTRIBUTES:
        original = stats.get(key, 0)
        stats[key] = original + step
        changed_states[key] = initialize()
        stats[key] = original

    duration = nonnegative(config.get("battle", {}).get("duration", 200), "战斗时长")
    if not 0.1 <= duration <= 3600:
        raise BattleConfigurationError("战斗时长须为0.1到3600秒")
    skills = list(skills)
    if observed is not None and observed["hits"] + observed["misses"] == 0:
        raise BattleConfigurationError("所选场次中该职业未出手")
    measured_procs = observed if len({skill["damageType"] for skill in skills}) == 1 else None
    results = []
    for skill in skills:
        procs = equipment_states(
            baseline_state.characters[index], equipment, skill["damageType"], measured_procs
        )
        tracks_buffs = any(self_buff(effect) for _, _, effect in procs)

        def expectation(**kwargs):
            mean = partial(mean_attack, skill=skill, target=baseline_state.target, states=procs, **kwargs)
            if tracks_buffs:
                return partial(
                    expected_attack_damage, skill=skill, procs=procs, duration=duration, mean_damage=mean
                )
            return mean

        offset = 0.0
        if observed is not None:
            actual = observed["hits"] / (observed["hits"] + observed["misses"])
            offset = actual - expectation(hit_only=True)(baseline_state.characters[index])
        mean = expectation(hit_offset=offset)
        baseline = mean(baseline_state.characters[index])
        gains = {}
        for key, state in changed_states.items():
            damage = mean(state.characters[index])
            gains[key] = (
                0 if isclose(damage, baseline, rel_tol=1e-13, abs_tol=1e-10)
                else (damage - baseline) / step
            )
        primary_gain = gains[primary]
        rows = []
        for key, gain in gains.items():
            use_trophy = key in TROPHY_COMPARISONS
            reference = primary_gain
            if use_trophy:
                reference = (
                    primary_gain * points_per_trophy_percent
                    if points_per_trophy_percent is not None
                    else None
                )
            rows.append({
                "key": key,
                "gain": gain,
                "reference": "trophyPercent" if use_trophy else "panelPoint",
                "equivalent": reference / gain if reference and reference > 0 and gain > 0 else None,
            })
        results.append(
            {
                "id": skill.get("id", skill["name"]),
                "name": skill["name"],
                "baseline": baseline,
                "rows": rows,
                "tracksBuffs": tracks_buffs,
            }
        )
    result = {"primary": primary, "trophyBonus": trophy_bonus, "skills": results}
    if observed is not None:
        result.update(hitRate=actual, measuredProcs=measured_procs is not None)
    return result
