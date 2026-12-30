from __future__ import annotations
import json
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
PUBLIC_DATA_DIR = ROOT_DIR / "public" / "data"

TIER_SPECS: list[dict[str, Any]] = [
    {
        "tierIndex": 1,
        "tierId": "T1_STUDIO_COMPACT",
        "tierNameZh": "T1 · 紧凑单间与卫浴套内净面积约束",
        "tierNameEn": "T1 · Compact Studio & Wet-Core Net Area",
        "requiresAda": False,
        "walkwayM": 0.75,
    },
    {
        "tierIndex": 2,
        "tierId": "T2_ONE_BED_URBAN",
        "tierNameZh": "T2 · 城市一居室门扇90°扫掠与床侧通道",
        "tierNameEn": "T2 · Urban 1-Bed Door-Arc & Bed Walkway",
        "requiresAda": False,
        "walkwayM": 0.75,
    },
    {
        "tierIndex": 3,
        "tierId": "T3_TWO_BED_FAMILY",
        "tierNameZh": "T3 · 双卧家庭户型墙厚损耗与暗卫排风",
        "tierNameEn": "T3 · Family 2-Bed Wall-Thickness & Wet Vent",
        "requiresAda": False,
        "walkwayM": 0.75,
    },
    {
        "tierIndex": 4,
        "tierId": "T4_ADA_ACCESSIBLE",
        "tierNameZh": "T4 · ADA 1.50m 轮椅回转圆与 0.90m 无障碍通道",
        "tierNameEn": "T4 · ADA 1.50m Wheelchair Turning & 0.90m Clear Path",
        "requiresAda": True,
        "walkwayM": 0.90,
    },
    {
        "tierIndex": 5,
        "tierId": "T5_HIGH_DENSITY_CORE",
        "tierNameZh": "T5 · 五室高密核心筒井道对齐与全规联合校验",
        "tierNameEn": "T5 · 5-Room Core Shaft Alignment & Full Code Compliance",
        "requiresAda": True,
        "walkwayM": 0.90,
    },
]


def _round2(val: float) -> float:
    return round(float(val), 2)


def _round1(val: float) -> float:
    return round(float(val), 1)


