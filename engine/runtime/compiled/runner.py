"""Bounded compiled chunks preserve progress, cancellation and result compatibility."""

import time
import numpy as np
import numba
from .kernel import chunk_seeded
from ..cancellation import check_cancelled
from ..batch_stats import ATTACKS, CHAR_DAMAGE, EFFECTS, SURVIVAL


def results(
    arrays, keys, warnings, seeds, workers, metadata, cancel_event=None, boss_data=None,
    *, counters=15, coverage=(), time_distribution=True, damage_stats=True,
):
    threads = min(workers, numba.config.NUMBA_NUM_THREADS)
    numba.set_num_threads(threads)
    metadata.update(engine="numba_njit", worker_count=threads, compilation_seconds=0.0)

    width = max((row[3] + 1 for row in coverage), default=0)
    coverage_table = np.asarray(coverage, dtype=np.int64).reshape((-1, 5)) if coverage else None

    def execute(chunk_seeds):
        return chunk_seeded(*arrays, chunk_seeds, boss_data, counters, coverage_table, width)

    loaded = False
    for begin in range(0, len(seeds), 128):
        check_cancelled(cancel_event)
        # 只把种子交给内核：每场的随机数状态由内核在各线程里生成，与random.Random(seed)相同。
        states = np.array(seeds[begin : begin + 128], dtype=np.int64)
        if not loaded:
            started = time.perf_counter()
            execute(states[:1])
            loaded = True
            metadata["compilation_seconds"] = time.perf_counter() - started
            check_cancelled(cancel_event)
        damage, passed, characters, counts, all_alive, character_alive, end_steps, attack_counts, durations, failure_kinds, swallow_orders = execute(states)
        check_cancelled(cancel_event)
        for offset in range(len(states)):
            effect_counts = [[] for _ in range(4)] if counters & EFFECTS else None
            for p, key in enumerate(keys if effect_counts is not None else ()):
                if counts[offset, p]:
                    c, slot, item_id, name, trigger_type, kind = key
                    effect_counts[c].append(
                        {
                            "slot": slot,
                            "equipment_id": item_id,
                            "name": name,
                            "trigger_type": trigger_type,
                            "kind": kind,
                            "count": int(counts[offset, p]),
                        }
                    )
            yield {
                "total_damage": float(damage[offset]) if damage_stats else None,
                "passed": bool(passed[offset]),
                "failure_kind": int(failure_kinds[offset]),
                "swallow_order": swallow_orders[offset].tolist(),
                "duration": end_steps[offset] / 10 if time_distribution else None,
                "all_alive": bool(all_alive[offset]) if counters & SURVIVAL else None,
                "character_alive": character_alive[offset].tolist() if counters & SURVIVAL else (),
                "character_damage": characters[offset].tolist() if counters & CHAR_DAMAGE else (),
                "effect_counts": effect_counts,
                "attack_counts": attack_counts[offset].tolist() if counters & ATTACKS else (),
                "buff_coverage": durations[offset] if width else (),
                "warnings": warnings,
            }
