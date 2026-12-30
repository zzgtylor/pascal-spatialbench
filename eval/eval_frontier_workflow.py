import asyncio
import json
import os
import time

TASKS_PATH = "/Users/jason/.gemini/antigravity/scratch/pascal-spatialbench/public/data/spatialbench-100-tasks.json"
OUT_PATH = "/Users/jason/.gemini/antigravity/brain/1c5ac310-0d1a-4026-9fec-e02e5c7df812/scratch/frontier_raw_outputs.json"

LAYOUT_SCHEMA = {
    "type": "object",
    "properties": {
        "rooms": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "role": {"type": "string"},
                    "x": {"type": "number"},
                    "z": {"type": "number"},
                    "w": {"type": "number"},
                    "d": {"type": "number"},
                },
                "required": ["name", "role", "x", "z", "w", "d"],
            },
        },
        "doors": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "room": {"type": "string"},
                    "wall": {"type": "string"},
                    "offset": {"type": "number"},
                    "width": {"type": "number"},
                    "swing": {"type": "string"},
                },
                "required": ["room", "wall", "offset", "width", "swing"],
            },
        },
        "windows": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "room": {"type": "string"},
                    "wall": {"type": "string"},
                    "offset": {"type": "number"},
                    "width": {"type": "number"},
                },
                "required": ["room", "wall", "offset", "width"],
            },
        },
        "fixtures": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "room": {"type": "string"},
                    "kind": {"type": "string"},
                    "x": {"type": "number"},
                    "z": {"type": "number"},
                    "w": {"type": "number"},
                    "d": {"type": "number"},
                },
                "required": ["room", "kind", "x", "z", "w", "d"],
            },
        },
    },
    "required": ["rooms", "doors", "windows", "fixtures"],
}

SPEC_EXTRACTION_SCHEMA = {
    "type": "object",
    "properties": {
        "bathPlacement": {"type": "string", "enum": ["west", "center", "east"]},
        "lotWidthM": {"type": "number"},
        "lotDepthM": {"type": "number"},
        "wallThicknessM": {"type": "number"},
        "minWalkwayWidthM": {"type": "number"},
        "requiresAda1500mm": {"type": "boolean"},
        "wetCoreShaft": {
            "type": "array",
            "items": {"type": "number"},
        },
        "requiredRooms": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "nameEn": {"type": "string"},
                    "role": {"type": "string", "enum": ["living", "bedroom", "bathroom", "study"]},
                    "minNetAreaSqm": {"type": "number"},
                    "requiredFixtures": {
                        "type": "array",
                        "items": {"type": "string"},
                    },
                },
                "required": ["nameEn", "role", "minNetAreaSqm", "requiredFixtures"],
            },
        },
    },
    "required": [
        "bathPlacement",
        "lotWidthM",
        "lotDepthM",
        "wallThicknessM",
        "minWalkwayWidthM",
        "requiresAda1500mm",
        "wetCoreShaft",
        "requiredRooms",
    ],
}


def build_raw_prompt(task):
    req_lines = ", ".join(
        f"{r['nameEn']} [role={r['role']}, minNet={r['minNetAreaSqm']}m2, fixtures={r['requiredFixtures']}]"
        for r in task["requiredRooms"]
    )
    ada_clause = " and all rooms" if task["requiresAda1500mm"] else ""
    return (
        "Do NOT call any file or search tools. Immediately call finish with a valid 2D floorplan JSON layout.\n"
        "Coordinate conventions: rooms are axis-aligned rectangles {name, role, x, z, w, d} tiling [0, lotW] x [0, lotD] "
        "with wall thickness 0.14m (inner usable net area insets each room boundary inward by 0.07m per wall). "
        "doors have {room, wall ('south'|'north'|'east'|'west'), offset (0..1 fraction along wall), width (m), swing ('inward')}. "
        "windows have {room, wall, offset (0..1 fraction), width (m)}. "
        "fixtures have {room, kind ('vanity'|'bed'|'sofa'), x, z, w, d} where (x, z) is the fixture center in lot meters.\n\n"
        f"Task {task['id']}: Lot {task['lotWidthM']}m x {task['lotDepthM']}m (origin 0,0 to {task['lotWidthM']},{task['lotDepthM']}; wallThickness=0.14m). "
        f"Required rooms: {req_lines}. "
        f"Walkway >= {task['minWalkwayWidthM']}m; 90-deg door swing (width+0.05m) must not hit fixtures; "
        f"1.50m turning circle required in bathroom{ada_clause}; "
        f"bathroom needs exterior window or <=0.20m to shaft ({task['wetCoreShaft'][0]}, {task['wetCoreShaft'][1]})."
    )


