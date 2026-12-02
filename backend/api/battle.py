"""战斗接口：开战初始化、单次模拟、批量模拟任务。"""

from contextlib import contextmanager

from fastapi import APIRouter, Request

from .equipment_identity import battle_catalog
from ..skills.store import SkillError
from ..configurations.special import prepare_configuration as prepare_panel
from engine.runtime.initialization import initialize_battle, BattleConfigurationError


def prepare_configuration(payload, library):
    from copy import deepcopy

    payload = deepcopy(payload)
    rows = payload.get("characters", [])
    if not isinstance(rows, list) or not 1 <= len(rows) <= 100:
        raise BattleConfigurationError("角色配置数量无效")
    if sum(c.get("enabled", True) for c in rows) > 4:
        raise BattleConfigurationError("最多4名角色参战")
    if len(rows) != 4:
        rows = [c for c in rows if c.get("enabled", True)]
        while len(rows) < 4:
            rows.append(
                {
                    "name": "空位",
                    "enabled": False,
                    "firstStrike": False,
                    "stats": {},
                    "equipment": {},
                    "contract": "不激活",
                    "job": "",
                    "skillGroup": "",
                }
            )
        payload["characters"] = rows
    return prepare_panel(payload, library)


def equipment_library(request, payload):
    return {item["id"]: item for item in battle_catalog(request, payload)}


def battle_libraries(request, payload):
    """本次请求可用的装备、技能和技能组，均按ID索引。"""
    equipment = equipment_library(request, payload)
    skills = {item["id"]: item for item in request.app.state.skill_store.read()["skills"]}
    groups = {item["id"]: item for item in request.app.state.group_store.read()["groups"]}
    return equipment, skills, groups


@contextmanager
def configuration_errors(status=400):
    """把引擎的配置错误转成接口错误响应。"""
    try:
        yield
    except BattleConfigurationError as error:
        raise SkillError(str(error), status) from error


def has_boss_attacks(payload):
    """所选Boss设置了技能组时模拟包含Boss攻击，否则Boss只作为受击目标（与TAS的判断一致）。"""
    target = payload.get("target")
    target = target if isinstance(target, dict) else {}
    selected = target.get("selectedBoss")
    selected = selected if isinstance(selected, dict) else {}
    group = selected.get("skillGroup") or target.get("skillGroup")
    return isinstance(group, dict) and bool(group.get("entry") and group.get("subgroups"))


router = APIRouter(prefix="/api/battle", tags=["战斗"])


@router.post("/initialize", summary="计算开战装备增幅并返回角色buff记录")
def initialize(payload: dict, request: Request):
    library = equipment_library(request, payload)
    with configuration_errors():
        payload = prepare_configuration(payload, list(library.values()))
        return initialize_battle(payload, library).to_dict()


# “-with-boss”是合并前的旧路径，保留为别名，行为与新路径完全相同。
@router.post("/simulate-single-with-boss", include_in_schema=False)
@router.post(
    "/simulate-single",
    summary="以0.1秒步进执行单次模拟并返回时间表及状态快照；所选Boss有技能组时包含Boss攻击",
)
def simulate(payload: dict, request: Request):
    equipment, skills, groups = battle_libraries(request, payload)
    with configuration_errors():
        payload = prepare_configuration(payload, list(equipment.values()))
        boss_attacks = has_boss_attacks(payload)
        if boss_attacks:
            # Boss战斗依赖Numba模块，只在需要时导入，普通模拟不受影响。
            from engine.runtime.boss_simulation import BossBattle as battle_class
        else:
            from engine.runtime.simulation import SingleBattle as battle_class
        result = battle_class(payload, equipment, skills, groups, seed=payload.get("seed")).run()
        result["boss_attacks"] = boss_attacks
        return result


@router.post("/simulate-batch-with-boss", include_in_schema=False)
@router.post(
    "/simulate-batch",
    summary="启动批量模拟并返回任务编号；所选Boss有技能组时包含Boss攻击",
)
def start_batch(payload: dict, request: Request):
    return _start_batch(payload, request)


@router.post("/simulate-group-pass", summary="启动分组通关模拟，按配置的每组场次运行")
def start_group_pass(payload: dict, request: Request):
    battle = payload.get("battle")
    group_count = battle.get("groupCount") if isinstance(battle, dict) else None
    if type(group_count) is not int or group_count < 2:
        raise SkillError("分组通关模拟至少需要2组")
    return _start_batch(payload, request, group_count)


def _start_batch(payload, request, group_count=None):
    equipment, skills, groups = battle_libraries(request, payload)
    with configuration_errors():
        payload = prepare_configuration(payload, list(equipment.values()))
        return request.app.state.batch_jobs.start(
            payload,
            equipment,
            skills,
            groups,
            boss_attacks=has_boss_attacks(payload),
            group_count=group_count,
        )


