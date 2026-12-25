"""Prices are checked against data/synthetic, which has its own implementation of the formula."""

import json
from decimal import Decimal
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.pricing import Discount, price
from app.wardrobe import CatalogItem, Settings, Wardrobe, problems

DATA = Path(__file__).parents[2] / "data" / "synthetic"
OLD = json.loads((DATA / "catalog.json").read_text(encoding="utf-8"))
REQUESTS = json.loads((DATA / "requests.json").read_text(encoding="utf-8"))["requests"]
TIERS = {"רגיל": "basic", "טריקה שקטה": "soft"}
KINDS = {
    "slidingDoor": "sliding_door",
    "hingedDoor": "hinged_door",
    "drawer": "drawer",
    "rail": "rail",
}


def item(id, category, price, **extra):
    unit = "unit" if category == "hardware" else "sqm"
    return CatalogItem(id=id, category=category, name=id, unit=unit, price=str(price), **extra)


CATALOG = {
    i.id: i
    for i in [
        *(item(f"body:{n}", "body", p, thickness_mm=17) for n, p in OLD["boardPerSqm"].items()),
        item("back", "back", OLD["backPerSqm"]),
        *(item(f"front:{n}", "front", p) for n, p in OLD["frontPerSqm"].items()),
        *(
            item(f"{KINDS[k]}:{TIERS[t]}", "hardware", p, hardware_kind=KINDS[k])
            for t, prices in OLD["hardware"].items()
            for k, p in prices.items()
        ),
    ]
}
SETTINGS = Settings(
    hourly_rate=str(OLD["labor"]["ratePerHour"]),
    base_hours=str(OLD["labor"]["baseHours"]),
    hours_per_front_sqm=str(OLD["labor"]["hoursPerFrontSqm"]),
    hours_per_drawer=str(OLD["labor"]["hoursPerDrawer"]),
    markup_rate=str(OLD["markupRate"]),
    waste_rate=str(OLD["wasteRate"]),
    vat_rate=str(OLD["vatRate"]),
    range_rate=str(OLD["rangeRate"]),
    delivery_and_install=str(OLD["deliveryAndInstall"]),
    limits_mm={
        kind: {
            name.replace("doorWidth", "door_width"): [low * 10, high * 10]
            for name, (low, high) in limits.items()
        }
        | {"section_width": [250, 1200]}
        for kind, limits in OLD["limitsCm"].items()
    },
)


