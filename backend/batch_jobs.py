"""In-memory local batch jobs; library snapshots never change during a run."""

from threading import Lock, Thread
from multiprocessing import get_context
from engine.runtime.cancellation import SimulationCancelled
from engine.runtime.batch_stats import options
from time import perf_counter
from uuid import uuid4
from engine.runtime.batch import (
    batch_parameters,
    percentile,
    simulate_batch,
)
from engine.runtime.simulation import SingleBattle
from engine.runtime.initialization import BattleConfigurationError

# 超过这个场次时，查询任务不再回传完整伤害列表（100万场约19MB）。
SORTED_DAMAGE_LIMIT = 100000


class BatchJobs:
    def __init__(self):
        self.lock = Lock()
        self.jobs = {}

    def start(self, config, equipment, skills, groups, *, boss_attacks=False, group_count=None):
        options(config)
        count, _ = batch_parameters(config)
        group_size = None
        if group_count is not None:
            if type(group_count) is not int or group_count < 2:
                raise BattleConfigurationError("分组数量必须为至少2的整数")
            group_size = count
            count = group_count * group_size
            config = {
                **config,
                "battle": {**config["battle"], "simulations": count},
            }
        battle_class = SingleBattle
        if boss_attacks:
            from engine.runtime.boss_simulation import BossBattle

            battle_class = BossBattle
        battle_class(
            config, equipment, skills, groups, seed=config.get("seed"), record_timeline=False
        )
        with self.lock:
            if any(j["status"] == "running" for j in self.jobs.values()):
                raise BattleConfigurationError("已有批量模拟正在运行，请等待完成")
            for key in list(self.jobs)[:-9]:
                self.jobs.pop(key)
            key = uuid4().hex
            self.jobs[key] = {
                "status": "running",
                "completed": 0,
                "total": count,
                "started": perf_counter(),
                "result": None,
                "cancel_event": get_context("spawn").Event(),
            }

        def update(completed, total):
            with self.lock:
                self.jobs[key]["completed"] = completed

        def work():
            try:
                profile = None

                def keep_rank_profile(value):
                    nonlocal profile
                    profile = value

                result = simulate_batch(
                    config,
                    equipment,
                    skills,
                    groups,
                    progress=update,
                    cancel_event=self.jobs[key]["cancel_event"],
                    boss_attacks=boss_attacks,
                    group_size=group_size,
                    on_rank_profile=keep_rank_profile,
                )
                with self.lock:
                    if self.jobs[key]["cancel_event"].is_set():
                        self.jobs[key].update(
                            status="cancelled",
                            elapsed_seconds=perf_counter() - self.jobs[key]["started"],
                        )
                    else:
                        self.jobs[key].update(
                            status="complete",
                            result=result,
                            elapsed_seconds=result["elapsed_seconds"],
                            rank_profile=(profile, config, equipment, skills, groups) if profile is not None else None,
                        )
            except SimulationCancelled:
                with self.lock:
                    self.jobs[key].update(
                        status="cancelled",
                        elapsed_seconds=perf_counter() - self.jobs[key]["started"],
                    )
            except Exception as error:
                with self.lock:
                    self.jobs[key].update(
                        status="failed",
                        error=str(error),
                        elapsed_seconds=perf_counter() - self.jobs[key]["started"],
                    )

        Thread(target=work, daemon=True, name="batch-simulation").start()
        return {"job_id": key, "total": count}

    def get(self, key):
        with self.lock:
            job = self.jobs.get(key)
            if not job:
                raise BattleConfigurationError("批量任务不存在，服务重启会清除任务记录")
            value = {k: v for k, v in job.items() if k not in ("started", "cancel_event", "rank_profile")}
            value["elapsed_seconds"] = job.get("elapsed_seconds", perf_counter() - job["started"])
            result = value.get("result")
            if result and len(result.get("sorted_damage", ())) > SORTED_DAMAGE_LIMIT:
                # 完整伤害列表留在服务端，自定义分位数用percentile()按同一份数据精确计算。
                value["result"] = {k: v for k, v in result.items() if k != "sorted_damage"}
                value["result"]["sorted_damage_omitted"] = True
            return value

    def save_rank_profile(self, key, path):
        with self.lock:
            job = self.jobs.get(key)
            captured = job.get("rank_profile") if job else None
        if captured is None:
            raise BattleConfigurationError("本次模拟没有分位等价属性统计")
        profile, config, equipment, skills, groups = captured
        equipped = {item for character in config["characters"] for item in character["equipment"].values()}
        profile.save(path, {
            "config": config,
            "equipment": {key: equipment[key] for key in equipped if key in equipment},
            "skills": skills,
            "groups": groups,
        })

    def percentile(self, key, percent):
        """用任务保存的完整伤害列表计算分位数，与结果中各分位数的算法相同。"""
        with self.lock:
            job = self.jobs.get(key)
            if not job:
                raise BattleConfigurationError("批量任务不存在，服务重启会清除任务记录")
            if job["status"] != "complete":
                raise BattleConfigurationError("批量任务尚未完成")
            damage = job["result"].get("sorted_damage")
            if damage is None:
                raise BattleConfigurationError("本次模拟未统计伤害分位数")
        return {"percent": percent, "damage": percentile(damage, percent)}

    def cancel(self, key):
        with self.lock:
            job = self.jobs.get(key)
            if not job:
                raise BattleConfigurationError("批量任务不存在")
            if job["status"] == "running":
                job["cancel_event"].set()
        return self.get(key)
