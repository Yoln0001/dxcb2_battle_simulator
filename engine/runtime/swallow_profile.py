"""Compact per-battle samples for observed periodic-kill order filters."""
import numpy as np
from .initialization import BattleConfigurationError


def validate_order(order):
    if not isinstance(order, list) or len(order) != 4 or any(
        value is not None and (type(value) is not int or not 0 <= value <= 4)
        for value in order
    ):
        raise BattleConfigurationError("吞人筛选应包含四项：不限、未发生或出战第1～4位")
    return order


class SwallowProfile:
    def __init__(self, count, settings, effects, coverage):
        self.order = np.zeros((count, 4), dtype=np.uint8)
        self.columns = {
            "passed": np.zeros(count, dtype=bool),
            "failure_kind": np.zeros(count, dtype=np.uint8),
            "duration": np.zeros(count),
        }
        for flag, key, shape, dtype in (
            ("damage", "total_damage", (), float),
            ("characterDamage", "character_damage", (4,), float),
            ("survival", "character_alive", (4,), bool),
            ("survival", "all_alive", (), bool),
            ("attacks", "attack_counts", (4, 2), np.uint32),
        ):
            if settings[flag] or key == "total_damage" and settings["percentiles"]:
                self.columns[key] = np.zeros((count, *shape), dtype=dtype)
        self.effect_keys = [list(row) for row in effects] if settings["effects"] else []
        self.effect_counts = [np.zeros((count, len(row)), dtype=np.uint32) for row in self.effect_keys]
        self.coverage = [np.zeros((count, row["max_stacks"] + 1)) for row in coverage]
        self.warnings = set()

    def add(self, index, result):
        order = result.get("swallow_order", ())[:4]
        self.order[index, :len(order)] = order
        for key, column in self.columns.items():
            value = result.get(key)
            if value is not None:
                column[index] = value
        for position, keys in enumerate(self.effect_keys):
            actual = {
                (r["slot"], r["equipment_id"], r["name"], r["trigger_type"], r["kind"]): r["count"]
                for r in result["effect_counts"][position]
            }
            self.effect_counts[position][index] = [actual.get(key, 0) for key in keys]
        for column, values in zip(self.coverage, result.get("buff_coverage", ())):
            column[index] = values[:column.shape[1]]
        self.warnings.update(result["warnings"])

    def matching(self, order):
        validate_order(order)
        mask = np.ones(len(self.order), dtype=bool)
        for position, value in enumerate(order):
            if value is not None:
                mask &= self.order[:, position] == value
        return np.flatnonzero(mask)

    def results(self, indices):
        for index in indices:
            yield {
                **{key: column[index].tolist() for key, column in self.columns.items()},
                "swallow_order": self.order[index].tolist(),
                "effect_counts": [
                    [dict(zip(("slot", "equipment_id", "name", "trigger_type", "kind"), key), count=int(value))
                     for key, value in zip(keys, column[index])]
                    for keys, column in zip(self.effect_keys, self.effect_counts)
                ],
                "buff_coverage": [column[index] for column in self.coverage],
                "warnings": list(self.warnings),
            }
