"""Batch statistics using the same combat engine without timeline snapshots."""

import random
import os
import time
import math
from .simulation import SingleBattle
from .batch_stats import ATTACKS, CHAR_DAMAGE, EARLY_DEFEAT, EFFECTS, SURVIVAL, SWALLOW_ORDER, TIMED_WIPE, coverage_entries, options
from .initialization import BattleConfigurationError, nonnegative


BATCH_LIMIT = 1_000_000


def percentile(sorted_values, percent):
    percent = nonnegative(percent, "分位数")
    if percent > 100:
        raise BattleConfigurationError("分位数应为0到100%")
    position = (len(sorted_values) - 1) * (100 - percent) / 100
    low = math.floor(position)
    high = math.ceil(position)
    return sorted_values[low] + (sorted_values[high] - sorted_values[low]) * (position - low)


def batch_parameters(config, *, grouped=False):
    count = config.get("battle", {}).get("simulations", 100)
    if type(count) is not int or count < 1:
        raise BattleConfigurationError("模拟次数必须为正整数")
    if not grouped and count > BATCH_LIMIT:
        raise BattleConfigurationError("模拟次数应为1到1000000的整数")
    custom = nonnegative(config.get("customPercentile", 50), "自定义分位数")
    if custom > 100:
        raise BattleConfigurationError("自定义分位数应为0到100%")
    if nonnegative(config.get("target", {}).get("hitPoint", 0), "目标生命值") <= 0:
        raise BattleConfigurationError("批量模拟需要大于0的目标生命值，以判断达标")
    return count, custom


def summarize_coverage(levels, count):
    total_seconds = sum(levels)
    return {
        "mean_seconds": [seconds / count for seconds in levels],
        "share": [seconds / total_seconds * 100 if total_seconds else 0.0 for seconds in levels],
    }


