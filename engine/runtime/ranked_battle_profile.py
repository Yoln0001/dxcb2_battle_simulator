"""Per-battle counters kept for the damage-ranked cohort estimator."""

import json
import math
import re
from tempfile import NamedTemporaryFile

import numpy as np

from .initialization import BattleConfigurationError


def effect_key(row):
    return tuple(row[key] for key in ("slot", "equipment_id", "name", "trigger_type", "kind"))


class RankedBattleProfile:
    def __init__(self, count, effects):
        self.effects = [[key for key in role if key[3] in ("physical", "magic")] for role in effects]
        self.columns = []
        offset = 2 * len(self.effects)
        for role in self.effects:
            self.columns.append({key: column for column, key in enumerate(role, offset)})
            offset += len(role)
        self.damage = np.empty(count, dtype=np.float64)
        self.counters = np.zeros((count, offset), dtype=np.uint16)

    def add(self, index, result):
        self.damage[index] = result["total_damage"]
        row = self.counters[index]
        for role, (hits, misses) in enumerate(result["attack_counts"]):
            row[role * 2 : role * 2 + 2] = hits, misses
        for role, effects in enumerate(result["effect_counts"]):
            for effect in effects:
                column = self.columns[role].get(effect_key(effect))
                if column is not None:
                    row[column] += effect["count"]

    def save(self, path, snapshot):
        order = np.argsort(-self.damage, kind="stable")
        metadata = json.dumps({**snapshot, "effects": self.effects}, ensure_ascii=False)
        path.parent.mkdir(parents=True, exist_ok=True)
        temp_path = None
        try:
            with NamedTemporaryFile(dir=path.parent, suffix=".tmp", delete=False) as file:
                temp_path = path.parent / file.name
                np.savez_compressed(
                    file, damage=self.damage[order], counters=self.counters[order], metadata=metadata
                )
            temp_path.replace(path)
        finally:
            if temp_path is not None:
                temp_path.unlink(missing_ok=True)


def record_path(folder, record_id):
    if not re.fullmatch(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", record_id):
        raise BattleConfigurationError("战斗记录编号无效")
    return folder / "battle_rank_profiles" / (record_id + ".npz")


def read_cohort(path, percent):
    if not path.is_file():
        raise BattleConfigurationError("此战斗记录没有分位统计数据")
    with np.load(path, allow_pickle=False) as record:
        snapshot = json.loads(record["metadata"].item())
        damage = record["damage"]
        count = max(1, math.ceil(len(damage) * percent / 100))
        totals = record["counters"][:count].sum(axis=0, dtype=np.uint64).tolist()
    effects = snapshot.pop("effects")
    columns = iter(totals[2 * len(effects):])
    samples = []
    for index, keys in enumerate(effects):
        hits, misses = totals[index * 2 : index * 2 + 2]
        samples.append({
            "hits": hits, "misses": misses,
            "effects": {tuple(key): next(columns) for key in keys},
        })
    return snapshot, samples, {
        "count": count, "total": len(damage),
        "minimumDamage": float(damage[count - 1]),
        "meanDamage": float(damage[:count].mean()),
    }
