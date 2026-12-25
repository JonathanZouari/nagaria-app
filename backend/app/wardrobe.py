"""The wardrobe a customer designs, and whether the workshop can build it (docs/DATA-MODEL.md)."""

from decimal import Decimal
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

Mm = Annotated[int, Field(gt=0, le=10_000)]
Money = Annotated[Decimal, Field(ge=0, max_digits=10, decimal_places=2)]
Rate = Annotated[Decimal, Field(ge=0, le=10)]
WardrobeType = Literal["sliding", "hinged"]


class Frozen(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class Strict(BaseModel):
    """Input from outside: numbers must arrive as numbers."""

    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)


class CatalogItem(Frozen):
    id: str
    category: Literal["body", "back", "front", "hardware"]
    name: str
    unit: Literal["sqm", "unit"]
    price: Money
    thickness_mm: Mm | None = None
    hardware_kind: Literal["sliding_door", "hinged_door", "drawer", "rail"] | None = None
    active: bool = True


class Limits(Frozen):
    width: tuple[Mm, Mm]
    height: tuple[Mm, Mm]
    depth: tuple[Mm, Mm]
    door_width: tuple[Mm, Mm]


class Settings(Frozen):
    hourly_rate: Money
    base_hours: Rate
    hours_per_front_sqm: Rate
    hours_per_drawer: Rate
    markup_rate: Rate
    waste_rate: Rate
    vat_rate: Rate
    range_rate: Annotated[Decimal, Field(ge=0, lt=1)]
    delivery_and_install: Money
    limits_mm: dict[WardrobeType, Limits]


class Part(Strict):
    item_id: str


class Body(Part):
    thickness_mm: Mm


class Hardware(Strict):
    door: str
    drawer: str
    rail: str


class Section(Strict):
    width_mm: Mm
    shelves: int = Field(default=0, ge=0, le=8)
    drawers: int = Field(default=0, ge=0, le=6)
    rails: int = Field(default=0, ge=0, le=2)


class Wardrobe(Strict):
    id: str
    name: str = Field(max_length=60)
    type: WardrobeType
    width_mm: Mm
    height_mm: Mm
    depth_mm: Mm
    door_count: int = Field(ge=1, le=20)
    body: Body
    back: Part
    fronts: list[Part]  # one per door, right to left
    hardware: Hardware
    sections: list[Section] = Field(min_length=1, max_length=10)  # right to left

    @model_validator(mode="after")
    def parts_must_fit(self) -> Self:
        if len(self.fronts) != self.door_count:
            raise ValueError("fronts must have exactly one entry per door")
        panels = (len(self.sections) + 1) * self.body.thickness_mm
        if sum(s.width_mm for s in self.sections) + panels != self.width_mm:
            raise ValueError("sections and panels must add up to the wardrobe width")
        return self


class Problem(Frozen):
    code: Literal["out_of_range", "unavailable_item"]
    field: str
    message: str


def _size_problems(w: Wardrobe, settings: Settings) -> list[Problem]:
    limits = settings.limits_mm[w.type]
    sizes = [
        ("width_mm", "הרוחב", w.width_mm, limits.width),
        ("height_mm", "הגובה", w.height_mm, limits.height),
        ("depth_mm", "העומק", w.depth_mm, limits.depth),
        ("door_count", "רוחב כל דלת", w.width_mm / w.door_count, limits.door_width),
    ]
    return [
        Problem(
            code="out_of_range",
            field=field,
            message=f"{name} צריך להיות בין {low / 10:g} ל-{high / 10:g} ס״מ",
        )
        for field, name, value, (low, high) in sizes
        if not low <= value <= high
    ]


def _item_problems(w: Wardrobe, catalog: dict[str, CatalogItem]) -> list[Problem]:
    chosen = [
        ("body", w.body.item_id, "body", None),
        ("back", w.back.item_id, "back", None),
        *((f"fronts.{i}", front.item_id, "front", None) for i, front in enumerate(w.fronts)),
        ("hardware.door", w.hardware.door, "hardware", f"{w.type}_door"),
        ("hardware.drawer", w.hardware.drawer, "hardware", "drawer"),
        ("hardware.rail", w.hardware.rail, "hardware", "rail"),
    ]

    def fits(field: str, item_id: str, category: str, kind: str | None) -> bool:
        item = catalog.get(item_id)
        return (
            item is not None
            and item.active
            and (item.category, item.hardware_kind) == (category, kind)
            and (field != "body" or item.thickness_mm == w.body.thickness_mm)
        )

    return [
        Problem(code="unavailable_item", field=choice[0], message="הבחירה הזו לא זמינה כרגע")
        for choice in chosen
        if not fits(*choice)
    ]


def problems(w: Wardrobe, catalog: dict[str, CatalogItem], settings: Settings) -> list[Problem]:
    return [*_size_problems(w, settings), *_item_problems(w, catalog)]