def simulate_batch(
    config,
    equipment,
    skills,
    groups,
    *,
    progress=None,
    parallel=None,
    workers=None,
    cancel_event=None,
    engine="auto",
    boss_attacks=False,
    group_size=None,
    on_rank_profile=None,
    on_order_profile=None,
    results_source=None,
):
    started = time.perf_counter()
    settings = options(config)
    survival_on = settings["survival"]
    character_damage_on = settings["characterDamage"]
    attacks_on = settings["attacks"]
    effects_on = settings["effects"]
    kill_times_on = settings["killTimes"]
    compare_time = settings["timeComparison"]
    damage_on = settings["damage"]
    percentiles_on = settings["percentiles"]
    rank_on = settings["rankEquivalence"] and on_rank_profile is not None
    counters = (
        CHAR_DAMAGE * character_damage_on + EFFECTS * (effects_on or rank_on)
        + ATTACKS * (attacks_on or rank_on) + SURVIVAL * survival_on
        + SWALLOW_ORDER * settings["swallowOrder"]
    )
    count, custom = batch_parameters(config, grouped=group_size is not None or results_source is not None)
    if group_size is not None and (
        type(group_size) is not int or group_size < 1 or count % group_size
    ):
        raise BattleConfigurationError("总场次必须是每组场次的整数倍")
    group_passed = False
    passed_groups = 0
    first_group_kill = None
    group_kills_by_time = {} if group_size is not None and kill_times_on else None
    seed = config.get("seed")
    battle_class = SingleBattle
    if boss_attacks:
        from .boss_simulation import BossBattle

        battle_class = BossBattle
    # Validate with the same constructor before running.
    battle_class(config, equipment, skills, groups, seed=seed, record_timeline=False)
    seed = seed if seed is not None else random.SystemRandom().randrange(2**53)
    rng = random.Random(seed)
    coverage = coverage_entries(config, equipment) if settings["buffCoverage"] else ()
    coverage_totals = [[0.0] * (row["max_stacks"] + 1) for row in coverage]
    damage = []
    damage_total = 0.0
    damage_min = math.inf
    damage_max = -math.inf
    passed = 0
    kills_by_time = {}
    by_time = {}
    deadline = config.get("battle", {}).get("duration", 200)
    attacks = [[0, 0] for _ in range(4)]
    all_alive = 0
    early_defeats = 0
    timed_wipes = 0
    char_survived = [0] * 4
    char_damage = [0.0] * 4
    effects = [{} for _ in range(4)]
    warnings = set()
    for i, row in enumerate(config["characters"]):
        if not (effects_on or rank_on) or not row["enabled"]:
            continue
        for slot in ("weapon", "armor", "accessory1", "accessory2", "stone"):
            item = equipment.get(row["equipment"].get(slot))
            if item and item.get("triggerEnabled"):
                for effect in item.get("triggerEffects", []):
                    if effect.get("effect"):
                        key = (
                            slot,
                            item["id"],
                            effect["name"] or item["name"],
                            effect["triggerType"],
                            effect["effect"]["kind"],
                        )
                        effects[i].setdefault(key, 0)
    profile = None
    if rank_on:
        from .ranked_battle_profile import RankedBattleProfile

        profile = RankedBattleProfile(count, effects)
    worker_count = min(32, max(1, (os.cpu_count() or 1) - 2)) if workers is None else workers
    if type(worker_count) is not int or not 1 <= worker_count <= 32:
        raise BattleConfigurationError("并行进程数应为1到32")
    metadata = {"engine": "python", "compilation_seconds": 0.0}
    compiled = None
    if engine not in ("auto", "python", "numba"):
        raise BattleConfigurationError("未知批量计算内核")
    if engine != "python":
        try:
            # prepare本身不依赖Numba，这里先确认已安装，缺失时才能正确回退到Python内核。
            from importlib.util import find_spec

            if find_spec("numba") is None:
                raise ImportError("numba")
            from .compiled.prepare import prepare, UnsupportedConfiguration

            coverage_table = []
            compiled = prepare(
                config, equipment, skills, groups, boss_attacks=boss_attacks,
                coverage=coverage, coverage_table=coverage_table if coverage else None,
            )
        except ImportError:
            if engine == "numba":
                raise BattleConfigurationError("Numba未安装，请安装项目requirements.txt")
            warnings.add("Numba不可用，本次使用Python批量计算。")
        except UnsupportedConfiguration as error:
            if engine == "numba":
                raise BattleConfigurationError(str(error)) from error
            warnings.add("此配置暂不支持编译内核，使用Python：" + str(error))
    use_parallel = (count >= 500 if parallel is None else parallel) and worker_count > 1

    def serial_results():
        for _ in range(count):
            battle = battle_class(
                config, equipment, skills, groups, seed=rng.randrange(2**53),
                record_timeline=False, counters=counters, coverage=coverage,
            )
            result = battle.run(cancel_event=cancel_event)
            result["passed"] = (
                battle.state.target_current_hp is not None and battle.state.target_current_hp <= 0
            )
            if survival_on:
                result["character_alive"] = (
                    battle.survival_at_all_kill
                    if battle.survival_at_all_kill is not None
                    else [c.enabled and c.alive for c in battle.state.characters]
                )
                result["all_alive"] = len(result["character_alive"]) == 4 and all(
                    result["character_alive"]
                )
            yield result

    if results_source is not None:
        results = results_source
    elif compiled is not None:
        from .compiled.runner import results as compiled_results

        seeds = [rng.randrange(2**53) for _ in range(count)]
        arrays, keys, compiled_warnings = compiled[:3]
        boss_data = compiled[3] if boss_attacks else None
        results = compiled_results(
            arrays,
            keys,
            compiled_warnings,
            seeds,
            worker_count if parallel is not False else 1,
            metadata,
            cancel_event,
            boss_data=boss_data,
            counters=counters,
            coverage=coverage_table,
            time_distribution=kill_times_on,
            damage_stats=damage_on or percentiles_on or rank_on,
        )
    elif use_parallel and not boss_attacks:
        from .batch_workers import parallel_results

        seeds = [rng.randrange(2**53) for _ in range(count)]
        results = parallel_results(
            config, equipment, skills, groups, seeds, worker_count, cancel_event=cancel_event,
            counters=counters, coverage=coverage,
        )
    else:
        results = serial_results()
    order_profile = None
    if settings["swallowOrder"] and on_order_profile is not None:
        from .swallow_profile import SwallowProfile
        order_profile = SwallowProfile(count, settings, effects, coverage)
    for run, result in enumerate(results):
        from .cancellation import check_cancelled

        check_cancelled(cancel_event)
        if profile is not None:
            profile.add(run, result)
        if order_profile is not None:
            order_profile.add(run, result)
        if percentiles_on:
            damage.append(result["total_damage"])
        elif damage_on:
            value = result["total_damage"]
            damage_total += value
            damage_min = min(damage_min, value)
            damage_max = max(damage_max, value)
        passed += result["passed"]
        if not result["passed"]:
            early_defeats += result["failure_kind"] == EARLY_DEFEAT
            timed_wipes += result["failure_kind"] == TIMED_WIPE
        bucket = None
        if kill_times_on:
            moment = result["duration"] if result["passed"] else deadline
            if result["passed"]:
                kills_by_time[moment] = kills_by_time.get(moment, 0) + 1
            if compare_time:
                bucket = by_time.get(moment)
                if bucket is None:
                    bucket = by_time[moment] = {
                        "count": 0,
                        "survived": [0] * 4,
                        "damage": [0.0] * 4,
                        "attacks": [[0, 0] for _ in range(4)],
                        "effects": [{} for _ in range(4)],
                    }
                    if coverage:
                        bucket["buff_coverage"] = [[0.0] * len(levels) for levels in coverage_totals]
                bucket["count"] += 1
        if group_size is not None:
            if result["passed"]:
                group_passed = True
                if group_kills_by_time is not None and (
                    first_group_kill is None or moment < first_group_kill
                ):
                    first_group_kill = moment
            if (run + 1) % group_size == 0:
                passed_groups += int(group_passed)
                group_passed = False
                if first_group_kill is not None:
                    group_kills_by_time[first_group_kill] = (
                        group_kills_by_time.get(first_group_kill, 0) + 1
                    )
                    first_group_kill = None
        if survival_on:
            all_alive += result["all_alive"]
            for i, alive in enumerate(result["character_alive"]):
                char_survived[i] += int(alive)
                if bucket is not None:
                    bucket["survived"][i] += int(alive)
        warnings.update(result["warnings"])
        if character_damage_on:
            for i, value in enumerate(result["character_damage"]):
                char_damage[i] += value
                if bucket is not None:
                    bucket["damage"][i] += value
        if attacks_on:
            for i, (hits, misses) in enumerate(result["attack_counts"]):
                attacks[i][0] += hits
                attacks[i][1] += misses
                if bucket is not None:
                    bucket["attacks"][i][0] += hits
                    bucket["attacks"][i][1] += misses
        if coverage:
            for index, (totals, seconds) in enumerate(zip(coverage_totals, result["buff_coverage"])):
                bucket_levels = bucket["buff_coverage"][index] if bucket is not None else None
                for level in range(len(totals)):
                    duration = float(seconds[level])
                    totals[level] += duration
                    if bucket_levels is not None:
                        bucket_levels[level] += duration
        for i, rows in enumerate(result["effect_counts"] if effects_on else ()):
            for effect in rows:
                key = (
                    effect["slot"],
                    effect["equipment_id"],
                    effect["name"],
                    effect["trigger_type"],
                    effect["kind"],
                )
                effects[i][key] = effects[i].get(key, 0) + effect["count"]
                if bucket is not None:
                    time_effects = bucket["effects"][i]
                    time_effects[key] = time_effects.get(key, 0) + effect["count"]
        if progress:
            progress(run + 1, count)
    if percentiles_on:
        damage.sort()
        if damage_on:
            damage_total = math.fsum(damage)
            damage_min, damage_max = damage[0], damage[-1]
    characters = []
    for i, row in enumerate(config["characters"]):
        characters.append(
            {
                **({
                    "survived_battles": char_survived[i],
                    "survival_rate": char_survived[i] / count * 100 if row["enabled"] else None,
                } if survival_on else {}),
                "index": i + 1,
                "job": row["job"],
                "enabled": row["enabled"],
                **({"expected_damage": char_damage[i] / count} if character_damage_on else {}),
                **({"hits": attacks[i][0], "misses": attacks[i][1]} if attacks_on else {}),
                "effects": [
                    {
                        "slot": key[0],
                        "equipment_id": key[1],
                        "equipment_name": equipment[key[1]]["name"],
                        "name": key[2],
                        "trigger_type": key[3],
                        "kind": key[4],
                        "mean_count": value / count,
                    }
                    for key, value in (effects[i].items() if effects_on else ())
                ],
            }
        )
    survival = {"all_alive_battles": all_alive, "all_alive_rate": all_alive / count * 100} if survival_on else {}
    grouping = {}
    if group_size is not None:
        total_groups = count // group_size
        grouping = {
            "group_pass": {
                "size": group_size,
                "total": total_groups,
                "passed": passed_groups,
                "rate": passed_groups / total_groups * 100,
            }
        }
    time_details = []
    cumulative_wins = 0
    cumulative_count = 0
    cumulative_survived = [0] * 4
    cumulative_damage = [0.0] * 4
    cumulative_attacks = [[0, 0] for _ in range(4)]
    cumulative_effects = [dict.fromkeys(row, 0) if effects_on else {} for row in effects]
    cumulative_coverage = [[0.0] * len(levels) for levels in coverage_totals] if by_time else []
    for moment, bucket in sorted(by_time.items()):
        size = bucket["count"]
        cumulative_count += size
        cumulative_wins += kills_by_time.get(moment, 0)
        for i in range(4):
            cumulative_survived[i] += bucket["survived"][i]
            cumulative_damage[i] += bucket["damage"][i]
            for outcome in range(2):
                cumulative_attacks[i][outcome] += bucket["attacks"][i][outcome]
            for key, value in bucket["effects"][i].items():
                cumulative_effects[i][key] += value
        for totals, levels in zip(cumulative_coverage, bucket.get("buff_coverage", ())):
            for level, seconds in enumerate(levels):
                totals[level] += seconds
        time_details.append({
            "time": moment,
            "count": size,
            "cumulative_wins": cumulative_wins,
            "cumulative_count": cumulative_count,
            **({"buff_coverage": [
                summarize_coverage(levels, cumulative_count) for levels in cumulative_coverage
            ]} if cumulative_coverage else {}),
            "characters": [
                {
                    "survival_rate": cumulative_survived[i] / cumulative_count * 100,
                    "expected_damage": cumulative_damage[i] / cumulative_count,
                    "hits": cumulative_attacks[i][0],
                    "misses": cumulative_attacks[i][1],
                    "effect_means": [
                        value / cumulative_count for value in cumulative_effects[i].values()
                    ],
                }
                for i in range(4)
            ],
        })
    coverage_summary = [
        {**row, **summarize_coverage(levels, count)} for row, levels in zip(coverage, coverage_totals)
    ]
    if profile is not None:
        on_rank_profile(profile)
    if order_profile is not None:
        on_order_profile(order_profile)
    return {
        **grouping,
        "rank_equivalence_available": profile is not None,
        **survival,
        **({"buff_coverage": coverage_summary} if coverage_summary else {}),
        "statistics": settings,
        **({"swallow_order": {"available": True}} if settings["swallowOrder"] else {}),
        "boss_attacks": boss_attacks,
        "engine": metadata["engine"],
        "compilation_seconds": metadata["compilation_seconds"],
        "worker_count": metadata.get("worker_count", worker_count if use_parallel else 1),
        "elapsed_seconds": time.perf_counter() - started,
        "total_battles": count,
        "passed_battles": passed,
        "pass_rate": passed / count * 100,
        "failure_breakdown": {
            "timeout": count - passed - early_defeats,
            "early_defeat": early_defeats,
            "timed_wipe": timed_wipes,
        },
        **({"kill_time_distribution": {
            "kills": sorted(kills_by_time.items()),
            **({"group_kills": sorted(group_kills_by_time.items())}
               if group_kills_by_time is not None else {}),
            "deadline": deadline,
            "details": time_details,
            "undefeated": count - passed,
        }} if kill_times_on else {}),
        "seed": seed,
        **({
            "expected_damage": damage_total / count,
            "max_damage": damage_max,
            "min_damage": damage_min,
        } if damage_on else {}),
        **({"percentiles": {
            "1": percentile(damage, 1),
            "5": percentile(damage, 5),
            "10": percentile(damage, 10),
        },
        "custom_percentile": custom,
        "custom_percentile_damage": percentile(damage, custom),
        "sorted_damage": damage} if percentiles_on else {}),
        "characters": characters,
        "warnings": sorted(warnings),
        "qualification": "在设定时间内击败目标",
        "quantile_method": "按伤害从高到低排列，线性插值（0%为最高，100%为最低）",
    }