def spread(total, n):
    return [total // n + (i < total % n) for i in range(n)]


def wardrobe(spec, **changes):
    """A synthetic request in the structure of docs/DATA-MODEL.md, section 5."""
    n, width = spec["sections"], spec["width"] * 10
    tier, inside = TIERS[spec["hardware"]], width - (n + 1) * 17
    columns = zip(*(spread(spec[k], n) for k in ("shelves", "drawers", "rails")), strict=True)
    fields = {
        "id": "w1",
        "name": "ארון",
        "type": spec["type"],
        "width_mm": width,
        "height_mm": spec["height"] * 10,
        "depth_mm": spec["depth"] * 10,
        "door_count": spec["doors"],
        "body": {"item_id": f"body:{spec['board']}", "thickness_mm": 17},
        "back": {"item_id": "back"},
        "fronts": [{"item_id": f"front:{spec['front']}"}] * spec["doors"],
        "hardware": {
            "door": f"{spec['type']}_door:{tier}",
            "drawer": f"drawer:{tier}",
            "rail": f"rail:{tier}",
        },
        "sections": [
            {"width_mm": w, "shelves": s, "drawers": d, "rails": r}
            for w, (s, d, r) in zip(spread(inside, n), columns, strict=True)
        ],
    }
    return Wardrobe.model_validate(fields | changes)


FIRST = wardrobe(REQUESTS[0]["finalSpec"])


def total_of(quote, kind):
    return sum(line.amount for line in quote.lines if line.kind == kind)


@pytest.mark.parametrize("request_", REQUESTS, ids=[r["id"] for r in REQUESTS])
def test_matches_the_synthetic_quotes(request_):
    item_ = wardrobe(request_["finalSpec"])
    assert problems(item_, CATALOG, SETTINGS) == []
    quote, old = price(item_, CATALOG, SETTINGS), request_["quote"]
    for kind, name in {
        "back": "back",
        "front": "fronts",
        "hardware": "hardware",
        "labor": "labor",
        "delivery": "deliveryAndInstall",
    }.items():
        assert abs(total_of(quote, kind) - old["lines"][name]) <= 1, name
    # Shelves are now measured by the inside width of each section, so boards cost slightly less.
    boards = total_of(quote, "body")
    assert old["lines"]["boards"] * Decimal("0.95") < boards <= old["lines"]["boards"] + 1


def test_price_by_hand():
    # Boards 3.36 sqm x 95, back 2.24 x 35, melamine 2.24 x 140,
    # two hinged doors, 11 hours, delivery.
    spec = REQUESTS[0]["finalSpec"] | {
        "type": "hinged",
        "width": 100,
        "height": 200,
        "depth": 50,
        "sections": 1,
        "shelves": 0,
        "drawers": 0,
        "rails": 0,
    }
    quote = price(wardrobe(spec), CATALOG, SETTINGS)
    assert quote.cost == Decimal("3441.20")
    assert quote.subtotal == Decimal("4473.56")
    assert quote.vat == Decimal("805.24")
    assert quote.total == Decimal("5278.80")
    assert quote.customer_range == (4500, 6100)


def test_each_door_has_its_own_front():
    mixed = wardrobe(
        REQUESTS[0]["finalSpec"],
        fronts=[{"item_id": "front:מלמין"}, {"item_id": "front:מראה"}],
    )
    fronts = [line for line in price(mixed, CATALOG, SETTINGS).lines if line.kind == "front"]
    # Half of 4.8 sqm each, plus 12% waste.
    assert [line.amount for line in fronts] == [Decimal("376.32"), Decimal("698.88")]


def test_discount_comes_after_markup_and_before_vat():
    full = price(FIRST, CATALOG, SETTINGS)
    amount = price(FIRST, CATALOG, SETTINGS, Discount(type="amount", value="1000"))
    percent = price(FIRST, CATALOG, SETTINGS, Discount(type="percent", value="10"))
    assert amount.subtotal == full.subtotal - 1000
    assert abs(percent.total - full.total * Decimal("0.9")) <= Decimal("0.02")
    with pytest.raises(ValueError):
        price(FIRST, CATALOG, SETTINGS, Discount(type="amount", value="999999"))


@pytest.mark.parametrize(
    ("field", "value", "expected"),
    [
        ("width", 500, {"width_mm", "door_count", "sections.0.width_mm", "sections.1.width_mm"}),
        ("height", 300, {"height_mm"}),
        ("depth", 40, {"depth_mm"}),
        ("doors", 4, {"door_count"}),
    ],
)
def test_sizes_the_workshop_cannot_build(field, value, expected):
    item_ = wardrobe(REQUESTS[0]["finalSpec"] | {field: value})
    found = problems(item_, CATALOG, SETTINGS)
    assert {p.field for p in found} == expected
    assert all(p.code == "out_of_range" and p.message for p in found)


@pytest.mark.parametrize(
    ("changes", "field"),
    [
        ({"back": {"item_id": "missing"}}, "back"),
        ({"back": {"item_id": "front:מראה"}}, "back"),
        (
            {
                "body": {"item_id": "body:מלמין לבן", "thickness_mm": 18},
                "sections": [{"width_mm": 973}, {"width_mm": 973}],
            },
            "body",
        ),
        (
            {
                "hardware": {
                    "door": "hinged_door:basic",
                    "drawer": "drawer:basic",
                    "rail": "rail:basic",
                }
            },
            "hardware.door",
        ),
    ],
)
def test_items_must_exist_and_fit(changes, field):
    item_ = wardrobe(REQUESTS[0]["finalSpec"], **changes)
    assert [p.field for p in problems(item_, CATALOG, SETTINGS)] == [field]
    with pytest.raises(ValueError):
        price(item_, CATALOG, SETTINGS)


def test_shelves_are_measured_by_their_own_section():
    sections = [{"width_mm": 1049, "shelves": 1}, {"width_mm": 900, "shelves": 4}]
    uneven = wardrobe(REQUESTS[0]["finalSpec"], sections=sections)
    # Uprights 3 x 1.44, top and bottom 2 x 1.2, shelves 0.6294 + 4 x 0.54 = 9.5094 sqm; +12%, x 95.
    assert total_of(price(uneven, CATALOG, SETTINGS), "body") == Decimal("1011.80")


def test_half_an_agora_rounds_up():
    settings = SETTINGS.model_copy(
        update={"base_hours": Decimal("0.5"), "hourly_rate": Decimal("100.01")}
        | {"hours_per_front_sqm": Decimal(0), "hours_per_drawer": Decimal(0)}
    )
    assert total_of(price(FIRST, CATALOG, settings), "labor") == Decimal("50.01")


def test_a_section_too_narrow_or_too_wide_is_refused():
    narrow = wardrobe(REQUESTS[0]["finalSpec"], sections=[{"width_mm": 1}, {"width_mm": 1948}])
    found = problems(narrow, CATALOG, SETTINGS)
    assert [p.field for p in found] == ["sections.0.width_mm", "sections.1.width_mm"]


def test_unused_hardware_does_not_block_a_price():
    catalog = {k: v for k, v in CATALOG.items() if not k.startswith(("drawer", "rail"))}
    plain = wardrobe(REQUESTS[0]["finalSpec"] | {"drawers": 0, "rails": 0})
    assert problems(plain, catalog, SETTINGS) == []
    assert price(plain, catalog, SETTINGS).total > 0


@pytest.mark.parametrize("field", ["markup_rate", "waste_rate", "vat_rate"])
def test_five_percent_cannot_be_entered_as_five(field):
    with pytest.raises(ValidationError):
        Settings.model_validate(SETTINGS.model_dump() | {field: "5"})


@pytest.mark.parametrize(
    "changes",
    [{"unit": "unit"}, {"price": "0"}, {"category": "hardware", "hardware_kind": "rail"}],
    ids=["board sold by unit", "free board", "hardware sold by area"],
)
def test_catalog_items_that_would_break_a_price_are_refused(changes):
    with pytest.raises(ValidationError):
        CatalogItem.model_validate(CATALOG["back"].model_dump() | changes)


def test_a_retired_item_cannot_be_chosen():
    catalog = CATALOG | {"back": CATALOG["back"].model_copy(update={"active": False})}
    assert [p.code for p in problems(FIRST, catalog, SETTINGS)] == ["unavailable_item"]


@pytest.mark.parametrize(
    "changes",
    [
        {"fronts": [{"item_id": "front:מלמין"}]},
        {"sections": [{"width_mm": 900}, {"width_mm": 900}]},
        {"width_mm": "2000"},
        {"price": 1},
    ],
    ids=[
        "one front for two doors",
        "sections do not fill the width",
        "text as number",
        "unknown field",
    ],
)
def test_impossible_structures_are_refused(changes):
    with pytest.raises(ValidationError):
        wardrobe(REQUESTS[0]["finalSpec"], **changes)
