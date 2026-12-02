from pathlib import Path
import copy, random, runpy, sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import numpy as np
from backend.skills.store import validate_skill, ATTRS, TARGETS
from engine.runtime.boss_simulation import BossBattle
from backend.api.bosses import validate_item as validate_boss
from engine.runtime.simulation import SingleBattle
from engine.runtime.compiled.prepare import prepare
from engine.runtime.compiled.kernel import battle

fixture = runpy.run_path(str(Path(__file__).with_name("verify_action_event_groups.py")))
config = copy.deepcopy(fixture["config"])
config["target"]["attributes"] = {"strength": 100, "technique": 80}
config["characters"][0]["equipment"] = {}
groups = {"g": fixture["group"]}
for kind, attribute, name in [("weakness", "strength", "虚弱"), ("fear", "technique", "恐惧")]:
    skill = copy.deepcopy(fixture["skill"])
    skill.update(schemaVersion=1, id="fire", raceBonus={"race": "none", "multiplier": 0})
    skill["coefficients"] = {k: 100 if k == "magic" else 0 for k in ATTRS + ["weaponPower"]}
    skill["effect"] = {
        "kind": "debuff",
        "type": kind,
        "applicationRate": 100,
        "baseValue": 10,
        "duration": 1,
        "coefficients": {k: 0.2 if k == "magic" else 0 for k in TARGETS},
    }
    skill = validate_skill(skill)
    skills = {"fire": skill}
    engine = SingleBattle(config, {}, skills, groups, seed=1)
    source = engine.state.characters[0]
    engine.apply_debuff(source, "Test", skill["effect"], source.stats)
    assert (
        engine.state.target["attributes"][attribute]
        == config["target"]["attributes"][attribute] - 30
    )
    weaker = copy.deepcopy(skill["effect"])
    weaker["baseValue"] = 5
    weaker["coefficients"] = dict.fromkeys(TARGETS, 0)
    engine.apply_debuff(source, "Replacement", weaker, source.stats)
    assert (
        len(engine.boss_debuffs) == 1
        and engine.state.target["attributes"][attribute]
        == config["target"]["attributes"][attribute] - 5
    )
    enormous = copy.deepcopy(weaker)
    enormous["baseValue"] = 1000
    engine.apply_debuff(source, "Clamp", enormous, source.stats)
    assert engine.state.target["attributes"][attribute] == 1
    result = engine.run()
    expired = next(f for f in result["timeline"] if f["time"] == 1)
    assert (
        expired["snapshot"]["target_attributes"][attribute]
        == config["target"]["attributes"][attribute]
    )
    assert config["target"]["attributes"] == {"strength": 100, "technique": 80}
    for immunity in (
        "immuneNegativeEffects",
        "immuneWeakness" if kind == "weakness" else "immuneFear",
    ):
        cfg = copy.deepcopy(config)
        cfg["target"][immunity] = True
        immune = SingleBattle(cfg, {}, skills, groups, seed=1)
        immune.apply_debuff(
            immune.state.characters[0], "Immune", skill["effect"], immune.state.characters[0].stats
        )
        assert not immune.boss_debuffs
    result = SingleBattle(config, {}, skills, groups, seed=1).run()
    applied = next(
        e for f in result["timeline"] for e in f["events"] if e["type"] == "target_debuff_applied"
    )
    assert applied["name"] == name and applied["attribute"] == attribute and applied["amount"] == 30
    arrays, _, _ = prepare(config, {}, skills, groups)
    output = battle(*arrays, np.array(random.Random(1).getstate()[1], dtype=np.uint32))
    assert np.allclose(output[2], result["character_damage"])
print(
    "PASS: weakness/fear validation, formula, overwrite, minimum-one clamp, expiry restoration, immunity, snapshots and compiled parity"
)

for kind, attribute, immunity, damage_type in (
    ("armorDecay", "armor", "immuneArmorDecay", "physical"),
    ("resistanceDecay", "resistance", "immuneResistanceDecay", "magic"),
):
    cfg = copy.deepcopy(config)
    cfg["battle"]["duration"] = 5
    cfg["target"].update(armor=100, resistance=100)
    cfg["target"]["selectedBoss"] = {
        "attributes": {"strength": 100, "speed": 1000},
        "skillGroup": {"skills": [{
            "id": "boss", "name": "Boss攻击", "damageType": "physical",
            "targeting": "single", "cooldown": 10, "baseValue": 1,
            "hitRate": 100, "criticalRate": 0, "coefficients": {}, "effect": None,
        }]},
    }
    first = copy.deepcopy(fixture["skill"])
    first.update(
        schemaVersion=1, id="fire", damageType=damage_type,
        raceBonus={"race": "none", "multiplier": 0},
        coefficients={k: int(k == "magic") for k in ATTRS + ["weaponPower"]},
        effect={
            "kind": "debuff", "type": kind, "applicationRate": 110,
            "baseValue": 50, "duration": 2,
            "coefficients": {k: 0.2 if k == "magic" else 0 for k in TARGETS},
        },
    )
    first = validate_skill(first)
    skills = {"fire": first, "follow": {**first, "id": "follow", "effect": None}}
    decay_groups = copy.deepcopy(groups)
    nodes = decay_groups["g"]["subgroups"][0]["skills"]
    nodes[0]["next"] = "follow"
    nodes.append({"id": "follow", "skillId": "follow", "next": "follow"})

    expected_damage = [100 / 3, 62.5, 100 / 3]
    for use_boss in (False, True):
        engine_class = BossBattle if use_boss else SingleBattle
        engine = engine_class(cfg, {}, skills, decay_groups, seed=1)
        result = engine.run()
        events = [e for frame in result["timeline"] for e in frame["events"]]
        assert np.allclose([e["damage"] for e in events if e["type"] == "skill_damage"], expected_damage)
        applied = next(e for e in events if e["type"] == "target_debuff_applied")
        assert applied["attribute"] == attribute and applied["amount"] == 70
        assert any(f["snapshot"]["target_attributes"].get(attribute) == 30 for f in result["timeline"])
        assert engine.state.target[attribute] == 100
        prepared = prepare(cfg, {}, skills, decay_groups, boss_attacks=use_boss)
        for _ in range(2):
            rng = np.array(random.Random(1).getstate()[1], dtype=np.uint32)
            out = battle(*prepared[0], rng, prepared[3] if use_boss else None)
            assert np.allclose(out[2], result["character_damage"])
    assert cfg["target"][attribute] == 100

    engine = SingleBattle(cfg, {}, skills, decay_groups, seed=1)
    source = engine.state.characters[0]
    engine.apply_debuff(source, "First", first["effect"], source.stats)
    assert engine.state.target[attribute] == 30
    engine.apply_debuff(source, "Replace", {**first["effect"], "baseValue": 0}, source.stats)
    assert engine.state.target[attribute] == 80
    engine.apply_debuff(source, "Clamp", {**first["effect"], "baseValue": 1000}, source.stats)
    assert engine.state.target[attribute] == 0

    assert validate_boss({"name": "免疫测试", "targetRules": {immunity: True}})["targetRules"][immunity]
    cfg["target"][immunity] = True
    immune_result = SingleBattle(cfg, {}, skills, decay_groups, seed=1).run()
    assert np.isclose(immune_result["character_damage"][0], 100)
    arrays, _, _ = prepare(cfg, {}, skills, decay_groups)
    out = battle(*arrays, np.array(random.Random(1).getstate()[1], dtype=np.uint32))
    assert np.isclose(out[2][0], 100)
print("PASS: armor/resistance decay application, damage, overwrite, clamp, expiry, immunity and Numba/Boss parity")
