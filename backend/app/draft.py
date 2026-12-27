"""The wardrobe while the customer is still planning it."""

from math import ceil

from pydantic import Field, ValidationError

from app.database import Workshop
from app.errors import ApiError, invalid
from app.wardrobe import (
    Body,
    CatalogItem,
    Hardware,
    Mm,
    Part,
    Section,
    Strict,
    Text,
    Wardrobe,
    WardrobeType,
)


class Change(Strict):
    """Only what the customer changed. The rest of the wardrobe is adjusted to fit."""

    name: Text(60) | None = None
    type: WardrobeType | None = None
    width_mm: Mm | None = None
    height_mm: Mm | None = None
    depth_mm: Mm | None = None
    door_count: int | None = Field(default=None, ge=1, le=20)
    body: Body | None = None
    back: Part | None = None
    fronts: list[Part] | None = Field(default=None, min_length=1, max_length=20)
    hardware: Hardware | None = None
    sections: list[Section] | None = Field(default=None, min_length=1, max_length=10)


def _cheapest(
    shop: Workshop, category: str, kind: str | None = None, tier: str | None = None
) -> CatalogItem:
    items = [
        i
        for i in shop.catalog.values()
        if i.active and (i.category, i.hardware_kind) == (category, kind) and tier in (None, i.tier)
    ]
    if not items:
        raise ApiError(503, "not_configured", "המחירון של הנגרייה עוד לא מלא")
    return min(items, key=lambda i: (i.price, i.id))


def start(shop: Workshop) -> Wardrobe:
    body = _cheapest(shop, "body")
    room = 2000 - 3 * body.thickness_mm
    return Wardrobe(
        id="w1",
        name="הארון שלי",
        type="sliding",
        width_mm=2000,
        height_mm=2400,
        depth_mm=600,
        door_count=2,
        body=Body(item_id=body.id, thickness_mm=body.thickness_mm),
        back=Part(item_id=_cheapest(shop, "back").id),
        fronts=[Part(item_id=_cheapest(shop, "front").id)] * 2,
        hardware=Hardware(
            door=_cheapest(shop, "hardware", "sliding_door").id,
            drawer=_cheapest(shop, "hardware", "drawer").id,
            rail=_cheapest(shop, "hardware", "rail").id,
        ),
        sections=[
            Section(width_mm=room // 2, shelves=4, drawers=4),
            Section(width_mm=room - room // 2, shelves=1, rails=1),
        ],
    )


def _fit_sections(new: dict, shop: Workshop) -> list[dict]:
    """Keep the proportions. Add or drop sections only when the width leaves no other way."""
    narrowest, widest = shop.settings.limits_mm[new["type"]].section_width
    old, panel = new["sections"], new["body"]["thickness_mm"]
    fewest = ceil((new["width_mm"] - panel) / (widest + panel))
    most = max(1, (new["width_mm"] - panel) // (narrowest + panel))
    count = min(max(len(old), fewest), most)
    room = new["width_mm"] - (count + 1) * panel
    total = sum(s["width_mm"] for s in old)
    blank = {"width_mm": total // len(old), "shelves": 3, "drawers": 0, "rails": 0}
    sections = [*old, *[blank] * (count - len(old))][:count]
    total = sum(s["width_mm"] for s in sections)
    widths = [s["width_mm"] * room // total for s in sections]
    widths[-1] += room - sum(widths)
    if not all(narrowest <= width <= widest for width in widths):
        widths = [(room + i) // count for i in range(count)]
    return [{**s, "width_mm": width} for s, width in zip(sections, widths, strict=True)]


def _door_count(new: dict, shop: Workshop) -> int:
    narrowest, widest = shop.settings.limits_mm[new["type"]].door_width
    fewest = max(2 if new["type"] == "sliding" else 1, ceil(new["width_mm"] / widest))
    return max(fewest, min(new["door_count"], new["width_mm"] // narrowest))


def changed(w: Wardrobe, change: Change, shop: Workshop) -> Wardrobe:
    given = change.model_dump(exclude_none=True)
    new = {**w.model_dump(), **given}
    if "door_count" not in given and given.keys() & {"width_mm", "type"}:
        new = {**new, "door_count": _door_count(new, shop)}
    if "fronts" not in given:  # a new door looks like the one next to it
        doors = new["door_count"]
        new = {**new, "fronts": (new["fronts"] + new["fronts"][-1:] * doors)[:doors]}
    if "sections" not in given and given.keys() & {"width_mm", "body"}:
        new = {**new, "sections": _fit_sections(new, shop)}
    if "hardware" not in given and new["type"] != w.type:
        old = shop.catalog.get(w.hardware.door)
        door = _cheapest(shop, "hardware", f"{new['type']}_door", old.tier if old else None)
        new = {**new, "hardware": {**new["hardware"], "door": door.id}}
    try:
        return Wardrobe.model_validate(new)
    except ValidationError as error:
        raise invalid(error.errors()) from None
