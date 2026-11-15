"""Optional item illustrations stored outside the project checkout."""

import json
import os
import re
from pathlib import Path

from fastapi import HTTPException
from fastapi.responses import FileResponse


def install(app, project):
    configured = os.environ.get("DXCB2_LOCAL_ICONS")
    if not configured:
        return
    folder = Path(configured).expanduser().resolve()
    if folder.is_relative_to(project.resolve()):
        raise ValueError("DXCB2_LOCAL_ICONS 必须指向项目目录之外")
    catalog_file = folder / "catalog.json"
    if not catalog_file.is_file():
        return
    catalog = json.loads(catalog_file.read_text(encoding="utf-8"))
    allowed = set()
    for kind in ("trophy", "equipment", "ring", "contract", "magicstone"):
        entries = catalog.get(kind, {})
        if not isinstance(entries, dict):
            raise ValueError(f"图包目录格式错误：{kind}")
        for file in entries.values():
            if not isinstance(file, str) or not re.fullmatch(r"[A-Za-z0-9_.-]+\.png", file):
                raise ValueError(f"图包文件名无效：{file}")
            allowed.add(file)

    @app.get("/local-item-icons/catalog.json", include_in_schema=False)
    def icon_catalog():
        return catalog

    @app.get("/local-item-icons/{file}", include_in_schema=False)
    def item_icon(file: str):
        path = (folder / file).resolve()
        if file not in allowed or path.parent != folder or not path.is_file():
            raise HTTPException(status_code=404)
        return FileResponse(path, media_type="image/png")
