import random
import sys
from copy import deepcopy
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.contracts.store import presets
from backend.skill_groups.validation import validate_group
from engine.runtime.compiled.prepare import prepare
from engine.runtime.compiled.kernel import battle
from engine.runtime.simulation import SingleBattle
from engine.runtime.boss_simulation import BossBattle

def condition(subject, name, comparison="exists", layers=0, effect="buff", **extra):
    return dict(subject=subject, name=name, comparison=comparison, layers=layers, effect=effect, **extra)

def node(node_id, skill_id):
    return {"id": node_id, "skillId": skill_id, "next": node_id}

def damage(name, job="寒霜法师", effect=None):
    return {
        "name": name, "job": job, "damageType": "magic", "cooldown": 0, "hitRate": 100,
        "criticalRate": 0, "coefficients": {"magic": 1}, "effect": effect,
    }

def opening(item_id, name):
    return {
        "id": item_id, "name": item_id, "category": "weapon", "triggerEnabled": False,
        "effectName": name, "startingBuff": {
            "enabled": True, "target": "magic", "recipient": "self",
            "coefficients": {"strength": 0, "magic": 0.1, "technique": 0, "speed": 0},
        },
    }

def actor(job, group, equipment=None, enabled=True):
    return {
        "enabled": enabled, "job": job, "firstStrike": True,
        "stats": {"magic": 100, "constitution": 100, "speed": 10000, "strength": 1},
        "equipment": {"weapon": equipment} if equipment else {}, "skillGroup": group,
    }

nodes = [
    {
        **node("opening", "ice"),
        "decision": {
            "cases": [{
                "kind": "statusChecks", "skillId": "calm", "nextGroup": "attackGroup",
                "checks": [
                    condition("self", "锻炎灵识"),
                    condition("job", "魔力淬炼", "eq", 1, job="圣光贤者"),
                    condition("position", "月之宗主", "lt", 8, position=2),
                    condition("anyAlly", "锻炎灵识", "absent"),
                    condition("boss", "护甲衰减", "absent", effect="debuff"),
                ],
            }],
            "elseSkillId": "ice", "elseNextGroup": "phase",
        },
    },
]
group = {
    "schemaVersion": 2, "id": "g", "name": "复合状态测试", "job": "寒霜法师",
    "entry": "opening", "subgroups": [
        {"id": "phase", "conditionsEnabled": True, "nextGroup": "phase", "skills": nodes},
        {"id": "attackGroup", "nextGroup": "attackGroup", "skills": [node("ending", "attack")]},
    ],
}
ally_group = {
    "schemaVersion": 2, "id": "ally", "name": "圣光", "job": "圣光贤者",
    "entry": "ally", "subgroups": [{"id": "allyGroup", "nextGroup": "allyGroup", "skills": [node("ally", "allySkill")]}],
}
skills = {
    "calm": damage("静气凝神"), "ice": damage("冰锥术"), "attack": damage("纯攻击"),
    "allySkill": damage("圣光技能", "圣光贤者"),
}
groups = {"g": validate_group(group), "ally": validate_group(ally_group)}
equipment = {"forge": opening("forge", "锻炎灵识"), "magic": opening("magic", "魔力淬炼")}
seed = 3
config = {
    "battle": {"duration": 4},
    "target": {
        "hitPoint": 1e10, "speed": 10000,
        "selectedBoss": {
            "attributes": {"strength": 1, "speed": 10000},
            "skillGroup": {"skills": [{
                "id": "boss", "name": "测试攻击", "damageType": "physical", "targeting": "all",
                "cooldown": 2, "baseValue": 1, "hitRate": 100, "criticalRate": 0,
                "coefficients": {}, "effect": None,
            }]},
        },
    },
    "characters": [
        actor("寒霜法师", "g", "forge"), actor("圣光贤者", "ally", "magic"),
        actor("圣光贤者", "ally", enabled=False), actor("圣光贤者", "ally", enabled=False),
    ],
}
# Different damage totals prove that the compiled engine took the same transition.
skills["calm"]["coefficients"] = {"magic": 2}
skills["attack"]["coefficients"] = {"magic": 3}
for eligible in (True, False):
    cfg = deepcopy(config)
    if not eligible:
        cfg["characters"][1]["equipment"] = {}
    for boss_attacks in (False, True):
        reference = BossBattle if boss_attacks else SingleBattle
        simulation = reference(cfg, equipment, skills, groups, seed=seed)
        result = simulation.run()
        releases = [
            event["skill_name"] for frame in result["timeline"] for event in frame["events"]
            if event["type"] == "skill_released" and event["character"] == 1
        ]
        assert releases == (
            ["静气凝神", "纯攻击", "纯攻击"] if eligible else ["冰锥术"] * 3
        ), releases
        prepared = prepare(cfg, equipment, skills, groups, boss_attacks=boss_attacks)
        rng = np.array(random.Random(seed).getstate()[1], dtype=np.uint32)
        compiled = battle(*prepared[0], rng, prepared[3] if boss_attacks else None)
        assert np.allclose(compiled[2], result["character_damage"]), (compiled[2], result["character_damage"])