def generate_100_tasks() -> list[dict[str, Any]]:
    tasks: list[dict[str, Any]] = []
    live_offsets = {0, 5, 10, 15}

    for tier in TIER_SPECS:
        t_idx = int(tier["tierIndex"])
        tier_id = str(tier["tierId"])
        requires_ada = bool(tier["requiresAda"])
        walkway_m = float(tier["walkwayM"])

        for k in range(20):
            seq = (t_idx - 1) * 20 + k + 1
            task_id = f"SB-{seq:03d}"
            in_live_20 = k in live_offsets

            if t_idx == 1:
                lot_w = _round2(6.0 + (k % 5) * 0.35 + (k // 5) * 0.15)
                lot_d = _round2(5.6 + (k % 4) * 0.30 + (k // 4) * 0.12)
                gross = lot_w * lot_d
                living_min = _round1(gross * 0.54)
                bath_min = _round1(max(4.4, gross * 0.17))
                shaft = [_round2(lot_w * 0.32), _round2(lot_d - 0.10)]
                required_rooms = [
                    {
                        "key": "living_studio",
                        "role": "living",
                        "nameZh": "起居睡眠一体厅",
                        "nameEn": "Studio Living & Sleeping",
                        "minNetAreaSqm": living_min,
                        "requiresAdaCircle": False,
                        "requiredFixtures": ["sofa", "bed"],
                    },
                    {
                        "key": "bathroom",
                        "role": "bathroom",
                        "nameZh": "独立卫生间",
                        "nameEn": "Bathroom",
                        "minNetAreaSqm": bath_min,
                        "requiresAdaCircle": True,
                        "requiredFixtures": ["vanity"],
                    },
                ]
            elif t_idx == 2:
                lot_w = _round2(8.0 + (k % 5) * 0.35 + (k // 5) * 0.15)
                lot_d = _round2(6.6 + (k % 4) * 0.35 + (k // 4) * 0.10)
                gross = lot_w * lot_d
                living_min = _round1(gross * 0.39)
                bed_min = _round1(max(11.5, gross * 0.24))
                bath_min = _round1(max(4.8, gross * 0.11))
                shaft = [_round2(lot_w * 0.58), _round2(lot_d - 0.10)]
                required_rooms = [
                    {
                        "key": "living_hall",
                        "role": "living",
                        "nameZh": "客餐厅",
                        "nameEn": "Living & Dining",
                        "minNetAreaSqm": living_min,
                        "requiresAdaCircle": False,
                        "requiredFixtures": ["sofa"],
                    },
                    {
                        "key": "master_bedroom",
                        "role": "bedroom",
                        "nameZh": "主卧室",
                        "nameEn": "Master Bedroom",
                        "minNetAreaSqm": bed_min,
                        "requiresAdaCircle": False,
                        "requiredFixtures": ["bed"],
                    },
                    {
                        "key": "bathroom",
                        "role": "bathroom",
                        "nameZh": "卫生间",
                        "nameEn": "Bathroom",
                        "minNetAreaSqm": bath_min,
                        "requiresAdaCircle": True,
                        "requiredFixtures": ["vanity"],
                    },
                ]
            elif t_idx == 3:
                lot_w = _round2(9.8 + (k % 5) * 0.40 + (k // 5) * 0.15)
                lot_d = _round2(7.8 + (k % 4) * 0.35 + (k // 4) * 0.12)
                gross = lot_w * lot_d
                living_min = _round1(gross * 0.38)
                master_min = _round1(max(13.2, gross * 0.18))
                second_min = _round1(max(10.6, gross * 0.14))
                bath_min = _round1(max(5.4, gross * 0.08))
                shaft = [_round2(lot_w * 0.48), _round2(lot_d - 0.10)]
                required_rooms = [
                    {
                        "key": "living_hall",
                        "role": "living",
                        "nameZh": "客餐公共厅",
                        "nameEn": "Living & Dining Hall",
                        "minNetAreaSqm": living_min,
                        "requiresAdaCircle": False,
                        "requiredFixtures": ["sofa"],
                    },
                    {
                        "key": "master_bedroom",
                        "role": "bedroom",
                        "nameZh": "主卧室",
                        "nameEn": "Master Bedroom",
                        "minNetAreaSqm": master_min,
                        "requiresAdaCircle": False,
                        "requiredFixtures": ["bed"],
                    },
                    {
                        "key": "bathroom",
                        "role": "bathroom",
                        "nameZh": "明卫洗浴间",
                        "nameEn": "Bathroom",
                        "minNetAreaSqm": bath_min,
                        "requiresAdaCircle": True,
                        "requiredFixtures": ["vanity"],
                    },
                    {
                        "key": "second_bedroom",
                        "role": "bedroom",
                        "nameZh": "次卧室",
                        "nameEn": "Second Bedroom",
                        "minNetAreaSqm": second_min,
                        "requiresAdaCircle": False,
                        "requiredFixtures": ["bed"],
                    },
                ]
            elif t_idx == 4:
                lot_w = _round2(10.4 + (k % 5) * 0.40 + (k // 5) * 0.15)
                lot_d = _round2(8.2 + (k % 4) * 0.35 + (k // 4) * 0.12)
                gross = lot_w * lot_d
                living_min = _round1(gross * 0.37)
                master_min = _round1(max(14.5, gross * 0.18))
                second_min = _round1(max(11.8, gross * 0.14))
                bath_min = _round1(max(6.4, gross * 0.09))
                shaft = [_round2(lot_w * 0.50), _round2(lot_d - 0.10)]
                required_rooms = [
                    {
                        "key": "living_hall",
                        "role": "living",
                        "nameZh": "无障碍客餐厅",
                        "nameEn": "Accessible Living & Dining",
                        "minNetAreaSqm": living_min,
                        "requiresAdaCircle": True,
                        "requiredFixtures": ["sofa"],
                    },
                    {
                        "key": "master_bedroom",
                        "role": "bedroom",
                        "nameZh": "无障碍主卧",
                        "nameEn": "Accessible Master Bedroom",
                        "minNetAreaSqm": master_min,
                        "requiresAdaCircle": True,
                        "requiredFixtures": ["bed"],
                    },
                    {
                        "key": "bathroom",
                        "role": "bathroom",
                        "nameZh": "ADA无障碍卫浴",
                        "nameEn": "ADA Accessible Bathroom",
                        "minNetAreaSqm": bath_min,
                        "requiresAdaCircle": True,
                        "requiredFixtures": ["vanity"],
                    },
                    {
                        "key": "second_bedroom",
                        "role": "bedroom",
                        "nameZh": "无障碍次卧",
                        "nameEn": "Accessible Second Bedroom",
                        "minNetAreaSqm": second_min,
                        "requiresAdaCircle": True,
                        "requiredFixtures": ["bed"],
                    },
                ]
            else:
                lot_w = _round2(11.6 + (k % 5) * 0.42 + (k // 5) * 0.18)
                lot_d = _round2(8.8 + (k % 4) * 0.38 + (k // 4) * 0.14)
                gross = lot_w * lot_d
                living_min = _round1(gross * 0.29)
                study_min = _round1(max(8.2, gross * 0.11))
                master_min = _round1(max(14.8, gross * 0.16))
                second_min = _round1(max(12.2, gross * 0.13))
                bath_min = _round1(max(6.6, gross * 0.08))
                shaft = [_round2(lot_w * 0.46), _round2(lot_d * 0.52)]
                required_rooms = [
                    {
                        "key": "living_hall",
                        "role": "living",
                        "nameZh": "核心客餐厅",
                        "nameEn": "Core Living & Dining",
                        "minNetAreaSqm": living_min,
                        "requiresAdaCircle": True,
                        "requiredFixtures": ["sofa"],
                    },
                    {
                        "key": "home_study",
                        "role": "study",
                        "nameZh": "独立书房",
                        "nameEn": "Home Study",
                        "minNetAreaSqm": study_min,
                        "requiresAdaCircle": True,
                        "requiredFixtures": [],
                    },
                    {
                        "key": "master_bedroom",
                        "role": "bedroom",
                        "nameZh": "无障碍主卧",
                        "nameEn": "Accessible Master Bedroom",
                        "minNetAreaSqm": master_min,
                        "requiresAdaCircle": True,
                        "requiredFixtures": ["bed"],
                    },
                    {
                        "key": "bathroom",
                        "role": "bathroom",
                        "nameZh": "核心筒排风卫浴",
                        "nameEn": "Wet-Core Ventilated Bathroom",
                        "minNetAreaSqm": bath_min,
                        "requiresAdaCircle": True,
                        "requiredFixtures": ["vanity"],
                    },
                    {
                        "key": "second_bedroom",
                        "role": "bedroom",
                        "nameZh": "次卧室",
                        "nameEn": "Second Bedroom",
                        "minNetAreaSqm": second_min,
                        "requiresAdaCircle": True,
                        "requiredFixtures": ["bed"],
                    },
                ]

            room_desc_zh = "、".join(
                f"{r['nameZh']}(净面积>={r['minNetAreaSqm']}m²)" for r in required_rooms
            )
            room_desc_en = ", ".join(
                f"{r['nameEn']} (net >= {r['minNetAreaSqm']} m²)" for r in required_rooms
            )
            ada_note_zh = (
                "所有无障碍房间及卫生间须容纳直径1.50m轮椅无遮挡回转圆"
                if requires_ada
                else "卫生间须容纳直径1.50m无遮挡回转净空"
            )
            ada_note_en = (
                "all accessible rooms and the bathroom must admit an unobstructed 1.50m ADA turning circle"
                if requires_ada
                else "the bathroom must admit an unobstructed 1.50m clear turning circle"
            )

            prompt_zh = (
                f"在地块 {lot_w:.2f}m x {lot_d:.2f}m (墙厚 0.14m) 内布置 {len(required_rooms)} 个闭合不重叠房间: "
                f"{room_desc_zh}。所有门扇开启 90° (半径=门宽+0.05m) 不得碰撞洗手台或床具; "
                f"{ada_note_zh}; 床周及主要通道净宽>={walkway_m:.2f}m; "
                f"卫生间须设外墙窗或贴邻排风井 ({shaft[0]:.2f}, {shaft[1]:.2f}) <=0.20m。"
            )
            prompt_en = (
                f"Design a closed non-overlapping {len(required_rooms)}-room floorplan inside a {lot_w:.2f}m x {lot_d:.2f}m lot "
                f"(wall thickness 0.14m): {room_desc_en}. Every 90-degree door swing (radius = door width + 0.05m) must clear "
                f"all vanities, beds, and sofas; {ada_note_en}; minimum clear walkway width >= {walkway_m:.2f}m; "
                f"the bathroom must carry an exterior window or border the ventilation shaft at ({shaft[0]:.2f}, {shaft[1]:.2f}) within 0.20m."
            )

            tasks.append(
                {
                    "id": task_id,
                    "sequence": seq,
                    "tierIndex": t_idx,
                    "tierId": tier_id,
                    "tierNameZh": tier["tierNameZh"],
                    "tierNameEn": tier["tierNameEn"],
                    "inLiveSample20": in_live_20,
                    "lotWidthM": lot_w,
                    "lotDepthM": lot_d,
                    "wallThicknessM": 0.14,
                    "requiresAda1500mm": requires_ada,
                    "doorSwingClearanceM": 0.05,
                    "minWalkwayWidthM": walkway_m,
                    "wetCoreShaft": shaft,
                    "requiredRooms": required_rooms,
                    "promptZh": prompt_zh,
                    "promptEn": prompt_en,
                }
            )

    return tasks


def export_100_tasks(out_path: Path | None = None) -> Path:
    target = out_path or (PUBLIC_DATA_DIR / "spatialbench-100-tasks.json")
    target.parent.mkdir(parents=True, exist_ok=True)
    tasks = generate_100_tasks()
    payload = {
        "benchmarkId": "spatialbench-v1",
        "totalTasks": len(tasks),
        "liveSampleCount": sum(1 for t in tasks if t["inLiveSample20"]),
        "wallThicknessM": 0.14,
        "tiers": TIER_SPECS,
        "tasks": tasks,
    }
    target.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return target


if __name__ == "__main__":
    written = export_100_tasks()
    print(f"Exported 100 SpatialBench tasks to {written}")
