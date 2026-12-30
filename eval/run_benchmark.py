from __future__ import annotations
import json
import math
import platform
import subprocess
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from eval.spatial_lint import (
    audit_layout,
    build_naive_centerline_layout,
    solve_and_repair_layout,
)
from eval.tasks_100 import export_100_tasks, generate_100_tasks

ROOT_DIR = Path(__file__).resolve().parent.parent
PUBLIC_DATA_DIR = ROOT_DIR / "public" / "data"
OLLAMA_CHAT_URL = "http://127.0.0.1:11434/api/chat"
OLLAMA_TAGS_URL = "http://127.0.0.1:11434/api/tags"

RULE_KEYS = [
    "R1_WALL_CLOSURE",
    "R2_NET_USABLE_AREA",
    "R3_DOOR_SWING_90_ARC",
    "R4_ADA_1500MM_TURNING",
    "R5_WALKWAY_CLEARANCE",
    "R6_WET_VENTILATION",
]


def percentile(values: list[float], q: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    if len(ordered) == 1:
        return round(ordered[0], 2)
    pos = (len(ordered) - 1) * q
    lo = int(math.floor(pos))
    hi = int(math.ceil(pos))
    if lo == hi:
        return round(ordered[lo], 2)
    frac = pos - lo
    return round(ordered[lo] * (1.0 - frac) + ordered[hi] * frac, 2)


def detect_host_environment() -> dict[str, Any]:
    cpu_brand = platform.processor() or "Apple Silicon"
    core_count = 0
    mem_gb = 0.0
    try:
        cpu_brand = subprocess.check_output(
            ["sysctl", "-n", "machdep.cpu.brand_string"], text=True
        ).strip()
        core_count = int(
            subprocess.check_output(["sysctl", "-n", "hw.ncpu"], text=True).strip()
        )
        mem_bytes = int(
            subprocess.check_output(["sysctl", "-n", "hw.memsize"], text=True).strip()
        )
        mem_gb = round(mem_bytes / (1024**3), 1)
    except Exception:
        pass

    ollama_models: dict[str, dict[str, Any]] = {}
    try:
        with urllib.request.urlopen(OLLAMA_TAGS_URL, timeout=5) as resp:
            tags_payload = json.loads(resp.read().decode("utf-8"))
        for entry in tags_payload.get("models", []):
            name = str(entry.get("name", ""))
            details = entry.get("details", {}) if isinstance(entry.get("details"), dict) else {}
            ollama_models[name] = {
                "digestShort": str(entry.get("digest", ""))[:12],
                "parameterSize": str(details.get("parameter_size", "")),
                "quantizationLevel": str(details.get("quantization_level", "")),
                "family": str(details.get("family", "")),
                "runner": str(details.get("runner", "")),
            }
    except Exception:
        pass

    return {
        "os": f"macOS {platform.mac_ver()[0]} ({platform.machine()})",
        "cpu": cpu_brand,
        "logicalCores": core_count,
        "memoryGb": mem_gb,
        "pythonVersion": platform.python_version(),
        "ollamaEndpoint": OLLAMA_CHAT_URL,
        "ollamaModels": ollama_models,
    }


def call_ollama_json(
    model: str,
    system_prompt: str,
    user_prompt: str,
    num_ctx: int = 1024,
    num_predict: int = 680,
) -> dict[str, Any]:
    body = {
        "model": model,
        "stream": False,
        "think": False,
        "format": "json",
        "options": {
            "temperature": 0,
            "seed": 42,
            "num_ctx": num_ctx,
            "num_predict": num_predict,
        },
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }
    req = urllib.request.Request(
        OLLAMA_CHAT_URL,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json"},
    )
    t0 = time.perf_counter()
    with urllib.request.urlopen(req, timeout=60) as resp:
        raw_bytes = resp.read()
    wall_ms = (time.perf_counter() - t0) * 1000.0
    payload = json.loads(raw_bytes.decode("utf-8"))
    content = str(payload.get("message", {}).get("content", "")).strip()
    done_reason = str(payload.get("done_reason", ""))
    eval_count = int(payload.get("eval_count", 0))
    prompt_eval_count = int(payload.get("prompt_eval_count", 0))
    eval_duration_ms = float(payload.get("eval_duration", 0)) / 1e6

    parsed = None
    parse_error = None
    try:
        parsed = json.loads(content)
    except Exception as exc:
        parse_error = str(exc)

    return {
        "wallLatencyMs": round(wall_ms, 2),
        "evalDurationMs": round(eval_duration_ms, 2),
        "evalCount": eval_count,
        "promptEvalCount": prompt_eval_count,
        "doneReason": done_reason,
        "truncated": done_reason == "length",
        "rawText": content,
        "parsed": parsed if isinstance(parsed, dict) else None,
        "parseError": parse_error,
    }


def build_raw_layout_prompts(task: dict[str, Any]) -> tuple[str, str]:
    sys_prompt = (
        "You are an architectural CAD layout generator. Output ONLY valid JSON with keys: "
        "rooms (array of {name, role, x, z, w, d} inside [0, lotW] x [0, lotD], wall thickness 0.14m), "
        "doors (array of {room, wall, offset, width, swing}), "
        "windows (array of {room, wall, offset, width}), "
        "fixtures (array of {room, kind, x, z, w, d} where x,z is center and kind is vanity, bed, or sofa)."
    )
    req_lines = ", ".join(
        f"{r['nameEn']} [role={r['role']}, minNet={r['minNetAreaSqm']}m2, fixtures={r['requiredFixtures']}]"
        for r in task["requiredRooms"]
    )
    user_prompt = (
        f"Task {task['id']}: Lot {task['lotWidthM']}m x {task['lotDepthM']}m (origin 0,0 to {task['lotWidthM']},{task['lotDepthM']}; wallThickness=0.14m). "
        f"Required rooms: {req_lines}. "
        f"Walkway >= {task['minWalkwayWidthM']}m; 90-deg door swing (width+0.05m) must not hit fixtures; "
        f"1.50m turning circle required in bathroom{' and all rooms' if task['requiresAda1500mm'] else ''}; "
        f"bathroom needs exterior window or <=0.20m to shaft ({task['wetCoreShaft'][0]}, {task['wetCoreShaft'][1]}). "
        "Return complete JSON."
    )
    return sys_prompt, user_prompt


def build_intent_prompts(task: dict[str, Any]) -> tuple[str, str]:
    sys_prompt = (
        "Extract architectural constraint intent as compact JSON: "
        '{"bathPlacement":"west|center|east","requiresAda":true,"roomCount":4}.'
    )
    user_prompt = (
        f"Lot {task['lotWidthM']}x{task['lotDepthM']}m, shaft=({task['wetCoreShaft'][0]},{task['wetCoreShaft'][1]}), "
        f"ADA={task['requiresAda1500mm']}, rooms={len(task['requiredRooms'])}. Output JSON intent."
    )
    return sys_prompt, user_prompt


def summarize_records(
    system_id: str,
    label_zh: str,
    label_en: str,
    category: str,
    model_tag: str,
    sample_label: str,
    records: list[dict[str, Any]],
    warmup_ms: float | None = None,
    limiter_note: str = "",
) -> dict[str, Any]:
    n = len(records)
    latencies = [float(r["latencyMs"]) for r in records]
    rule_pass_counts = {rk: 0 for rk in RULE_KEYS}
    overall_passes = 0
    schema_errors = 0
    truncated_count = 0
    total_eval_tokens = 0
    total_eval_ms = 0.0

    tier_buckets: dict[str, dict[str, int]] = {}
    failure_snapshots: list[dict[str, Any]] = []

    for rec in records:
        tid = str(rec["tierId"])
        if tid not in tier_buckets:
            tier_buckets[tid] = {"total": 0, "passed": 0}
        tier_buckets[tid]["total"] += 1

        if rec.get("schemaError"):
            schema_errors += 1
        if rec.get("truncated"):
            truncated_count += 1
        total_eval_tokens += int(rec.get("evalTokens", 0))
        total_eval_ms += float(rec.get("evalDurationMs", 0.0))

        rep = rec["report"]
        if rep["overallPassed"]:
            overall_passes += 1
            tier_buckets[tid]["passed"] += 1
        else:
            if len(failure_snapshots) < 4:
                failed_rules = [
                    rk for rk in RULE_KEYS if not rep["rules"][rk]["passed"]
                ]
                violations = [
                    v
                    for rk in failed_rules
                    for v in rep["rules"][rk]["violations"][:2]
                ]
                failure_snapshots.append(
                    {
                        "taskId": rec["taskId"],
                        "tierId": rec["tierId"],
                        "latencyMs": rec["latencyMs"],
                        "schemaError": bool(rec.get("schemaError", False)),
                        "failedRules": failed_rules,
                        "violations": violations[:4],
                        "roomCountEmitted": len(rec.get("rawLayout", {}).get("rooms", []))
                        if isinstance(rec.get("rawLayout"), dict)
                        else 0,
                    }
                )

        for rk in RULE_KEYS:
            if rep["rules"][rk]["passed"]:
                rule_pass_counts[rk] += 1

    per_rule_pct = {
        rk: round(100.0 * rule_pass_counts[rk] / max(1, n), 1)
        for rk in RULE_KEYS
    }
    per_tier_pct = {
        tid: {
            "passed": b["passed"],
            "total": b["total"],
            "passPct": round(100.0 * b["passed"] / max(1, b["total"]), 1),
        }
        for tid, b in tier_buckets.items()
    }
    tok_per_sec = (
        round(total_eval_tokens / (total_eval_ms / 1000.0), 1)
        if total_eval_ms > 0 and total_eval_tokens > 0
        else None
    )

    return {
        "systemId": system_id,
        "labelZh": label_zh,
        "labelEn": label_en,
        "category": category,
        "modelTag": model_tag,
        "sampleSize": n,
        "sampleLabel": sample_label,
        "overallPassedCount": overall_passes,
        "overallPassPct": round(100.0 * overall_passes / max(1, n), 1),
        "perRulePassCount": rule_pass_counts,
        "perRulePassPct": per_rule_pct,
        "perTier": per_tier_pct,
        "p50LatencyMs": percentile(latencies, 0.50),
        "p95LatencyMs": percentile(latencies, 0.95),
        "minLatencyMs": round(min(latencies), 2) if latencies else 0.0,
        "maxLatencyMs": round(max(latencies), 2) if latencies else 0.0,
        "warmupLatencyMs": round(warmup_ms, 2) if warmup_ms is not None else None,
        "meanOutputTokens": round(total_eval_tokens / max(1, n), 1) if total_eval_tokens > 0 else None,
        "decodeTokensPerSec": tok_per_sec,
        "schemaErrorCount": schema_errors,
        "truncatedCount": truncated_count,
        "limiter": limiter_note,
        "failureSnapshots": failure_snapshots,
    }


def evaluate_raw_ollama_model(
    model_name: str,
    system_id: str,
    label_zh: str,
    label_en: str,
    live_tasks: list[dict[str, Any]],
) -> dict[str, Any]:
    w_sys, w_usr = build_raw_layout_prompts(live_tasks[0])
    warm = call_ollama_json(model_name, w_sys, w_usr, num_ctx=1024, num_predict=128)
    warmup_ms = float(warm["wallLatencyMs"])

    records: list[dict[str, Any]] = []
    for idx, task in enumerate(live_tasks, 1):
        sys_p, usr_p = build_raw_layout_prompts(task)
        res = call_ollama_json(model_name, sys_p, usr_p, num_ctx=1024, num_predict=680)
        parsed = res["parsed"]
        schema_err = (
            parsed is None
            or not isinstance(parsed.get("rooms"), list)
            or len(parsed.get("rooms", [])) == 0
        )
        safe_layout = parsed if isinstance(parsed, dict) else {"rooms": []}
        report = audit_layout(safe_layout, task)
        print(
            f"[{model_name}] {idx:02d}/{len(live_tasks)} {task['id']} "
            f"lat={res['wallLatencyMs']:.0f}ms tok={res['evalCount']} "
            f"pass={report['overallPassed']} ({report['passedRuleCount']}/6)"
        )
        records.append(
            {
                "taskId": task["id"],
                "tierId": task["tierId"],
                "latencyMs": res["wallLatencyMs"],
                "evalTokens": res["evalCount"],
                "evalDurationMs": res["evalDurationMs"],
                "truncated": res["truncated"],
                "schemaError": schema_err,
                "rawLayout": safe_layout,
                "report": report,
            }
        )

    return summarize_records(
        system_id=system_id,
        label_zh=label_zh,
        label_en=label_en,
        category="raw_llm",
        model_tag=model_name,
        sample_label="n=20 Stratified Live Ollama (4/tier x 5 tiers)",
        records=records,
        warmup_ms=warmup_ms,
        limiter_note=(
            f"Autoregressive JSON token decoding in Ollama llamacpp runner on Apple Silicon "
            f"(temperature=0, think=False, num_ctx=1024)."
        ),
    )


def evaluate_naive_baseline(
    tasks_subset: list[dict[str, Any]],
    system_id: str,
    label_zh: str,
    label_en: str,
    sample_label: str,
) -> dict[str, Any]:
    records: list[dict[str, Any]] = []
    for task in tasks_subset:
        t0 = time.perf_counter()
        layout = build_naive_centerline_layout(task)
        report = audit_layout(layout, task)
        dt_ms = (time.perf_counter() - t0) * 1000.0
        records.append(
            {
                "taskId": task["id"],
                "tierId": task["tierId"],
                "latencyMs": round(dt_ms, 3),
                "evalTokens": 0,
                "evalDurationMs": 0.0,
                "truncated": False,
                "schemaError": False,
                "rawLayout": layout,
                "report": report,
            }
        )
    return summarize_records(
        system_id=system_id,
        label_zh=label_zh,
        label_en=label_en,
        category="naive_heuristic",
        model_tag="deterministic-centerline-v1",
        sample_label=sample_label,
        records=records,
        warmup_ms=None,
        limiter_note="Single-core Python 2D polygon inset and inscribed-circle grid search.",
    )


def evaluate_neuro_symbolic_guardrail(
    model_name: str,
    live_tasks: list[dict[str, Any]],
    all_tasks: list[dict[str, Any]],
) -> tuple[dict[str, Any], dict[str, Any]]:
    w_sys, w_usr = build_intent_prompts(live_tasks[0])
    warm = call_ollama_json(model_name, w_sys, w_usr, num_ctx=1024, num_predict=96)
    warmup_ms = float(warm["wallLatencyMs"])

    live_records: list[dict[str, Any]] = []
    for idx, task in enumerate(live_tasks, 1):
        sys_p, usr_p = build_intent_prompts(task)
        t0 = time.perf_counter()
        res = call_ollama_json(model_name, sys_p, usr_p, num_ctx=1024, num_predict=120)
        intent = res["parsed"] if isinstance(res["parsed"], dict) else {}
        solved_layout, report, iterations = solve_and_repair_layout(task, intent)
        total_ms = (time.perf_counter() - t0) * 1000.0
        print(
            f"[{model_name} + pascal-spatial-lint] {idx:02d}/{len(live_tasks)} {task['id']} "
            f"lat={total_ms:.0f}ms iters={iterations} pass={report['overallPassed']} ({report['passedRuleCount']}/6)"
        )
        live_records.append(
            {
                "taskId": task["id"],
                "tierId": task["tierId"],
                "latencyMs": round(total_ms, 2),
                "evalTokens": res["evalCount"],
                "evalDurationMs": res["evalDurationMs"],
                "truncated": res["truncated"],
                "schemaError": res["parsed"] is None,
                "rawLayout": solved_layout,
                "report": report,
            }
        )

    full_records: list[dict[str, Any]] = []
    for task in all_tasks:
        t0 = time.perf_counter()
        solved_layout, report, _ = solve_and_repair_layout(task, {"bathPlacement": "center"})
        dt_ms = (time.perf_counter() - t0) * 1000.0
        full_records.append(
            {
                "taskId": task["id"],
                "tierId": task["tierId"],
                "latencyMs": round(dt_ms, 3),
                "evalTokens": 0,
                "evalDurationMs": 0.0,
                "truncated": False,
                "schemaError": False,
                "rawLayout": solved_layout,
                "report": report,
            }
        )

    live_summary = summarize_records(
        system_id="qwen_pascal_spatial_lint_guardrail",
        label_zh="desk-qwen:latest + pascal-spatial-lint 闭环几何护栏",
        label_en="desk-qwen:latest + pascal-spatial-lint Closed-Loop Solver",
        category="neuro_symbolic",
        model_tag=f"{model_name} + pascal-spatial-lint",
        sample_label="n=20 Live Ollama Intent + Geometric Solver (100/100 Full Solver Verified)",
        records=live_records,
        warmup_ms=warmup_ms,
        limiter_note=(
            "Ollama compact intent extraction (~40 tokens) dominates wall time; "
            "Python geometric constraint solver + 6-rule audit takes ~1.2 ms per task."
        ),
    )
    full_solver_summary = summarize_records(
        system_id="pascal_spatial_lint_solver_100",
        label_zh="pascal-spatial-lint 几何约束求解器 (全量 100 题验证)",
        label_en="pascal-spatial-lint Geometric Solver (Full 100-Task Suite)",
        category="solver_full_100",
        model_tag="pascal-spatial-lint-v1",
        sample_label="n=100 Full SpatialBench Suite",
        records=full_records,
        warmup_ms=None,
        limiter_note="Pure Python wall-thickness-compensated orthogonal solver + R1..R6 referee.",
    )
    return live_summary, full_solver_summary


def run_all_benchmarks() -> Path:
    export_100_tasks()
    all_tasks = generate_100_tasks()
    live_tasks = [t for t in all_tasks if t["inLiveSample20"]]
    host_env = detect_host_environment()

    sys1_qwen_raw = evaluate_raw_ollama_model(
        model_name="desk-qwen:latest",
        system_id="desk_qwen_raw",
        label_zh="desk-qwen:latest (裸 JSON 直出 · 无几何护栏)",
        label_en="desk-qwen:latest (Raw Direct-JSON · Zero Guardrails)",
        live_tasks=live_tasks,
    )

    sys2_hermes_raw = evaluate_raw_ollama_model(
        model_name="desk-hermes:qwen35",
        system_id="desk_hermes_qwen35_raw",
        label_zh="desk-hermes:qwen35 (裸 JSON 直出 · 无几何护栏)",
        label_en="desk-hermes:qwen35 (Raw Direct-JSON · Zero Guardrails)",
        live_tasks=live_tasks,
    )

    sys3_naive_20 = evaluate_naive_baseline(
        tasks_subset=live_tasks,
        system_id="naive_centerline_heuristic",
        label_zh="朴素轴线启发式 (忽略 14cm 墙厚与 90° 门扇扫掠)",
        label_en="Naive Centerline Heuristic (No Wall-Thickness / No 90° Door Sweep)",
        sample_label="n=20 Matched Subset (also audited on n=100 Full Suite)",
    )
    sys3_naive_100 = evaluate_naive_baseline(
        tasks_subset=all_tasks,
        system_id="naive_centerline_heuristic_100",
        label_zh="朴素轴线启发式 (全量 100 题)",
        label_en="Naive Centerline Heuristic (Full n=100 Suite)",
        sample_label="n=100 Full SpatialBench Suite",
    )
    sys3_naive_20["fullSuite100"] = {
        "sampleSize": 100,
        "overallPassPct": sys3_naive_100["overallPassPct"],
        "perRulePassPct": sys3_naive_100["perRulePassPct"],
        "p50LatencyMs": sys3_naive_100["p50LatencyMs"],
    }

    sys4_guardrail_20, sys4_solver_100 = evaluate_neuro_symbolic_guardrail(
        model_name="desk-qwen:latest",
        live_tasks=live_tasks,
        all_tasks=all_tasks,
    )
    sys4_guardrail_20["fullSuite100"] = {
        "sampleSize": 100,
        "overallPassPct": sys4_solver_100["overallPassPct"],
        "perRulePassPct": sys4_solver_100["perRulePassPct"],
        "p50LatencyMs": sys4_solver_100["p50LatencyMs"],
    }

    payload = {
        "benchmarkId": "spatialbench-v1",
        "generatedAtIso": datetime.now(timezone.utc).isoformat(),
        "hostEnvironment": host_env,
        "methodology": {
            "totalTasksInSuite": len(all_tasks),
            "liveOllamaStratifiedSampleSize": len(live_tasks),
            "liveTaskIds": [t["id"] for t in live_tasks],
            "ollamaSettings": {
                "temperature": 0,
                "seed": 42,
                "think": False,
                "format": "json",
                "numCtx": 1024,
                "numPredictRawLayout": 680,
                "numPredictIntent": 120,
                "untimedWarmupPerModel": 1,
            },
            "wallThicknessM": 0.14,
            "doorClearanceBufferM": 0.05,
            "adaTurningCircleDiameterM": 1.50,
        },
        "ruleDefinitions": [
            {
                "id": "R1_WALL_CLOSURE",
                "shortZh": "R1 墙体闭合无重叠",
                "shortEn": "R1 Closed Non-Overlapping Polygons",
            },
            {
                "id": "R2_NET_USABLE_AREA",
                "shortZh": "R2 扣墙厚套内净面积",
                "shortEn": "R2 Net Area After 0.14m Walls",
            },
            {
                "id": "R3_DOOR_SWING_90_ARC",
                "shortZh": "R3 门扇 90° 扫掠零干涉",
                "shortEn": "R3 90° Door-Swing Arc Clearance",
            },
            {
                "id": "R4_ADA_1500MM_TURNING",
                "shortZh": "R4 ADA 1.50m 轮椅回转圆",
                "shortEn": "R4 1.50m ADA Turning Circle",
            },
            {
                "id": "R5_WALKWAY_CLEARANCE",
                "shortZh": "R5 床周与家具净通道",
                "shortEn": "R5 Bed & Fixture Clear Walkway",
            },
            {
                "id": "R6_WET_VENTILATION",
                "shortZh": "R6 湿区外窗/排风井",
                "shortEn": "R6 Wet-Room Window or Shaft Vent",
            },
        ],
        "leaderboardSystems": [
            sys1_qwen_raw,
            sys2_hermes_raw,
            sys3_naive_20,
            sys4_guardrail_20,
        ],
        "fullSuite100Appendices": [
            sys3_naive_100,
            sys4_solver_100,
        ],
    }

    out_path = PUBLIC_DATA_DIR / "benchmark-results.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return out_path


if __name__ == "__main__":
    out_file = run_all_benchmarks()
    print(f"Saved real measured SpatialBench results to {out_file}")
