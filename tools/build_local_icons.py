"""Build an external local icon pack from the two original export layouts."""

import argparse
from contextlib import nullcontext
from collections import defaultdict
import json
from pathlib import Path
import re
from zipfile import ZipFile


PROJECT = Path(__file__).resolve().parents[1]
VARIANTS = {
    5: "饮命者",
    6: "饮命者（魔力）",
    7: "饮命者（速度）",
    9: "旧日支配者",
    10: "旧日支配者（魔力）",
    11: "旧日支配者（速度）",
}


def build(equipment, trophies, output):
    if output.resolve().is_relative_to(PROJECT):
        raise ValueError("输出目录必须位于项目目录之外")
    tables = {
        kind: defaultdict(set)
        for kind in ("trophy", "equipment", "magicstone", "ring", "contract")
    }
    images = {}

    def add(kind, key, file, read):
        if not isinstance(file, str) or not re.fullmatch(r"[A-Za-z0-9_.-]+\.png", file):
            raise ValueError(f"图片文件名无效：{file}")
        data = read(file)
        if not data.startswith(b"\x89PNG\r\n\x1a\n"):
            raise ValueError(f"不是 PNG：{file}")
        # Sources may reuse a filename for different images.
        if file in images and images[file] != data:
            file = f"{kind}-{file}"
            if file in images and images[file] != data:
                raise ValueError(f"图片文件名冲突：{file}")
        images[file] = data
        tables[kind][key].add(file)

    is_directory = equipment.is_dir()
    source = nullcontext() if is_directory else ZipFile(equipment)
    with source as archive:
        def read_equipment(file):
            return (equipment / file).read_bytes() if is_directory else archive.read(file)

        groups = json.loads(read_equipment("index.json"))["groups"]
        for group in groups:
            for icon in group["icons"]:
                for item in icon["items"]:
                    kind = item["category"]
                    if kind not in tables:
                        continue
                    key = item["name"]
                    if kind == "contract":
                        key = VARIANTS.get(item["id"], key)
                    add(kind, key, group["file"], read_equipment)

    with ZipFile(trophies) as archive:
        for item in json.loads(archive.read("attributes.json"))["items"]:
            for key in (str(item["id"]), item["name"]):
                add("trophy", key, item["png"], archive.read)

    catalog = {
        kind: {key: next(iter(files)) for key, files in entries.items() if len(files) == 1}
        for kind, entries in tables.items()
    }
    equipment_icons = catalog["equipment"]
    for alias, name in {
        "龙鱗杖": "龙鳞杖",
        "古精灵之石-魔能增幅": "古精灵之石",
    }.items():
        file = equipment_icons.get(name) or catalog["magicstone"].get(name)
        if file:
            equipment_icons.setdefault(alias, file)
    if "焱翎羽神" in catalog["contract"]:
        catalog["contract"].setdefault("炎钢羽神", catalog["contract"]["焱翎羽神"])
    wiki = json.loads((PROJECT / "data/wiki_equipment.json").read_bytes())["equipment"]
    for item in wiki:
        name = item["name"]
        file = equipment_icons.get(name)
        if not file and name.startswith(("红", "金")):
            file = equipment_icons.get(name[1:])
        if not file and name.endswith("双生挂坠★"):
            file = equipment_icons.get("双生挂坠★")
        if file:
            equipment_icons[item["id"]] = file

    output.mkdir(parents=True, exist_ok=False)
    for file in {file for entries in catalog.values() for file in entries.values()}:
        (output / file).write_bytes(images[file])
    (output / "catalog.json").write_text(
        json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="生成仓库外的本地图包")
    parser.add_argument("equipment", type=Path, help="equipment-originals.zip 或解包目录")
    parser.add_argument("trophies", type=Path, help="loot-originals.zip")
    parser.add_argument("output", type=Path, help="仓库外尚未创建的输出目录")
    args = parser.parse_args()
    build(args.equipment, args.trophies, args.output)
