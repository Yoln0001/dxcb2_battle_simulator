"""Probability propagation for equipment buffs during repeated use of one attack skill."""

from collections import defaultdict
from copy import copy
from decimal import Decimal, ROUND_CEILING
from functools import cache

from .buffs import buff_amounts
from .cooldowns import strength_speed_ratio


def ticks(seconds):
    return int((Decimal(str(seconds)) * 10).to_integral_value(rounding=ROUND_CEILING))


def self_buff(effect):
    return (
        effect
        and effect["kind"] == "buff"
        and effect.get("type") != "regeneration"
        and effect.get("recipient", "self") in ("self", "allAllies")
    )


def elapse(buffs, delay):
    return tuple(
        (name, None if remaining is None else remaining - delay, layers, amounts)
        for name, remaining, layers, amounts in buffs
        if remaining is None or remaining > delay
    )


def deltas(buffs):
    totals = defaultdict(float)
    for _, _, _, amounts in buffs:
        for key, amount in amounts:
            totals[key] += amount
    return tuple(sorted(totals.items()))


def expected_attack_damage(character, skill, procs, duration, mean_damage):
    # Only opening buffs that can expire or be replaced need to be tracked.
    names = {name for _, name, effect in procs if self_buff(effect)}
    opening = {}
    static = character.stats.copy()
    for buff in character.buffs:
        if buff.name not in names and buff.expires_at is None:
            continue
        remaining = None if buff.expires_at is None else ticks(buff.expires_at)
        amounts = opening.setdefault((buff.name, remaining, buff.stacks), [])
        amounts.append((buff.attribute, buff.amount))
        static[buff.attribute] -= buff.amount
    buffs = tuple(
        (name, remaining, layers, tuple(amounts))
        for (name, remaining, layers), amounts in opening.items()
    )

    @cache
    def snapshot(amounts):
        current = copy(character)
        current.stats = static.copy()
        for key, amount in amounts:
            current.stats[key] = current.stats.get(key, 0) + amount
        return current

    @cache
    def damage(amounts):
        return mean_damage(snapshot(amounts))

    cooldown_base = Decimal("1.5") + Decimal(str(skill["cooldown"]))

    @cache
    def cooldown(strength, unload, speed):
        ratio = strength_speed_ratio(strength, unload, speed)
        return ticks(max(Decimal("0.5"), cooldown_base + Decimal(str(ratio))))

    buff_rules = {}
    for index, (_, name, effect) in enumerate(procs):
        if self_buff(effect):
            buff_rules[index] = (
                name,
                ticks(effect["duration"]) if effect.get("duration") else None,
                effect.get("maxStacks", 1),
                {row["target"]: row["coefficients"] for row in effect["conversions"] if row["enabled"]},
                {effect["type"]: effect.get("baseValue", 0)},
            )

    @cache
    def advance(active, index):
        effect = procs[index][2]
        if index in buff_rules:
            name, remaining, limit, conversions, base_values = buff_rules[index]
            previous = max((layers for n, _, layers, _ in active if n == name), default=0)
            active = tuple(buff for buff in active if buff[0] != name)
            layers = min(limit, previous + 1)
            amounts = buff_amounts(snapshot(deltas(active)).stats, conversions, base_values)
            deltas_by_layer = tuple(sorted((key, value * layers) for key, value in amounts.items()))
            updated = (name, remaining, layers, deltas_by_layer)
            active = tuple(sorted((*active, updated), key=lambda buff: buff[0]))

        if effect and effect["kind"] == "immediateAction":
            return 5, elapse(active, 5)

        # A cooldown uses the live attributes at the check. Expiries can move
        # the deadline before the next attack, so check at each expiry too.
        elapsed = 0
        while True:
            stats = snapshot(deltas(active)).stats
            ready = cooldown(stats.get("strength", 0), stats.get("unload", 0), stats.get("speed", 0))
            wait = max(0, ready - elapsed)
            expiry = min((r for _, r, _, _ in active if r is not None), default=None)
            if expiry is None or wait < expiry:
                return elapsed + wait, elapse(active, wait)
            active = elapse(active, expiry)
            elapsed += expiry

    last = int(Decimal(str(duration)) * 10)
    first = ticks(character.next_action_at)
    pending = {first: {elapse(buffs, first): 1.0}}
    total_damage = total_attacks = 0.0
    for time in range(first, last + 1):
        for active, probability in pending.pop(time, {}).items():
            total_attacks += probability
            total_damage += probability * damage(deltas(active))
            for index, (weight, _, _) in enumerate(procs):
                delay, following = advance(active, index)
                if time + delay <= last:
                    pending.setdefault(time + delay, defaultdict(float))[following] += probability * weight
    return total_damage / total_attacks if total_attacks else 0.0
