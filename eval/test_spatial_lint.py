from __future__ import annotations
import json
from pathlib import Path
from eval.spatial_lint import (
    audit_layout,
    build_naive_centerline_layout,
    inset_polygon,
    polygon_area,
    sector_aabb_overlap_m,
    solve_and_repair_layout,
)
from eval.tasks_100 import generate_100_tasks

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "public" / "data"


def _base_valid_two_room_layout() -> dict:
    return {
        "wallThickness": 0.14,
        "lotWidthM": 7.0,
        "lotDepthM": 5.0,
        "rooms": [
            {"name": "Living Room", "role": "living", "x": 0.0, "z": 0.0, "w": 4.6, "d": 5.0},
            {"name": "Bathroom", "role": "bathroom", "x": 4.6, "z": 0.0, "w": 2.4, "d": 5.0},
        ],
        "doors": [
            {"room": "Living Room", "wall": "south", "offset": 0.30, "width": 0.92, "swing": "inward", "hinge": "left"},
            {"room": "Bathroom", "wall": "south", "offset": 0.45, "width": 0.86, "swing": "inward", "hinge": "left"},
        ],
        "windows": [
            {"room": "Living Room", "wall": "south", "offset": 0.70, "width": 1.8},
            {"room": "Bathroom", "wall": "north", "offset": 0.50, "width": 0.9},
        ],
        "fixtures": [
            {"room": "Living Room", "kind": "sofa", "name": "Sofa", "x": 2.2, "z": 2.6, "w": 2.0, "d": 0.88},
            {"room": "Bathroom", "kind": "vanity", "name": "North Vanity", "x": 5.8, "z": 4.3, "w": 0.90, "d": 0.52},
        ],
    }


def test_r1_wall_closure_detects_overlap_and_open_gap() -> None:
    overlapping = _base_valid_two_room_layout()
    overlapping["rooms"][1]["x"] = 4.1
    overlapping["rooms"][1]["w"] = 2.9
    rep_overlap = audit_layout(overlapping)
    assert rep_overlap["rules"]["R1_WALL_CLOSURE"]["passed"] is False
    assert any("overlap" in msg.lower() for msg in rep_overlap["rules"]["R1_WALL_CLOSURE"]["violations"])

    open_gap = _base_valid_two_room_layout()
    open_gap["explicitWalls"] = [
        {"id": "w1", "start": [0.0, 0.0], "end": [7.0, 0.0], "isExterior": True},
        {"id": "w2", "start": [7.0, 0.0], "end": [7.0, 5.0], "isExterior": True},
        {"id": "w3", "start": [7.0, 5.0], "end": [2.2, 5.0], "isExterior": True},
        {"id": "w4", "start": [1.5, 5.0], "end": [0.0, 5.0], "isExterior": True},
        {"id": "w5", "start": [0.0, 5.0], "end": [0.0, 0.0], "isExterior": True},
    ]
    rep_gap = audit_layout(open_gap)
    assert rep_gap["rules"]["R1_WALL_CLOSURE"]["passed"] is False
    assert len(rep_gap["wallGaps"]) >= 1


def test_r2_net_usable_area_catches_wall_thickness_shrinkage() -> None:
    outer = [(0.0, 0.0), (3.5, 0.0), (3.5, 4.0), (0.0, 4.0)]
    inner = inset_polygon(outer, 0.07)
    assert round(polygon_area(outer), 2) == 14.00
    assert round(polygon_area(inner), 2) == 12.97

    task = {
        "lotWidthM": 7.5,
        "lotDepthM": 4.0,
        "wallThicknessM": 0.14,
        "requiresAda1500mm": False,
        "doorSwingClearanceM": 0.05,
        "minWalkwayWidthM": 0.75,
        "wetCoreShaft": [6.0, 3.9],
        "requiredRooms": [
            {"key": "bedroom", "role": "bedroom", "nameEn": "Bedroom", "minNetAreaSqm": 13.5, "requiredFixtures": []},
            {"key": "bathroom", "role": "bathroom", "nameEn": "Bathroom", "minNetAreaSqm": 4.5, "requiredFixtures": []},
        ],
    }
    layout = {
        "wallThickness": 0.14,
        "lotWidthM": 7.5,
        "lotDepthM": 4.0,
        "rooms": [
            {"name": "Bedroom", "role": "bedroom", "x": 0.0, "z": 0.0, "w": 3.5, "d": 4.0},
            {"name": "Bathroom", "role": "bathroom", "x": 3.5, "z": 0.0, "w": 4.0, "d": 4.0},
        ],
        "doors": [
            {"room": "Bedroom", "wall": "south", "offset": 0.4, "width": 0.86, "swing": "inward"},
            {"room": "Bathroom", "wall": "south", "offset": 0.4, "width": 0.86, "swing": "inward"},
        ],
        "windows": [{"room": "Bathroom", "wall": "north", "offset": 0.5, "width": 0.9}],
        "fixtures": [],
    }
    rep = audit_layout(layout, task)
    assert rep["rules"]["R2_NET_USABLE_AREA"]["passed"] is False
    assert any("12.97" in v for v in rep["rules"]["R2_NET_USABLE_AREA"]["violations"])


