import uuid
from ..skills.store import SkillError, text, number
from ..equipment.jobs import JOB_FAMILIES


def migrate(data):
    if data.get("schemaVersion") != 1:
        return data
    loops = data.get("loops")
    if not isinstance(loops, list) or len(loops) != 2 or not loops[0].get("skills"):
        raise SkillError("旧技能组循环配置无效")
    subgroups = []
    for i, loop in enumerate(loops):
        if not loop.get("skills"):
            continue
        nodes = []
        for j, skill_id in enumerate(loop["skills"]):
            target = (
                f"legacy_{i}_{j + 1}"
                if j + 1 < len(loop["skills"])
                else f"legacy_{1 if loop.get('next') == 'loop2' else 0}_0"
            )
            nodes.append({"id": f"legacy_{i}_{j}", "skillId": skill_id, "next": target})
        subgroups.append({"id": f"legacy_group_{i}", "skills": nodes})
    return dict(data, schemaVersion=2, subgroups=subgroups, entry="legacy_0_0")


TARGET_SELECTIONS = (
    "lowestHp",
    "highestHp",
    "lowestArmor",
    "highestArmor",
    "lowestResistance",
    "highestResistance",
    "random",
)


def target_selection(value):
    if value not in TARGET_SELECTIONS:
        raise SkillError("释放对象选项无效")
    return value


def validate_status_condition(case):
    result = {"kind": "memberStatus", "threshold": 20, "includeSelf": case.get("includeSelf", True)}
    if type(result["includeSelf"]) is not bool:
        raise SkillError("检查对象设置无效")
    for key in ("requiredDebuff", "absentBuff"):
        effect = case.get(key)
        if effect is None:
            result[key] = None
            continue
        if not isinstance(effect, dict):
            raise SkillError("状态条件格式无效")
        result[key] = {
            k: text(effect.get(k), "状态条件" + k) for k in ("type", "skillId", "skillName")
        }
        if key == "requiredDebuff" and result[key]["type"] not in (
            "burn",
            "bleeding",
            "plague",
            "slow",
            "stun",
            "weakness",
            "fear",
            "lifeLoss",
            "strengthDecay",
            "magicDecay",
            "techniqueDecay",
            "speedDecay",
            "armorDecay",
            "resistanceDecay",
        ):
            raise SkillError("负面条件类型无效")
        if key == "absentBuff" and result[key]["type"] not in (
            "strength",
            "magic",
            "technique",
            "speed",
            "armor",
            "resistance",
            "regeneration",
        ):
            raise SkillError("增益条件类型无效")
    if not result.get("requiredDebuff") and not result.get("absentBuff"):
        raise SkillError("请选择至少一个状态条件")
    for key, label in [("recognitionDelay", "状态识别延迟"), ("operationDelay", "操作耗时")]:
        value = number(case.get(key, 0), label, 3600)
        if abs(value * 10 - round(value * 10)) > 1e-8:
            raise SkillError(label + "请按0.1秒填写")
        result[key] = round(value * 10) / 10
    if result["recognitionDelay"] and not result.get("requiredDebuff"):
        raise SkillError("状态识别延迟需要选择指定负面")
    if result["operationDelay"] and case.get("targetSelection") != "matchedMember":
        raise SkillError("操作耗时需要对条件命中的成员释放单体回复技能")
    return result


STATUS_OPERATORS = ("exists", "absent", "lt", "lte", "eq", "gte", "gt", "ne")


