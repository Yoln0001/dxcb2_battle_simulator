"""Branch equipment procs gate jumps after casting, independently for if and else."""
import random
import sys
from copy import deepcopy
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from verify_boss_combat import fixture
from backend.skill_groups.validation import validate_group
from engine.runtime.simulation import SingleBattle
from engine.runtime.compiled.prepare import prepare
from engine.runtime.compiled.kernel import battle

cfg, _, skills, _ = fixture()
cfg["battle"]["duration"] = 3.1
for i, member in enumerate(cfg["characters"]):
    member.update(enabled=i == 0, firstStrike=True, job="寒霜法师")
    member["equipment"] = {"weapon": "heart"} if i == 0 else {}
skills["s"].update(job="寒霜法师", name="冰锥术")
skills["heal"] = dict(skills["s"], name="凝神静气", damageType="none", healingRecipient="self")
condition = dict(equipmentName="影兽之心", effectIndex=0, effectName="幽影启灵")
gear = {"heart": dict(
    id="heart", name="影兽之心", category="weapon", startingBuff={"enabled": False},
    triggerEnabled=True, triggerEffects=[dict(
        name="幽影启灵", triggerType="none", probability=100,
        effect=dict(kind="buff", type="magic", recipient="self", duration=0, maxStacks=5,
                    conversions=[dict(target="magic", enabled=True, coefficients={"magic": 0.12})]),
    )],
)}
group = dict(
    schemaVersion=2, id="g", name="分支触发跳转", job="寒霜法师", entry="n",
    subgroups=[
        dict(id="decide", nextGroup="decide", conditionsEnabled=True, skills=[
            dict(id="n", skillId="s", next="", decision=dict(
                cases=[dict(kind="statusChecks", skillId="heal", nextGroup="attack",
                            checks=[dict(subject="self", metric="health", comparison="gte", value=0)],
                            jumpCondition=condition)],
                elseSkillId="heal", elseNextGroup="attack", elseJumpCondition=None,
            )),
        ]),
        dict(id="attack", nextGroup="attack", skills=[dict(id="a", skillId="s", next="")]),
    ],
)
for use_else in (False, True):
    for probability in (0, 50, 100):
        record = deepcopy(group)
        decision = record["subgroups"][0]["skills"][0]["decision"]
        if use_else:
            decision["cases"][0]["checks"][0].update(comparison="lt", value=0)
            decision["cases"][0]["jumpCondition"] = None
            decision["elseJumpCondition"] = condition
        validated = validate_group(record)
        assert validate_group(validated) == validated
        equipment = deepcopy(gear)
        equipment["heart"]["triggerEffects"][0]["probability"] = probability
        groups = {"g": validated}
        prepared = prepare(cfg, equipment, skills, groups)
        for seed in range(3):
            model = SingleBattle(cfg, equipment, skills, groups, seed=seed)
            result = model.run()
            casts = [event["skill_name"] for frame in result["timeline"] for event in frame["events"]
                     if event["type"] == "skill_released"]
            if probability == 0:
                assert casts == ["凝神静气"] * 3, casts
            if probability == 100:
                assert casts == ["凝神静气", "冰锥术", "冰锥术"], casts
            out = battle(*prepared[0], np.array(random.Random(seed).getstate()[1], np.uint32))
            assert np.allclose(out[2], result["character_damage"])
# A historical shared proc requirement is inherited by both branches.
legacy = deepcopy(group)
legacy_node = legacy["subgroups"][0]["skills"][0]
legacy_node["jumpCondition"] = condition
legacy_node["decision"]["cases"][0].pop("jumpCondition")
legacy_node["decision"].pop("elseJumpCondition")
saved = validate_group(legacy)
assert saved["subgroups"][0]["skills"][0]["decision"]["elseJumpCondition"] == condition
assert saved["subgroups"][0]["skills"][0]["decision"]["cases"][0]["jumpCondition"] == condition
print("PASS: independent if/else proc gates, cast-before-jump, no-proc retry, legacy and Python/Numba parity")

# The footer can explicitly direct a failed proc to a different subgroup.
failed = deepcopy(group)
failed["subgroups"][0]["nextGroup"] = "attack"
equipment = deepcopy(gear)
equipment["heart"]["triggerEffects"][0]["probability"] = 0
saved = validate_group(failed)
model = SingleBattle(cfg, equipment, skills, {"g": saved}, seed=0)
report = model.run()
casts = [event["skill_name"] for frame in report["timeline"] for event in frame["events"]
         if event["type"] == "skill_released"]
assert casts == ["凝神静气", "冰锥术", "冰锥术"], casts
prepared = prepare(cfg, equipment, skills, {"g": saved})
out = battle(*prepared[0], np.array(random.Random(0).getstate()[1], np.uint32))
assert np.allclose(out[2], report["character_damage"])
print("PASS: failed proc uses the explicit footer destination in Python and compiled battles")