def build_spec_extraction_prompt(task):
    return (
        "Do NOT call any file or search tools. Parse the natural-language architectural brief below into structured constraint JSON for pascal-spatial-lint and call finish immediately.\n\n"
        f"Architectural Brief ({task['id']}): {task['promptEn']}"
    )


with open(TASKS_PATH, "r", encoding="utf-8") as f:
    raw_tasks_payload = json.load(f)
all_tasks = (
    raw_tasks_payload["tasks"]
    if isinstance(raw_tasks_payload, dict) and "tasks" in raw_tasks_payload
    else raw_tasks_payload
)
live_tasks = [t for t in all_tasks if isinstance(t, dict) and t.get("inLiveSample20")]

existing = {"flash_raw": {}, "pro_raw": {}, "flash_spec": {}}
if os.path.exists(OUT_PATH):
    try:
        with open(OUT_PATH, "r", encoding="utf-8") as f:
            existing = json.load(f)
    except Exception:
        pass


def save_checkpoint():
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(existing, f, ensure_ascii=False, indent=2)


async def eval_single(task, model_tier, mode):
    bucket = f"{model_tier}_{mode}"
    tid = task["id"]
    if tid in existing.get(bucket, {}) and not existing[bucket][tid].get("error"):
        return existing[bucket][tid]

    prompt_text = build_raw_prompt(task) if mode == "raw" else build_spec_extraction_prompt(task)
    schema = LAYOUT_SCHEMA if mode == "raw" else SPEC_EXTRACTION_SCHEMA

    last_err = None
    for attempt in range(3):
        t0 = time.perf_counter()
        a = agent(
            type_name="spatialbench-zero-shot-llm",
            model=model_tier,
            role=f"{model_tier}-{mode}-{tid}",
        )
        try:
            parsed = await a(prompt_text, schema)
            wall_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            tok = tokens_used(a)
            cid = a.conversation_id
            del a
            rec = {
                "taskId": tid,
                "tierId": task["tierId"],
                "modelTier": model_tier,
                "mode": mode,
                "wallLatencyMs": wall_ms,
                "outputTokens": int(tok.get("output_tokens", 0)),
                "inputTokens": int(tok.get("input_tokens", 0)),
                "totalTokens": int(tok.get("total_tokens", 0)),
                "conversationId": cid,
                "parsed": parsed,
                "error": None,
            }
            return rec
        except Exception as exc:
            last_err = str(exc)
            try:
                del a
            except Exception:
                pass
            await asyncio.sleep(1.5 * (attempt + 1))

    return {
        "taskId": tid,
        "tierId": task["tierId"],
        "modelTier": model_tier,
        "mode": mode,
        "wallLatencyMs": 0.0,
        "outputTokens": 0,
        "inputTokens": 0,
        "totalTokens": 0,
        "conversationId": None,
        "parsed": None,
        "error": last_err,
    }


for model_tier, mode in [("flash", "raw"), ("pro", "raw"), ("flash", "spec")]:
    phase(f"Eval {model_tier} ({mode}) on n=20")
    bucket = f"{model_tier}_{mode}"
    if bucket not in existing:
        existing[bucket] = {}
    for start_i in range(0, len(live_tasks), 5):
        batch = live_tasks[start_i : start_i + 5]
        results = await parallel(batch, lambda t, mt=model_tier, md=mode: eval_single(t, mt, md))
        for r in results:
            existing[bucket][r["taskId"]] = r
        save_checkpoint()
        ok_cnt = sum(1 for v in existing[bucket].values() if not v.get("error"))
        log(f"{bucket}: completed {len(existing[bucket])}/20 ({ok_cnt} ok)")

print("ALL_FRONTIER_EVALS_SAVED:", OUT_PATH)
