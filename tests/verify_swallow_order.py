"""Observed swallow order parity and exact post-battle cohort statistics."""
import sys, copy, random
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from verify_compiled_core import fixture
from engine.runtime.batch import simulate_batch
from engine.runtime.simulation import SingleBattle
from engine.runtime.batch_stats import ALL_COUNTERS, SWALLOW_ORDER, DEFAULTS
from engine.runtime.initialization import BattleConfigurationError
from backend.batch_jobs import BatchJobs
from engine.runtime.compiled.prepare import prepare
from engine.runtime.compiled.kernel import battle, chunk_seeded
from engine.runtime.compiled.rng import seeded_state

cfg, eq, skills, groups = fixture()
cfg["battle"].update(duration=2, simulations=48)
cfg["battle"]["statistics"] = {"swallowOrder": True}
cfg["target"].update(hitPoint=1e12, partyWipe={"enabled": True, "time": 0.5, "strategy": "random"})
cfg["seed"] = 123
profiles = []
base = simulate_batch(cfg, eq, skills, groups, engine="python", parallel=False, on_order_profile=profiles.append)
profile = profiles[0]
assert all(sorted(row) == [1, 2, 3, 4] for row in profile.order.tolist())
arrays = prepare(cfg, eq, skills, groups)[0]
rng = random.Random(cfg["seed"])
seeds = [rng.randrange(2**53) for _ in range(48)]
reference = []
for seed in seeds:
    b = SingleBattle(cfg, eq, skills, groups, seed=seed, record_timeline=False, counters=31)
    result = b.run()
    reference.append(result)
    plain = SingleBattle(cfg, eq, skills, groups, seed=seed, record_timeline=False).run()
    assert result["total_damage"] == plain["total_damage"]
assert profile.order.tolist() == [r["swallow_order"] for r in reference]
jobs = BatchJobs()
jobs.jobs["test"] = {
    "status": "complete", "started": 0, "result": base, "order_profile": (profile,cfg,eq,skills,groups),
}
for order in ([None]*4, [4,None,None,None], [4,1,None,None], [1,1,None,None], [None,None,None,0]):
    selected = jobs.filter_order("test", order)
    indices = profile.matching(order)
    assert selected["total_battles"] == len(indices)
    if len(indices):
        assert np.isclose(selected["expected_damage"], np.mean([reference[i]["total_damage"] for i in indices]))
        assert np.isclose(jobs.percentile("test", 50, order)["damage"], selected["custom_percentile_damage"])
        for pos, char in enumerate(selected["characters"]):
            assert np.isclose(char["expected_damage"], np.mean([reference[i]["character_damage"][pos] for i in indices]))
assert "order_profile" not in jobs.get("test")
for bad in ([1], [True,None,None,None], [5,None,None,None], "any"):
    try:
        jobs.filter_order("test", bad)
        raise AssertionError(bad)
    except BattleConfigurationError:
        pass
print("PASS: Python observed order, unchanged random results, exact filtered statistics, empty and invalid filters", flush=True)
# Finish-before-first-swallow, missing fourth, full-team wipe, disabled counters.
for duration, hp, strategy, expected in (
    (1.6, 1e12, "random", 3), (0.4, 1, "random", 0), (2,1e12,"all",0),
):
    example = copy.deepcopy(cfg)
    example["battle"]["duration"] = duration
    example["target"].update(hitPoint=hp)
    example["target"]["partyWipe"]["strategy"] = strategy
    samples = []
    example["battle"]["simulations"] = 4
    simulate_batch(example,eq,skills,groups,engine="python",parallel=False,on_order_profile=samples.append)
    assert np.all(np.count_nonzero(samples[0].order,axis=1) == expected), (duration, hp, strategy, samples[0].order)
print("PASS: absent swallows, early victory and full-team wipes", flush=True)
out = chunk_seeded(*arrays, np.array(seeds[:8],dtype=np.int64), counters=31)
assert out[-1].tolist() == profile.order[:8].tolist()
compiled_profiles = []
compiled = simulate_batch(cfg,eq,skills,groups,engine="numba",parallel=False,on_order_profile=compiled_profiles.append)
assert np.array_equal(compiled_profiles[0].order, profile.order)
assert np.isclose(compiled["expected_damage"],base["expected_damage"])
print("PASS: compiled order, statistics and Python parity", flush=True)

# Compact columns preserve equipment counts and all coverage levels.
from engine.runtime.swallow_profile import SwallowProfile
from engine.runtime.batch_stats import options
settings = options(cfg)
settings["buffCoverage"] = True
key = ("accessory1", "item", "buff", "attack", "buff")
compact = SwallowProfile(1, settings, [{key:0},{},{},{}], [{"max_stacks":2}])
sample = dict(reference[0], passed=False, character_alive=[False]*4, all_alive=False,
    effect_counts=[[dict(zip(("slot","equipment_id","name","trigger_type","kind"),key),count=3)],[],[],[]],
    buff_coverage=[[0.5,1.0,0.5]])
compact.add(0,sample)
restored = next(compact.results([0]))
assert restored["effect_counts"][0][0]["count"] == 3
assert restored["buff_coverage"][0].tolist() == [0.5,1.0,0.5]

# The endpoint uses the same filtered samples, including remote percentile queries.
from types import SimpleNamespace
from backend.api.battle import filter_swallow_order, batch_percentile
request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(batch_jobs=jobs)))
assert filter_swallow_order("test", {"order": [4,None,None,None]}, request)["total_battles"] == len(profile.matching([4,None,None,None]))
assert batch_percentile("test", 50, request, "[4,null,null,null]") == jobs.percentile("test", 50, [4,None,None,None])
# Disabled statistics must not require absent columns.
sparse = copy.deepcopy(cfg)
sparse["battle"]["statistics"] = {key: False for key in DEFAULTS}
sparse["battle"]["statistics"]["swallowOrder"] = True
sparse["battle"]["simulations"] = 8
samples = []
sparse_result = simulate_batch(sparse,eq,skills,groups,engine="python",parallel=False,on_order_profile=samples.append)
jobs.jobs["sparse"] = {"status":"complete","started":0,"result":sparse_result,
    "order_profile":(samples[0],sparse,eq,skills,groups)}
slot = int(samples[0].order[0,0])
assert jobs.filter_order("sparse",[slot,None,None,None])["total_battles"] > 0
print("PASS: API filters, cohort percentiles and disabled optional statistics", flush=True)

# Boss attacks may kill teammates before swallowing; only actual periodic kills belong in the order.
from verify_boss_combat import fixture as boss_fixture
boss_cfg, boss_eq, boss_skills, boss_groups = boss_fixture()
boss_cfg["battle"].update(duration=2,simulations=8,statistics={"swallowOrder": True})
boss_cfg["target"]["partyWipe"] = {"enabled":True,"time":0.5,"strategy":"random"}
boss_profiles, compiled_boss_profiles = [], []
boss_result = simulate_batch(boss_cfg,boss_eq,boss_skills,boss_groups,engine="python",parallel=False,
    boss_attacks=True,on_order_profile=boss_profiles.append)
compiled_boss = simulate_batch(boss_cfg,boss_eq,boss_skills,boss_groups,engine="numba",parallel=False,
    boss_attacks=True,on_order_profile=compiled_boss_profiles.append)
assert np.array_equal(boss_profiles[0].order,compiled_boss_profiles[0].order)
assert np.isclose(boss_result["expected_damage"],compiled_boss["expected_damage"])
print("PASS: Boss combat swallow order parity with ordinary attack deaths",flush=True)