def test_r3_door_swing_90_arc_catches_4cm_vanity_collision() -> None:
    layout = _base_valid_two_room_layout()
    layout["fixtures"][1] = {
        "room": "Bathroom",
        "kind": "vanity",
        "name": "Near-Door Vanity",
        "x": 5.35,
        "z": 1.20,
        "w": 0.90,
        "d": 0.52,
    }
    rep_fail = audit_layout(layout)
    assert rep_fail["rules"]["R3_DOOR_SWING_90_ARC"]["passed"] is False
    bath_sector = next(s for s in rep_fail["doorSectors"] if s["collides"])
    assert 3.0 <= bath_sector["overlapCm"] <= 6.5

    layout["fixtures"][1]["z"] = 1.32
    rep_clear = audit_layout(layout)
    assert rep_clear["rules"]["R3_DOOR_SWING_90_ARC"]["passed"] is True


def test_r4_ada_1500mm_turning_rejects_135cm_bathroom() -> None:
    layout = {
        "wallThickness": 0.14,
        "lotWidthM": 7.0,
        "lotDepthM": 5.0,
        "rooms": [
            {"name": "Living Room", "role": "living", "x": 0.0, "z": 0.0, "w": 5.65, "d": 5.0},
            {"name": "Narrow Bath", "role": "bathroom", "x": 5.65, "z": 0.0, "w": 1.35, "d": 5.0},
        ],
        "doors": [
            {"room": "Living Room", "wall": "south", "offset": 0.3, "width": 0.92, "swing": "inward"},
            {"room": "Narrow Bath", "wall": "south", "offset": 0.5, "width": 0.76, "swing": "inward"},
        ],
        "windows": [{"room": "Narrow Bath", "wall": "north", "offset": 0.5, "width": 0.8}],
        "fixtures": [
            {"room": "Narrow Bath", "kind": "vanity", "name": "Vanity", "x": 6.32, "z": 4.2, "w": 0.80, "d": 0.48},
        ],
    }
    rep = audit_layout(layout)
    assert rep["rules"]["R4_ADA_1500MM_TURNING"]["passed"] is False
    bath_circle = next(c for c in rep["turningCircles"] if c["role"] == "bathroom")
    assert bath_circle["diameterM"] < 1.50


def test_r5_walkway_clearance_and_r6_wet_ventilation() -> None:
    pinched_bed = _base_valid_two_room_layout()
    pinched_bed["rooms"][0]["name"] = "Tight Bedroom"
    pinched_bed["rooms"][0]["role"] = "bedroom"
    pinched_bed["rooms"][0]["w"] = 2.60
    pinched_bed["rooms"][1]["x"] = 2.60
    pinched_bed["rooms"][1]["w"] = 4.40
    pinched_bed["fixtures"] = [
        {"room": "Tight Bedroom", "kind": "bed", "name": "Queen Bed", "x": 1.30, "z": 3.7, "w": 1.60, "d": 2.05},
        {"room": "Bathroom", "kind": "vanity", "name": "Vanity", "x": 4.80, "z": 4.3, "w": 0.90, "d": 0.52},
    ]
    pinched_bed["windows"] = []
    rep = audit_layout(pinched_bed)
    assert rep["rules"]["R5_WALKWAY_CLEARANCE"]["passed"] is False
    assert rep["rules"]["R6_WET_VENTILATION"]["passed"] is False


def test_calibrated_pascal_mcp_specimens_and_100_task_solver() -> None:
    door_clash = json.loads((DATA_DIR / "specimen-fail-door-clash.json").read_text(encoding="utf-8"))
    rep_clash = audit_layout(door_clash)
    assert rep_clash["overallPassed"] is False
    assert rep_clash["rules"]["R3_DOOR_SWING_90_ARC"]["passed"] is False

    ada_pinch = json.loads((DATA_DIR / "specimen-fail-ada-pinch.json").read_text(encoding="utf-8"))
    rep_pinch = audit_layout(ada_pinch)
    assert rep_pinch["overallPassed"] is False
    assert rep_pinch["rules"]["R4_ADA_1500MM_TURNING"]["passed"] is False
    assert rep_pinch["rules"]["R6_WET_VENTILATION"]["passed"] is False

    gold = json.loads((DATA_DIR / "specimen-gold-repaired.json").read_text(encoding="utf-8"))
    rep_gold = audit_layout(gold)
    assert rep_gold["overallPassed"] is True
    assert rep_gold["passedRuleCount"] == 6

    tasks = generate_100_tasks()
    assert len(tasks) == 100
    assert sum(1 for t in tasks if t["inLiveSample20"]) == 20
    for t in tasks:
        _, solved_rep, _ = solve_and_repair_layout(t)
        assert solved_rep["overallPassed"] is True
        naive_rep = audit_layout(build_naive_centerline_layout(t), t)
        assert naive_rep["rules"]["R1_WALL_CLOSURE"]["passed"] is True


def test_sector_boundary_tangency_reports_zero_overlap() -> None:
    import math

    tangency_overlap = sector_aabb_overlap_m(
        (0.0, 0.0),
        0.91,
        0.0,
        math.pi * 0.5,
        (0.91, 0.2, 1.5, 0.8),
    )
    assert tangency_overlap == 0.0