def validate_status_checks(case):
    checks = case.get("checks")
    if not isinstance(checks, list) or not 1 <= len(checks) <= 20:
        raise SkillError("每条分支需要1到20个判断")
    logic = case.get("logic", "all")
    same_member = case.get("sameMember", False)
    if logic not in ("all", "any") or type(same_member) is not bool:
        raise SkillError("判断逻辑无效")
    cleaned = []
    for check in checks:
        if not isinstance(check, dict):
            raise SkillError("状态判断格式无效")
        subject = check.get("subject")
        metric = check.get("metric", "layers")
        effect = check.get("effect")
        comparison = check.get("comparison")
        negate = check.get("negate", False)
        if type(negate) is not bool:
            raise SkillError("范围匹配格式无效")
        match = check.get("match", "none" if negate else "some")
        if match not in ("some", "none", "all"):
            raise SkillError("范围匹配方式无效")
        if match != "some" and (same_member or subject not in ("anyAlly", "anyMember")):
            raise SkillError("范围匹配仅用于己方成员且不启用同一成员匹配")
        negate = match == "none"
        if subject not in ("self", "boss", "anyAlly", "anyMember", "position", "job"):
            raise SkillError("状态检查对象无效")
        if metric not in ("health", "layers", "remaining", "sourceLayers") or comparison not in STATUS_OPERATORS:
            raise SkillError("检查项目或比较方式无效")
        if type(negate) is not bool or (negate and (same_member or subject not in ("anyAlly", "anyMember"))):
            raise SkillError("只有任意队友或任意己方成员可选「无人符合」")
        if same_member and subject == "boss":
            raise SkillError("同一成员判断只能检查己方")
        row = {"subject": subject, "metric": metric, "comparison": comparison}
        if negate:
            row["negate"] = True
        if match == "all":
            row["match"] = "all"
        if subject == "position":
            position = check.get("position")
            if type(position) is not int or not 1 <= position <= 4:
                raise SkillError("出战位次应为1到4")
            row["position"] = position
        if subject == "job":
            row["job"] = text(check.get("job"), "队友职业")
        if metric != "health":
            if effect not in ("buff", "debuff"):
                raise SkillError("请选择增益或负面")
            row.update(effect=effect, name=text(check.get("name"), "状态名称"))
            if check.get("source") is not None:
                source = check["source"]
                if not isinstance(source, dict):
                    raise SkillError("指定状态来源无效")
                row["source"] = {
                    key: text(source.get(key), "状态来源" + key)
                    for key in ("type", "skillId", "skillName")
                }
        if metric == "sourceLayers":
            if subject == "boss" or effect != "buff":
                raise SkillError("附加时的来源层数仅支持己方增益")
            row["sourceState"] = text(check.get("sourceState", "魔力淬炼"), "施加者增益名称")
        if comparison in ("exists", "absent"):
            if metric != "layers":
                raise SkillError("血量和剩余时间请选择数值比较")
        else:
            value = check.get("value", check.get("layers"))
            maximum = {"health": 100, "layers": 999, "remaining": 3600, "sourceLayers": 999}[metric]
            value = number(value, "比较值", maximum)
            if metric in ("layers", "sourceLayers") and int(value) != value:
                raise SkillError("比较层数应为整数")
            if metric == "remaining" and abs(value * 10 - round(value * 10)) > 1e-8:
                raise SkillError("剩余时间请按0.1秒填写")
            row["value"] = value
        cleaned.append(row)
    result = {"kind": "statusChecks", "threshold": 20, "checks": cleaned, "logic": logic,
              "sameMember": same_member}
    for key, label in (("recognitionDelay", "状态识别延迟"), ("operationDelay", "操作耗时")):
        value = number(case.get(key, 0), label, 3600)
        if abs(value * 10 - round(value * 10)) > 1e-8:
            raise SkillError(label + "请按0.1秒填写")
        result[key] = round(value * 10) / 10
    if result["recognitionDelay"] and not any(
        row.get("effect") == "debuff" and row["subject"] != "boss" for row in cleaned
    ):
        raise SkillError("状态识别延迟需要至少一个己方负面判断")
    if result["operationDelay"] and case.get("targetSelection") != "matchedMember":
        raise SkillError("操作耗时需要对条件命中的成员释放单体回复技能")
    return result


def status_sources(case, effect):
    legacy = case.get("requiredDebuff" if effect == "debuff" else "absentBuff")
    if legacy:
        yield legacy
    for row in case.get("checks", []):
        if row.get("effect") == effect and row.get("source"):
            yield row["source"]


def wait_seconds(value):
    value = number(value, "等待时间", 3600)
    if value < 0.1:
        raise SkillError("等待时间至少0.1秒")
    return value


def validate_jump_condition(condition):
    if condition is not None:
        if (
            not isinstance(condition, dict)
            or type(condition.get("effectIndex")) is not int
            or condition["effectIndex"] < 0
        ):
            raise SkillError("装备特效跳转条件无效")
        equipment_name = text(condition.get("equipmentName", ""), "条件装备名称", False)
        equipment_id = text(condition.get("equipmentId", ""), "条件装备ID", False)
        if not equipment_name and not equipment_id:
            raise SkillError("请选择条件装备")
        condition = {
            "effectIndex": condition["effectIndex"],
            "effectName": text(condition.get("effectName", ""), "条件特效名称", False),
        }
        if equipment_name:
            condition["equipmentName"] = equipment_name
        if equipment_id:
            condition["equipmentId"] = equipment_id
    return condition


