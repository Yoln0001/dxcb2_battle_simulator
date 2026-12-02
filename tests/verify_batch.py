from collections import Counter
from pathlib import Path
from random import Random
import sys, copy

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from engine.runtime.batch import simulate_batch, percentile
from engine.runtime.simulation import SingleBattle

cfg = {
    "seed": 123,
    "battle": {"duration": 3, "simulations": 10},
    "target": {"speed": 100, "hitPoint": 300, "magicVulnerability": 1},
    "characters": [
        {
            "job": "寒霜法师",
            "enabled": i == 0,
            "stats": {
                "constitution": 100,
                "magic": 100,
                "strength": 0,
                "speed": 99,
                "hitRate": 100,
            },
            "equipment": {"accessory1": "item"} if i == 0 else {},
            "skillGroup": "g",
        }
        for i in range(4)
    ],
}
skill = {
    "name": "攻击",
    "job": "寒霜法师",
    "damageType": "magic",
    "cooldown": 0,
    "hitRate": 0,
    "coefficients": {"magic": 1},
    "effect": None,
}
group = {
    "job": "寒霜法师",
    "entry": "n",
    "subgroups": [
        {"id": "sub", "nextGroup": "sub", "skills": [{"id": "n", "skillId": "s", "next": ""}]}
    ],
}
item = {
    "id": "item",
    "name": "装备",
    "category": "accessory",
    "startingBuff": {"enabled": False},
    "triggerEnabled": True,
    "triggerEffects": [
        {
            "name": "额外真伤",
            "triggerType": "magic",
            "probability": 100,
            "effect": {"kind": "magicTrueDamage", "coefficients": {"magic": 1}},
        }
    ],
}
equipment = {"item": item}
skills = {"s": skill}
groups = {"g": group}
progress = []
r = simulate_batch(
    cfg, equipment, skills, groups, progress=lambda done, total: progress.append((done, total))
)
assert r["total_battles"] == 10 and r["passed_battles"] == 10 and r["pass_rate"] == 100
assert r["expected_damage"] == 400 and r["min_damage"] == 400 and r["max_damage"] == 400
assert r["percentiles"] == {"1": 400, "5": 400, "10": 400}
assert r["characters"][0]["expected_damage"] == 400
assert r["characters"][0]["effects"][0]["mean_count"] == 2
assert all(c["expected_damage"] == 0 for c in r["characters"][1:])
assert progress[-1] == (10, 10) and r["elapsed_seconds"] >= 0
assert (
    percentile([0, 100], 1) == 99
    and percentile([0, 100], 5) == 95
    and percentile([0, 100], 10) == 90
)
assert percentile([0, 100], 0) == 100 and percentile([0, 100], 100) == 0
seed = 999
single = SingleBattle(cfg, equipment, skills, groups, seed=seed).run()
compact = SingleBattle(cfg, equipment, skills, groups, seed=seed, record_timeline=False).run()
for key in ["total_damage", "end_reason", "character_damage", "effect_counts"]:
    assert single[key] == compact[key]
assert compact["timeline"] == [] and compact["final_state"] is None
expected_times = {"kills": [(single["duration"], 10)], "deadline": 3, "undefeated": 0}
assert r["characters"][0]["hits"] == 20 and r["characters"][0]["misses"] == 0
distribution = r["kill_time_distribution"]
assert {k: distribution[k] for k in expected_times} == expected_times
bucket, = distribution["details"]
assert bucket["count"] == bucket["cumulative_wins"] == 10
assert bucket["characters"][0]["hits"] == 20
assert bucket["characters"][0]["effect_means"] == [2]
assert bucket["characters"][0]["expected_damage"] == 400
assert simulate_batch(cfg, equipment, skills, groups, engine="python")["kill_time_distribution"] == distribution
cfg["target"]["hitPoint"] = 500
misses = simulate_batch(cfg, equipment, skills, groups)
assert misses["passed_battles"] == 0
assert misses["kill_time_distribution"]["undefeated"] == 10
assert misses["kill_time_distribution"]["details"][0]["time"] == 3
assert misses["kill_time_distribution"]["details"][0]["count"] == 10
item["triggerEffects"][0]["probability"] = 0
r = simulate_batch(cfg, equipment, skills, groups)
assert r["characters"][0]["effects"][0]["mean_count"] == 0
assert sum(c["expected_damage"] for c in r["characters"]) == r["expected_damage"]
cfg["characters"][0]["stats"]["hitRate"] = 0
for engine in ("python", "numba"):
    missed = simulate_batch(cfg, equipment, skills, groups, engine=engine)
    assert missed["characters"][0]["hits"] == 0
    assert missed["characters"][0]["misses"] == 20
    assert missed["kill_time_distribution"]["details"][0]["characters"][0]["misses"] == 20

# Replay the same seed sequence to independently derive the first victory of each group.
cfg["battle"].update(simulations=30, statistics={"timeComparison": False})
cfg["characters"][0]["stats"]["hitRate"] = 45
cfg["target"]["hitPoint"] = 150
rng = Random(cfg["seed"])
wins_in_groups = []
for _ in range(10):
    times = []
    for _ in range(3):
        battle = SingleBattle(cfg, equipment, skills, groups, seed=rng.randrange(2**53))
        single = battle.run()
        if battle.state.target_current_hp <= 0:
            times.append(single["duration"])
    wins_in_groups.append(min(times) if times else None)
expected_group_kills = sorted(Counter(t for t in wins_in_groups if t is not None).items())
assert expected_group_kills and None in wins_in_groups
for engine in ("python", "numba"):
    grouped = simulate_batch(cfg, equipment, skills, groups, engine=engine, group_size=3)
    assert grouped["kill_time_distribution"]["group_kills"] == expected_group_kills
    assert grouped["kill_time_distribution"]["details"] == []
    assert grouped["group_pass"]["passed"] == sum(n for _, n in expected_group_kills)
cfg["battle"]["statistics"]["killTimes"] = False
no_chart = simulate_batch(cfg, equipment, skills, groups, engine="python", group_size=3)
assert "kill_time_distribution" not in no_chart and no_chart["group_pass"] == grouped["group_pass"]

print(
    "PASS: count/pass rate, mean/extrema/linear quantiles, per-character totals, zero-inclusive proc means, elapsed and engine equivalence"
)
