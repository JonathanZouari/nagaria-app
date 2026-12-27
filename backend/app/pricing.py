"""The only place a price is computed (docs/PRD.md 7.4, docs/DATA-MODEL.md 7)."""

from collections import Counter
from decimal import ROUND_HALF_UP, Decimal
from typing import Annotated, Literal

from pydantic import Field

from app.wardrobe import CatalogItem, Frozen, Money, Settings, Wardrobe, problems

CENT = Decimal("0.01")


class Line(Frozen):
    kind: Literal["body", "back", "front", "hardware", "labor", "delivery"]
    description: str
    quantity: Decimal
    unit: Literal["sqm", "unit", "hour"]
    unit_cost: Decimal
    amount: Decimal
    catalog_item_id: str | None = None


class Discount(Frozen):
    type: Literal["amount", "percent"]
    value: Annotated[Money, Field(gt=0)]


class Quote(Frozen):
    lines: list[Line]
    cost: Decimal
    subtotal: Decimal
    vat: Decimal
    total: Decimal
    customer_range: tuple[int, int]


class Totals(Frozen):
    subtotal: Decimal
    vat: Decimal
    total: Decimal


def _money(value: Decimal) -> Decimal:
    return value.quantize(CENT, ROUND_HALF_UP)


def _hundreds(value: Decimal) -> int:
    return int((value / 100).quantize(Decimal(1), ROUND_HALF_UP)) * 100


def _sqm(width_mm: int, height_mm: int) -> Decimal:
    return Decimal(width_mm * height_mm) / 1_000_000


def _lines(w: Wardrobe, catalog: dict[str, CatalogItem], settings: Settings) -> list[Line]:
    def of_item(item_id: str, quantity: Decimal | int) -> Line:
        item, amount = catalog[item_id], Decimal(quantity)
        return Line(
            kind=item.category,
            description=item.name,
            quantity=amount,
            unit=item.unit,
            unit_cost=item.price,
            amount=_money(amount * item.price),
            catalog_item_id=item.id,
        )

    waste = 1 + settings.waste_rate
    front = _sqm(w.width_mm, w.height_mm)
    upright, flat = _sqm(w.height_mm, w.depth_mm), _sqm(w.width_mm, w.depth_mm)
    shelves = sum(s.shelves * _sqm(s.width_mm, w.depth_mm) for s in w.sections)
    drawers = sum(s.drawers for s in w.sections)
    rails = sum(s.rails for s in w.sections)
    hours = (
        settings.base_hours
        + settings.hours_per_front_sqm * front
        + settings.hours_per_drawer * drawers
    )
    return [
        of_item(
            w.body.item_id,
            ((len(w.sections) + 1) * upright + 2 * flat + shelves) * waste,
        ),
        of_item(w.back.item_id, front * waste),
        *(
            of_item(item_id, front * doors / w.door_count * waste)
            for item_id, doors in Counter(f.item_id for f in w.fronts).items()
        ),
        of_item(w.hardware.door, w.door_count),
        *([of_item(w.hardware.drawer, drawers)] if drawers else []),
        *([of_item(w.hardware.rail, rails)] if rails else []),
        Line(
            kind="labor",
            description="עבודה",
            quantity=hours,
            unit="hour",
            unit_cost=settings.hourly_rate,
            amount=_money(hours * settings.hourly_rate),
        ),
        Line(
            kind="delivery",
            description="הובלה והתקנה",
            quantity=Decimal(1),
            unit="unit",
            unit_cost=settings.delivery_and_install,
            amount=settings.delivery_and_install,
        ),
    ]


def totals(
    cost: Decimal, markup_rate: Decimal, vat_rate: Decimal, discount: Discount | None = None
) -> Totals:
    """Markup, then discount, then VAT."""
    marked_up = cost * (1 + markup_rate)
    if discount is None:
        off = Decimal(0)
    elif discount.type == "amount":
        off = discount.value
    else:
        off = marked_up * discount.value / 100
    if off > marked_up:
        raise ValueError("the discount is larger than the price")
    subtotal = _money(marked_up - off)
    vat = _money(subtotal * vat_rate)
    return Totals(subtotal=subtotal, vat=vat, total=subtotal + vat)


def price(
    w: Wardrobe,
    catalog: dict[str, CatalogItem],
    settings: Settings,
    discount: Discount | None = None,
) -> Quote:
    """Lines, then markup, then discount, then VAT."""
    if found := problems(w, catalog, settings):
        raise ValueError(f"cannot price: {', '.join(p.field for p in found)}")
    lines = _lines(w, catalog, settings)
    cost = sum(line.amount for line in lines)
    result = totals(cost, settings.markup_rate, settings.vat_rate, discount)
    return Quote(
        lines=lines,
        cost=cost,
        subtotal=result.subtotal,
        vat=result.vat,
        total=result.total,
        customer_range=(
            _hundreds(result.total * (1 - settings.range_rate)),
            _hundreds(result.total * (1 + settings.range_rate)),
        ),
    )
