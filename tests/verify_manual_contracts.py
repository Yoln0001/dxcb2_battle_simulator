import sys, tempfile, json
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.contracts.store import validate_item, presets, ContractStore

item = validate_item({**presets()[0], "level": None, "baseBonus": 23.4, "multiplier": 4.75})
assert item["baseBonus"] == 23.4 and item["multiplier"] == 4.75 and item["level"] is None
old = validate_item({**presets()[0], "level": 2, "baseBonus": 17, "multiplier": 3.6})
assert old["multiplier"] == 4.32 and old["level"] == 2
assert validate_item({**old, "level": 4})["multiplier"] == 5.76
assert validate_item({**old, "level": None, "multiplier": 5.04})["level"] == 3
body = next(row for row in presets() if row["archetype"] == "安详女神")
assert validate_item({**body, "level": None})["level"] is None
assert validate_item({**body, "level": 4})["multiplier"] == 0
assert validate_item(old) == old
with tempfile.TemporaryDirectory() as d:
    store = ContractStore(Path(d) / "contracts.json")
    store._write({"schemaVersion": 2, "contracts": [old, item | {"id": "manual"}]})
    saved = store.read()
    store._write(saved)
    assert store.read() == saved
print(
    "PASS: automatic coefficients, inferred levels, stable reloading and unresolved legacy entries"
)
