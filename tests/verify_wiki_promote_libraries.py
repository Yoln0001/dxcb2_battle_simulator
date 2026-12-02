"""Promoting wiki equipment fills all player libraries without losing personal rolls."""
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from copy import deepcopy
import sys, json
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.app import create_app
from backend.api.wiki_equipment import promote
from backend.api.library_sets import store_for
from backend.equipment.store import EquipmentStore

root = Path(__file__).resolve().parents[1]
with TemporaryDirectory() as temp:
    folder = Path(temp)
    app = create_app(*(folder / name for name in (
        "skills.json","equipment.json","groups.json","configurations.json","raw.json","wiki.json")))
    request = SimpleNamespace(app=app,query_params={})
    registry = app.state.library_sets
    registry._write({"schemaVersion":1,"libraries":[
        {"id":"one","name":"one","kind":"equipment"},
        {"id":"two","name":"two","kind":"equipment"},
    ]})
    source = deepcopy(json.loads((root/"data/wiki_equipment.json").read_text(encoding="utf-8"))["equipment"][0])
    source["mainAttribute"] = "magic"
    source["baseAttributes"]["magic"] = {"label":"魔力","min":100,"max":200,"ownedValue":125}
    app.state.wiki_equipment_store.save(source)
    one, two = (store_for(request,"equipment",name) for name in ("one","two"))
    previous = deepcopy(source)
    previous.update(id="personal_record",wikiId=source["id"])
    previous["baseAttributes"]["magic"]["ownedValue"] = 177
    one.save(previous)
    result = promote(source["id"],{},request)
    assert result["savedLibraryCount"] == 3 and not result["replaced"]
    assert len(two.read()["equipment"]) == 1
    assert one.read()["equipment"][0]["id"] == "personal_record"
    assert one.read()["equipment"][0]["baseAttributes"]["magic"]["ownedValue"] == 177
    assert two.read()["equipment"][0]["baseAttributes"]["magic"]["ownedValue"] == 125
    result = promote(source["id"],{},request)
    assert result["replaced"]
    stores = [app.state.equipment_store,one,two]
    assert all(len(store.read()["equipment"]) == 1 for store in stores)
    before = {str(store.path):store.path.read_bytes() for store in stores}
    source["baseAttributes"]["magic"]["max"] = 250
    app.state.wiki_equipment_store.save(source,source["id"])
    original = EquipmentStore._write
    failures = []
    def fail_once(self,data):
        if self.path == two.path and not failures:
            failures.append(True)
            raise OSError("injected write failure")
        return original(self,data)
    EquipmentStore._write = fail_once
    try:
        try:
            promote(source["id"],{},request)
            raise AssertionError("expected write failure")
        except OSError:
            pass
    finally:
        EquipmentStore._write = original
    assert all(store.path.read_bytes() == before[str(store.path)] for store in stores)
    assert app.state.wiki_equipment_store.read()["equipment"][0]["baseAttributes"]["magic"]["max"] == 250
print("PASS: all-library promotion, stable IDs, personal values, no duplicate records and all-library rollback")
