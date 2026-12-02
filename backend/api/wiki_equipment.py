from fastapi import APIRouter, Request
from .equipment_sync import save_synced, saved_response

router = APIRouter(prefix="/api/wiki-equipment", tags=["百科装备库"])


@router.get("")
def read(request: Request):
    return request.app.state.wiki_equipment_store.read()


@router.post("", status_code=201)
def create(payload: dict, request: Request):
    return saved_response(
        request, save_synced(request, request.app.state.wiki_equipment_store, payload)
    )


@router.put("/{item_id}")
def update(item_id: str, payload: dict, request: Request):
    return saved_response(
        request,
        save_synced(request, request.app.state.wiki_equipment_store, payload, item_id),
    )


@router.post("/import")
def import_library(payload: dict, request: Request):
    return request.app.state.wiki_equipment_store.import_library(payload)


@router.post("/classify")
def classify_missing(payload: dict, request: Request):
    return request.app.state.wiki_equipment_store.classify_missing(
        request.app.state.unclassified_equipment_store.read()["equipment"]
    )


@router.post("/{item_id}/promote")
def promote(item_id: str, payload: dict, request: Request):
    from .equipment_sync import promote_to_libraries
    return promote_to_libraries(request, item_id)


@router.delete("/{item_id}")
def delete_equipment(item_id: str, request: Request):
    return request.app.state.wiki_equipment_store.delete(item_id)