print("PASS: AND status rows, self/Boss/any/position/job, zero layers, branch transitions, Python/Numba parity")

moon = next(row for row in presets() if row["archetype"] == "月之宗主")
cfg = deepcopy(config)
cfg["characters"][1].update(
    contract="月之宗主", selectedContract=moon, negativeEffect="群体盲目",
)
healing = {
    "name": "群疗", "job": "圣光贤者", "damageType": "none", "healingRecipient": "allAllies",
    "cooldown": 0, "coefficients": {"magic": 0.1}, "effect": None,
}
moon_skills = {**skills, "allySkill": healing}
moon_group = deepcopy(group)
phase = moon_group["subgroups"][0]
phase["skills"][0]["decision"]["cases"][0]["checks"] = [
    condition("job", "月之宗主", "eq", 2, job="圣光贤者"),
]
moon_groups = {**groups, "g": validate_group(moon_group)}
ref = SingleBattle(cfg, equipment, moon_skills, moon_groups, seed=seed)
result = ref.run()
releases = [
    event["skill_name"] for frame in result["timeline"] for event in frame["events"]
    if event["type"] == "skill_released" and event["character"] == 1
]
assert releases == ["冰锥术", "冰锥术", "静气凝神"], releases
arrays, _, _ = prepare(cfg, equipment, moon_skills, moon_groups)
rng = np.array(random.Random(seed).getstate()[1], dtype=np.uint32)
assert np.allclose(battle(*arrays, rng)[2], result["character_damage"])
print("PASS: Moon contract healing stacks are counted on the recipient at action time")

def verify_checks(rows, logic, expected, same=False, boss_attacks=False):
    record = deepcopy(group)
    case = record["subgroups"][0]["skills"][0]["decision"]["cases"][0]
    case.update(checks=rows, logic=logic, sameMember=same)
    gs = {**groups, "g": validate_group(record)}
    cls = BossBattle if boss_attacks else SingleBattle
    ref = cls(config, equipment, skills, gs, seed=seed)
    report = ref.run()
    first = next(
        e["skill_name"] for frame in report["timeline"] for e in frame["events"]
        if e["type"] == "skill_released" and e["character"] == 1
    )
    assert first == expected, (first, expected, rows)
    prepared = prepare(config, equipment, skills, gs, boss_attacks=boss_attacks)
    rng = np.array(random.Random(seed).getstate()[1], dtype=np.uint32)
    compiled = battle(*prepared[0], rng, prepared[3] if boss_attacks else None)
    assert np.allclose(compiled[2], report["character_damage"])
health_false = {"subject": "self", "metric": "health", "comparison": "lt", "value": 60.5}
forever = {"subject": "self", "metric": "remaining", "effect": "buff", "name": "锻炎灵识", "comparison": "gt", "value": 5.1}
missing = {**forever, "subject": "boss", "name": "状态不存在", "comparison": "eq", "value": 0}
verify_checks([health_false, forever, missing], "all", "冰锥术")
verify_checks([health_false, forever, missing], "any", "静气凝神", boss_attacks=True)
verify_checks([forever, missing], "all", "静气凝神")
verify_checks([{**health_false, "subject": "anyAlly", "negate": True}], "all", "静气凝神")
verify_checks([condition("anyMember","锻炎灵识"),condition("anyMember","魔力淬炼")], "all", "冰锥术", same=True)
verify_checks([condition("anyMember","锻炎灵识"),condition("anyMember","魔力淬炼")], "all", "静气凝神")
print("PASS: health, remaining time, all/any, nobody-needs-heal and same-member parity")

