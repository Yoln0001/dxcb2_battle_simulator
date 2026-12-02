"""Verify constitution contract start effects, direct-heal stacks, and engine parity."""
import random
import sys
from copy import deepcopy
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.contracts.store import presets
from engine.runtime.boss_simulation import BossBattle
from engine.runtime.compiled.kernel import battle
from engine.runtime.compiled.prepare import prepare
from engine.runtime.health import apply_ally_healing, reduce_ally_recovery
from engine.runtime.simulation import SingleBattle

skill = {
    "job": "法师",
    "name": "测试群疗",
    "damageType": "none",
    "healingRecipient": "allAllies",
    "cooldown": 0,
    "coefficients": {"magic": 0.1},
    "effect": None,
}
group = {
    "job": "法师",
    "entry": "n",
    "subgroups": [
        {"id": "sub", "nextGroup": "sub", "skills": [{"id": "n", "skillId": "s", "next": ""}]}
    ],
}
boss = {
    "attributes": {"strength": 100, "speed": 10000},
    "skillGroup": {"skills": [{
        "id": "hit", "name": "测试物理攻击", "damageType": "physical",
        "targeting": "all", "cooldown": 1, "baseValue": 170, "hitRate": 100,
        "criticalRate": 0, "coefficients": {}, "effect": None,
    }]},
}
catalog = {}, {"s": skill}, {"g": group}
base = {
    "seed": 3,
    "battle": {"duration": 6, "simulations": 1},
    "target": {"hitPoint": 1e9, "speed": 10000, "selectedBoss": boss},
    "characters": [{
        "enabled": i < 2, "job": "法师", "firstStrike": True,
        "stats": {"magic": 100, "strength": 1, "speed": 10000, "constitution": 100},
        "equipment": {}, "skillGroup": "g",
    } for i in range(4)],
}
for name in ("安详女神", "吸血伯爵", "月之宗主"):
    config = deepcopy(base)
    contract = next(item for item in presets() if item["archetype"] == name)
    owner = config["characters"][0]
    owner.update(
        selectedContract={**contract, "level": 2, "baseBonus": 0},
        contract=name, negativeEffect="群体脆化",
    )
    model = SingleBattle(config, *catalog, seed=3)
    ally, teammate, reserve, _ = model.state.characters
    assert any(e["type"] == "contract_positive" and e["name"] == name for e in model.state.events)
    assert teammate.stats["physicalTakenMultiplier"] == 1.2
    assert "physicalTakenMultiplier" not in reserve.stats
    if name == "安详女神":
        assert np.isclose(reduce_ally_recovery(model.state, 100, recipient=teammate), 112)
        for _ in range(13):
            apply_ally_healing(model.state, ally, 10)
            apply_ally_healing(model.state, teammate, 10)
        assert ally.contract_heal_stacks == 10
        assert np.isclose(ally.stats["dotTakenMultiplier"], 1.2 * 0.88)
        assert teammate.stats["dotTakenMultiplier"] == 1.2
    elif name == "吸血伯爵":
        assert np.isclose(ally.maximum_hp, 1120) and np.isclose(teammate.current_hp, 1120)
        assert ally.stats["magicSingleLifesteal"] == 6
        assert "magicSingleLifesteal" not in teammate.stats
    else:
        assert np.isclose(ally.stats["physicalTakenMultiplier"], 1.2 * 0.88)
        ally.regeneration_buffs.append({"name": "装备回春", "amount": 15})
        apply_ally_healing(model.state, ally, 10)
        assert ally.regeneration_buffs[1]["next_tick_at"] == 1
        model.state.time = 0.1
        apply_ally_healing(model.state, ally, 10)
        assert ally.contract_heal_stacks == 2
        assert ally.regeneration_buffs[1]["next_tick_at"] == 1.1
        for tick in range(2, 13):
            model.state.time = tick / 10
            apply_ally_healing(model.state, ally, 10)
        normal, moon = ally.regeneration_buffs
        assert normal["amount"] == 15 and moon["next_tick_at"] == 2.2
        assert ally.contract_heal_stacks == 10
        assert np.isclose(moon["amount"], 60)

    for use_boss in (False, True):
        engine = BossBattle if use_boss else SingleBattle
        model = engine(config, *catalog, seed=3)
        prepared = prepare(config, *catalog, boss_attacks=use_boss)
        arrays = prepared[0]
        for unit in model.state.characters[:2]:
            unit.current_hp = 500
            unit.stats["hitPoint"] = 500
            arrays[2][unit.index - 1, 1] = 500
            arrays[0][unit.index - 1, 5] = 500
        result = model.run()
        if name == "月之宗主":
            last_heal = {}
            ticks = []
            for event in model.state.events:
                if event["type"] == "healing" and event["amount"] > 0:
                    last_heal[event["target_character"]] = event["time"]
                if event["type"] == "regeneration" and event["name"] == "月之宗主回春":
                    elapsed = event["time"] - last_heal[event["target_character"]]
                    assert elapsed >= 1 - 1e-9 and np.isclose(elapsed, round(elapsed))
                    ticks.append(event)
            assert ticks
        state = np.array(random.Random(3).getstate()[1], dtype=np.uint32)
        compiled = battle(*arrays, state, prepared[3] if use_boss else None)
        assert np.allclose(compiled[5], [c.current_hp for c in model.state.characters]), (
            name, use_boss, compiled[5], [c.current_hp for c in model.state.characters],
        )
        assert compiled[6].tolist() == [int(c.enabled and c.alive) for c in model.state.characters]
print("PASS: constitution contract level scaling, group negative effects, all three skills, and Python/Numba parity")