def validate_group(data, generate_id=False):
    if not isinstance(data, dict):
        raise SkillError("技能组格式无效")
    data = migrate(data)
    if data.get("schemaVersion") != 2:
        raise SkillError("技能组版本无效")
    item_id = data.get("id") or ("group_" + str(uuid.uuid4()) if generate_id else "")
    job = text(data.get("job"), "职业")
    if job not in JOB_FAMILIES or JOB_FAMILIES[job] == job:
        raise SkillError("请选择细分职业")
    scope = data.get("scope") or {"kind": "general"}
    if not isinstance(scope, dict) or scope.get("kind") not in ("general", "boss"):
        raise SkillError("技能适用范围无效")
    groups = data.get("subgroups")
    if not isinstance(groups, list) or not groups:
        raise SkillError("至少需要一个子技能组")
    result = []
    group_ids, node_ids = set(), set()
    for group in groups:
        if (
            not isinstance(group, dict)
            or not isinstance(group.get("skills"), list)
            or not group["skills"]
        ):
            raise SkillError("每个子技能组至少需要一个技能")
        group_id = text(group.get("id"), "子技能组ID")
        if group_id in group_ids:
            raise SkillError("子技能组ID重复")
        group_ids.add(group_id)
        nodes = []
        for node in group["skills"]:
            if not isinstance(node, dict):
                raise SkillError("技能节点格式无效")
            node_id = text(node.get("id"), "技能节点ID")
            if node_id in node_ids:
                raise SkillError("技能节点ID重复")
            node_ids.add(node_id)
            condition = validate_jump_condition(node.get("jumpCondition"))
            release = node.get("releaseCondition")
            if release is not None:
                if not isinstance(release, dict) or release.get("kind") not in (
                    "always",
                    "allyHealthBelow",
                    "noAllyHealthBelow",
                    "never",
                ):
                    raise SkillError("技能释放条件无效")
                threshold = release.get("threshold", 20)
                if type(threshold) not in (int, float) or not 0 <= threshold <= 100:
                    raise SkillError("血量阈值必须处于0到100%")
                release = {"kind": release["kind"], "threshold": threshold}
            decision = node.get("decision")
            if decision is not None:
                if (
                    not group.get("conditionsEnabled")
                    or len(group["skills"]) != 1
                    or not isinstance(decision, dict)
                    or not isinstance(decision.get("cases"), list)
                    or not decision["cases"]
                ):
                    raise SkillError("条件子技能组只有一个技能位置，至少需要一个if条件和else技能")
                cases = []
                for case in decision["cases"]:
                    if not isinstance(case, dict) or case.get("kind") not in (
                        "allyHealthBelow",
                        "noAllyHealthBelow",
                        "memberStatus",
                        "statusChecks",
                    ):
                        raise SkillError("条件分支无效")
                    threshold = case.get("threshold", 20)
                    if type(threshold) not in (int, float) or not 0 <= threshold <= 100:
                        raise SkillError("血量阈值必须处于0到100%")
                    selection = case.get("targetSelection", "lowestHp")
                    if selection == "matchedMember" and not (
                        case["kind"] == "memberStatus"
                        or case["kind"] == "statusChecks" and case.get("sameMember") is True
                    ):
                        raise SkillError("选择条件命中的成员需要启用同一成员匹配")
                    cases.append(
                        {
                            **(
                                validate_status_condition(case)
                                if case["kind"] == "memberStatus"
                                else validate_status_checks(case)
                                if case["kind"] == "statusChecks"
                                else {"kind": case["kind"], "threshold": threshold}
                            ),
                            **(
                                {"nextGroup": text(case["nextGroup"], "分支跳转目标")}
                                if case.get("nextGroup") else {}
                            ),
                            "jumpCondition": validate_jump_condition(case.get("jumpCondition", condition)),
                            "skillId": text(case.get("skillId"), "分支技能"),
                            "targetSelection": selection
                            if selection == "matchedMember"
                            else target_selection(selection),
                            **(
                                {"waitDuration": wait_seconds(case.get("waitDuration", 1))}
                                if case.get("skillId") == "__wait__"
                                else {}
                            ),
                        }
                    )
                decision = {
                    "cases": cases,
                    "elseTargetSelection": target_selection(
                        decision.get("elseTargetSelection", "lowestHp")
                    ),
                    "elseSkillId": text(decision.get("elseSkillId"), "else技能"),
                    "elseJumpCondition": validate_jump_condition(decision.get("elseJumpCondition", condition)),
                    **(
                        {"elseNextGroup": text(decision["elseNextGroup"], "else跳转目标")}
                        if decision.get("elseNextGroup") else {}
                    ),
                    **(
                        {"elseWaitDuration": wait_seconds(decision.get("elseWaitDuration", 1))}
                        if decision.get("elseSkillId") == "__wait__"
                        else {}
                    ),
                }
            nodes.append(
                {
                    "targetSelection": target_selection(node.get("targetSelection", "lowestHp")),
                    "id": node_id,
                    "skillId": text(node.get("skillId"), "技能ID"),
                    "next": text(node.get("next", ""), "跳转目标", False),
                    "jumpCondition": condition,
                    "releaseCondition": release,
                    **(
                        {"waitDuration": wait_seconds(node.get("waitDuration", 1))}
                        if node.get("skillId") == "__wait__"
                        else {}
                    ),
                    **({"decision": decision} if decision is not None else {}),
                }
            )
        if type(group.get("conditionsEnabled", False)) is not bool:
            raise SkillError("条件分支开关无效")
        branch = group.get("healthBranch")
        if branch is not None:
            if not isinstance(branch, dict) or branch.get("kind") != "allyHealthBelow":
                raise SkillError("子技能组条件分支无效")
            threshold = branch.get("threshold", 20)
            if type(threshold) not in (int, float) or not 0 <= threshold <= 100:
                raise SkillError("血量阈值必须处于0到100%")
            branch = {
                "kind": "allyHealthBelow",
                "threshold": threshold,
                "whenTrue": text(branch.get("whenTrue"), "满足条件技能"),
                "whenFalse": text(branch.get("whenFalse"), "不满足条件技能"),
            }
        result.append(
            {
                "id": group_id,
                "skills": nodes,
                "nextGroup": text(group.get("nextGroup", ""), "子技能组跳转目标", False),
                "healthBranch": branch,
                "conditionsEnabled": group.get("conditionsEnabled", False),
            }
        )
    for group in result:
        if group["nextGroup"] and group["nextGroup"] not in group_ids:
            raise SkillError("请选择有效子技能组")
        for node in group["skills"]:
            if node["next"] and node["next"] not in node_ids:
                raise SkillError("跳转目标不存在，请重新选择")
            decision = node.get("decision", {})
            jumps = [decision.get("elseNextGroup"), *(c.get("nextGroup") for c in decision.get("cases", []))]
            if any(jump and jump not in group_ids for jump in jumps):
                raise SkillError("条件分支的跳转子技能组不存在")
    for group in result:
        branch = group.get("healthBranch")
        if branch and (branch["whenTrue"] not in node_ids or branch["whenFalse"] not in node_ids):
            raise SkillError("条件分支目标技能不存在")
    if scope["kind"] != "boss" and any(
        any(status_sources(case, "debuff"))
        for sub in result
        for node in sub["skills"]
        for case in node.get("decision", {}).get("cases", [])
    ):
        raise SkillError("负面来源条件需要选择特定场景和Boss")
    entry = text(data.get("entry", result[0]["skills"][0]["id"]), "入口技能")
    if entry not in node_ids:
        raise SkillError("入口技能不存在")

    def legacy_sequence(key):
        value = data.get(key, [])
        if not isinstance(value, list):
            raise SkillError("旧技能顺序格式无效")
        return [text(v, "技能ID") for v in value]

    scope = (
        {"kind": "general"}
        if scope["kind"] == "general"
        else {
            "kind": "boss",
            **{
                k: text(scope.get(k, ""), "适用场景" + k, k not in ("libraryId",))
                for k in ("bossId", "bossName", "libraryId", "libraryName")
            },
        }
    )
    return {
        "scope": scope,
        "schemaVersion": 2,
        "id": text(item_id, "技能组ID"),
        "name": text(data.get("name"), "技能组名称"),
        "job": job,
        "entry": entry,
        "subgroups": result,
        "selfBuff": legacy_sequence("selfBuff"),
        "opening": legacy_sequence("opening"),
    }


def validate_library(data):
    if (
        not isinstance(data, dict)
        or data.get("schemaVersion") not in (1, 2)
        or not isinstance(data.get("groups"), list)
        or len(data["groups"]) > 5000
    ):
        raise SkillError("技能组库格式无效")
    items = [validate_group(item) for item in data["groups"]]
    if len({item["id"] for item in items}) != len(items):
        raise SkillError("技能组ID重复")
    return {"schemaVersion": 2, "groups": items}