def character_equivalence(config, equipment, skills, groups, index, trophy_bonus, observed=None):
    from ..equipment.jobs import normalize_weapon_job
    from engine.runtime.attribute_equivalence import estimate
    from engine.runtime.initialization import nonnegative
    from engine.runtime.simulation import SkillSequence

    character = config["characters"][index]
    profession = normalize_weapon_job(character.get("job", ""))
    primary = {
        "野蛮人": "strength", "战士": "strength", "法师": "magic",
        "圣职": "magic", "潜行者": "speed", "火枪手": "technique",
    }.get(profession)
    if primary is None:
        raise BattleConfigurationError("无法确定该角色的主属性")

    if config.get("configurationType") == "special":
        multiplier = character["specialSources"]["ringBattleMultipliers"][primary]
        trophy_bonus = max(0.0, (multiplier - 1) * 100)
    elif trophy_bonus is not None:
        trophy_bonus = nonnegative(trophy_bonus, "战利品主属性加成")
    else:
        multiplier = character.get("ringBattleMultipliers", {}).get(primary)
        if multiplier is not None:
            trophy_bonus = max(0.0, (multiplier - 1) * 100)

    group = groups.get(character.get("skillGroup"))
    if not group:
        raise BattleConfigurationError("请为角色选择技能组")
    sequence = SkillSequence(group, skills, character["job"])
    attacks = {}
    for skill in sequence.nodes.values():
        if skill["damageType"] in ("physical", "magic"):
            attacks.setdefault(skill.get("id", skill["name"]), skill)
    if not attacks:
        raise BattleConfigurationError("该技能组没有可计算的攻击技能")
    return estimate(config, equipment, index, primary, attacks.values(), trophy_bonus, observed)


@router.post("/attribute-equivalence", summary="计算参战角色的单次出手伤害和属性等价值")
def attribute_equivalence(payload: dict, request: Request):
    equipment, skills, groups = battle_libraries(request, payload)
    with configuration_errors():
        config = prepare_configuration(payload, list(equipment.values()))
        active = [i for i, character in enumerate(config["characters"]) if character.get("enabled")]
        index = payload.get("characterIndex")
        if index is not None:
            if type(index) is not int or index not in active:
                raise BattleConfigurationError("请选择参战角色")
            return character_equivalence(
                config, equipment, skills, groups, index, payload.get("trophyPrimaryBonus")
            )

        overrides = payload.get("trophyPrimaryBonuses", {})
        if not isinstance(overrides, dict):
            raise BattleConfigurationError("战利品主属性加成格式无效")
        results = []
        for index in active:
            try:
                outcome = character_equivalence(
                    config, equipment, skills, groups, index, overrides.get(str(index))
                )
            except (BattleConfigurationError, SkillError) as error:
                outcome = {"error": str(error)}
            results.append({"characterIndex": index, **outcome})
        return {"characters": results}


@router.post("/batch/{job_id}/rank-profile/{record_id}", summary="保存战斗记录的分位统计")
def save_battle_rank_profile(job_id: str, record_id: str, request: Request):
    from engine.runtime.ranked_battle_profile import record_path
    with configuration_errors():
        folder = request.app.state.configuration_store.path.parent
        request.app.state.batch_jobs.save_rank_profile(job_id, record_path(folder, record_id))
        return {"saved": True}


@router.delete("/rank-profile/{record_id}", summary="删除战斗记录的分位统计")
def delete_battle_rank_profile(record_id: str, request: Request):
    from engine.runtime.ranked_battle_profile import record_path
    with configuration_errors():
        folder = request.app.state.configuration_store.path.parent
        record_path(folder, record_id).unlink(missing_ok=True)
        return {"deleted": True}


@router.post("/rank-profile/{record_id}/equivalence", summary="计算战斗记录前指定比例场次的等价属性")
def battle_rank_equivalence(record_id: str, payload: dict, request: Request):
    from engine.runtime.ranked_battle_profile import read_cohort, record_path
    from engine.runtime.initialization import nonnegative

    with configuration_errors():
        percent = nonnegative(payload.get("percent"), "分位数")
        if percent > 100:
            raise BattleConfigurationError("分位数应为0到100%")
        overrides = payload.get("trophyPrimaryBonuses", {})
        if not isinstance(overrides, dict):
            raise BattleConfigurationError("战利品主属性加成格式无效")
        folder = request.app.state.configuration_store.path.parent
        snapshot, samples, summary = read_cohort(record_path(folder, record_id), percent)
        config = snapshot["config"]
        results = []
        for index, character in enumerate(config["characters"]):
            if not character.get("enabled"):
                continue
            try:
                outcome = character_equivalence(
                    config, snapshot["equipment"], snapshot["skills"], snapshot["groups"],
                    index, overrides.get(str(index)), samples[index],
                )
            except (BattleConfigurationError, SkillError) as error:
                outcome = {"error": str(error)}
            results.append({"characterIndex": index, **outcome})
        return {"characters": results, "summary": summary}


@router.get("/batch/{job_id}", summary="查看批量模拟进度和统计结果")
def batch_status(job_id: str, request: Request):
    with configuration_errors(404):
        return request.app.state.batch_jobs.get(job_id)


@router.get("/batch/{job_id}/percentile", summary="按任务保存的完整伤害列表计算自定义分位数")
def batch_percentile(job_id: str, percent: float, request: Request, order: str | None = None):
    if not 0 <= percent <= 100:
        raise SkillError("分位数应为0到100%")
    with configuration_errors(404):
        if order is not None:
            import json
            try:
                order = json.loads(order)
            except (ValueError, TypeError):
                raise BattleConfigurationError("吞人筛选格式无效")
        return request.app.state.batch_jobs.percentile(job_id, percent, order)


@router.post("/batch/{job_id}/swallow-filter", summary="按实际吞人顺序筛选批量结果")
def filter_swallow_order(job_id: str, payload: dict, request: Request):
    with configuration_errors():
        return request.app.state.batch_jobs.filter_order(job_id, payload.get("order"))


@router.post("/batch/{job_id}/cancel", summary="取消批量模拟")
def cancel_batch(job_id: str, request: Request):
    with configuration_errors(404):
        return request.app.state.batch_jobs.cancel(job_id)