short_gear = deepcopy(equipment)
short_gear["forge"]["triggerEnabled"] = True
short_gear["forge"]["triggerEffects"] = [{
    "name": "短效增益", "triggerType": "magic", "probability": 100,
    "effect": {"kind": "buff", "type": "magic", "recipient": "self", "baseValue": 1,
               "duration": 2, "maxStacks": 1,
               "conversions": [{"target": "magic", "enabled": True, "coefficients": {}}]},
}]
short_group = deepcopy(group)
short_case = short_group["subgroups"][0]["skills"][0]["decision"]["cases"][0]
short_case["checks"] = [
    condition("self", "短效增益"),
    {"subject": "self", "metric": "remaining", "effect": "buff", "name": "短效增益",
     "comparison": "lte", "value": 0.5},
]
short_groups = {**groups, "g": validate_group(short_group)}
reference = SingleBattle(config, short_gear, skills, short_groups, seed=seed)
report = reference.run()
releases = [
    event["skill_name"] for frame in report["timeline"] for event in frame["events"]
    if event["type"] == "skill_released" and event["character"] == 1
]
assert releases == ["冰锥术", "静气凝神", "纯攻击"], releases
arrays, _, _ = prepare(config, short_gear, skills, short_groups)
rng = np.array(random.Random(seed).getstate()[1], dtype=np.uint32)
assert np.allclose(battle(*arrays, rng)[2], report["character_damage"])
print("PASS: finite buff countdown at exactly 0.5 seconds triggers the next action")



# Provenance stays attached to each application, including genuine zero-layer sources.
from engine.runtime.buffs import apply_named_buff, expire_buffs
from engine.runtime.status_checks import status_checks_match

snapshot_config = deepcopy(config)
for character in snapshot_config["characters"]:
    character["equipment"] = {}
model = SingleBattle(snapshot_config, {}, skills, groups, seed=seed)
state = model.state
def add_snapshot_buff(name, target, duration=15):
    apply_named_buff(
        state, name=name, source_index=2, target_indices=[target],
        conversions={"magic": {}}, base_values={"magic": 1},
        now=state.time, duration=duration, max_stacks=2 if name == "魔力淬炼" else 1,
    )
def source_matches(level):
    return status_checks_match(model, 1, {"checks": [{
        "subject": "self", "effect": "buff", "name": "锻炎灵识",
        "metric": "sourceLayers", "comparison": "eq", "value": level,
    }]})[0]
assert not source_matches(0)
add_snapshot_buff("锻炎灵识", 1)
assert source_matches(0)
add_snapshot_buff("魔力淬炼", 2, 1)
assert source_matches(0)
add_snapshot_buff("锻炎灵识", 1)
assert source_matches(1)
add_snapshot_buff("魔力淬炼", 2, 1)
assert source_matches(1)
add_snapshot_buff("锻炎灵识", 1)
assert source_matches(2)
expire_buffs(state, 1)
assert source_matches(2)
add_snapshot_buff("锻炎灵识", 1)
assert source_matches(0)
expire_buffs(state, 16)
assert not source_matches(0)
print("PASS: forge source layers 0/1/2, later source changes, refresh, expiry and missing-state distinction")


# "All" checks every living enabled member, including the actor.
verify_checks(
    [dict(condition("anyMember", "锻炎灵识"), match="all")], "all", "冰锥术",
)
verify_checks(
    [dict(condition("anyMember", "未获得的状态", "eq", 0), match="all")], "all", "静气凝神",
)
verify_checks(
    [dict(subject="anyMember", metric="health", comparison="gte", value=100, match="all")],
    "all", "静气凝神", boss_attacks=True,
)
from engine.runtime.status_checks import status_checks_match
empty_model = SingleBattle(config, equipment, skills, groups, seed=seed)
for member in empty_model.state.characters:
    member.alive = False
assert not status_checks_match(empty_model, 1, {"checks": [
    dict(condition("anyMember", "未获得的状态", "eq", 0), match="all"),
]})[0]
print("PASS: all living members, partial match rejection, disabled exclusion, empty range and Python/Numba parity")
