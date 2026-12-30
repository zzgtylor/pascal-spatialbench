# SpatialBench and pascal-spatial-lint

[![SpatialBench Social Overview Card](./public/renders/spatialbench-og-card.png)](https://zzgtylor.github.io/pascal-spatialbench/?lang=en)

* Live 3D Failure Museum and `scene.json` Linter [https://zzgtylor.github.io/pascal-spatialbench/?lang=en](https://zzgtylor.github.io/pascal-spatialbench/?lang=en)
* 20s 1080p Walkthrough and Auto-Repair Video [https://zzgtylor.github.io/pascal-spatialbench/demo/spatialbench-launch-20s.mp4](https://zzgtylor.github.io/pascal-spatialbench/demo/spatialbench-launch-20s.mp4)

SpatialBench is a 100-task architectural geometry benchmark that measures whether language models generate physically valid residential floorplans. The repository pairs the Python evaluation suite with `pascal-spatial-lint`, an interactive Three.js 3D diagnostic museum and client-side geometric referee for Pascal MCP `scene.json` models.

## Author contact

* X [@ZzgTylor](https://x.com/ZzgTylor)
* Email [fiee973939@gmail.com](mailto:fiee973939@gmail.com)
* Phone and WhatsApp [+1 (448) 442-6128](https://wa.me/14484426128)

## Why raw JSON floorplans fail physical code checks

Language models asked for room coordinates emit plausible numbers in text while violating 2D and 3D Euclidean building constraints. Across 80 zero-shot evaluations spanning sub-1B local edge checkpoints up to cloud flagship reasoning models, physical defects fall into four repeatable categories:

* Full-lot polygon stacking where sub-1B non-thinking models assign multiple rooms overlapping `[0, W] x [0, D]` footprints so single-room area checks pass while rooms overlap by `10.56 m²` to `44.25 m²`.
* Wall-thickness net-area shrinkage where sizing a `3.00m x 4.00m` bedroom along centerlines yields `11.04 m²` of usable inner floor after `0.14m` partition walls subtract `0.07m` per boundary face.
* Swept door-arc collisions where an inward `0.86m` bathroom door sweeps a `0.91m` quarter-circle clearance sector that slices `56.6 cm` through the bathroom vanity.
* Three-sided double-bed access violations where reasoning models tuck a `1.60m x 2.05m` queen bed flush into a two-wall room corner (`0.03m` to `0.05m` from two perpendicular walls) when the prompt specifies `Walkway >= 0.75m` or `0.90m` without stating island headboard placement, violating `R5_WALKWAY_CLEARANCE` which requires clear passage along both bed sides and the foot of the bed.

## Measured scaling leaderboard

Local Ollama runs executed on an Apple M5 Mac with 10 logical cores, 16.0 GB unified memory, Python 3.9.6, and Ollama `llamacpp` at `http://127.0.0.1:11434/api/chat` with `temperature=0`, `seed=42`, `think=false`, `format="json"`, `num_ctx=4096`, `num_predict=1600`, and one untimed warmup call per model. Cloud frontier runs evaluated `Gemini Flash` and `Gemini Pro` zero-shot via single-turn structured-schema `finish` calls in `eval/eval_frontier_workflow.py` (5-way concurrent batches, zero external tools enabled), recording all 60 verbatim traces and token counts in `eval/frontier_raw_outputs.json`. All 100 live LLM calls completed with zero schema errors and zero length truncations.

| Evaluated system | Sample size | 6/6 pass | R1 Closure | R2 Net area | R3 90° door | R4 1.5m ADA | R5 Walkway | R6 Wet vent | Mean tokens | p50 latency | p95 latency | Errors or truncations |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `desk-qwen:latest` 0.6B raw JSON | `n=20` live | `0.0%` | `0.0%` | `100.0%` | `0.0%` | `95.0%` | `0.0%` | `95.0%` | `484.6` | `8.08 s` | `12.61 s` | `0` |
| `desk-hermes:qwen35` 0.75B raw JSON | `n=20` live | `0.0%` | `0.0%` | `95.0%` | `75.0%` | `95.0%` | `0.0%` | `100.0%` | `721.1` | `19.51 s` | `21.99 s` | `0` |
| Naive centerline heuristic | `n=20` matched | `0.0%` | `100.0%` | `20.0%` | `0.0%` | `80.0%` | `100.0%` | `100.0%` | `0` | `20.6 ms` | `91.7 ms` | `0` |
| Naive centerline heuristic | `n=100` full | `0.0%` | `100.0%` | `20.0%` | `0.0%` | `93.0%` | `100.0%` | `100.0%` | `0` | `10.2 ms` | `12.9 ms` | `0` |
| `Gemini Flash` zero-shot raw JSON | `n=20` live | `60.0%` | `100.0%` | `100.0%` | `95.0%` | `100.0%` | `65.0%` | `100.0%` | `13,751.2` | `42.97 s` | `72.24 s` | `0` |
| `Gemini Pro` zero-shot raw JSON | `n=20` live | `85.0%` | `100.0%` | `100.0%` | `100.0%` | `100.0%` | `85.0%` | `100.0%` | `40,269.2` | `123.89 s` | `178.88 s` | `0` |
| `Gemini Flash` spec + `pascal-spatial-lint` | `n=20` live | `100.0%` | `100.0%` | `100.0%` | `100.0%` | `100.0%` | `100.0%` | `100.0%` | `2,388.1` | `10.04 s` | `14.98 s` | `0` |
| `pascal-spatial-lint` geometric solver | `n=100` full | `100.0%` | `100.0%` | `100.0%` | `100.0%` | `100.0%` | `100.0%` | `100.0%` | `0` | `6.5 ms` | `7.5 ms` | `0` |

## Methodology and scaling limiters

The 100-task suite spans five 20-task tiers covering compact studios, one-bedroom urban flats, two-bedroom family apartments, ADA barrier-free residences, and five-room interior wet-core layouts. The live evaluation uses a fixed stratified subset of 20 tasks sampled at indices `0, 5, 10, 15` per tier.

1. Local sub-1B checkpoints (`desk-qwen:latest` 596M Q8_0 and `desk-hermes:qwen35` 752M Q5_K_M) ran with `num_ctx=4096` and `num_predict=1600` so every response finished naturally with `truncatedCount=0`. Removing output truncation raised `desk-hermes:qwen35` to `75.0%` on `R3` door clearance and `95.0%` on `R2` net area, yet both sub-1B models still failed `R1` non-overlapping closure and `R5` bedside walkways on `20/20` tasks.
2. Cloud reasoning models received an explicit coordinate-convention header and JSON output schema, solving rectangular room tiling and `0.07m` wall-inset net areas (`R1=100%`, `R2=100%`, `R4=100%`, `R6=100%`) by spending chain-of-thought tokens on coordinate arithmetic. `Gemini Flash` averaged `13,751.2` reasoning and output tokens at `42.97 s` `p50` wall time under 5-way batch execution, reaching `60.0%` (`12/20`) while failing `1/20` door-swing arcs (`R3` on `SB-096`) and `7/20` three-sided bed clearances (`R5`). `Gemini Pro` reached `85.0%` (`17/20`) at `40,269.2` mean reasoning and output tokens and `123.89 s` `p50` wall time, with all three failures (`SB-016`, `SB-046`, `SB-071`) occurring because the model tucked a `1.60m x 2.05m` bed into a two-wall corner (`0.03m` to `0.05m` gap on two perpendicular sides) rather than preserving three-sided double-bed island access (`R5`).
3. In the `Gemini Flash` prompt-to-spec plus `pascal-spatial-lint` pipeline, `Gemini Flash` receives only the natural-language brief (`promptEn`), extracts lot dimensions, room roles, minimum net areas, required fixtures, ADA flags, and shaft coordinates with zero ground-truth task leakage, and passes that parsed spec to `solve_and_repair_layout`. Audited against the hidden ground-truth task specification, the closed-loop system reaches `100.0%` (`20/20`), reducing `p50` latency by `12.3x` (`10.04 s` vs `123.89 s`) and generated tokens by `16.9x` (`2,388.1` vs `40,269.2`) compared to raw `Gemini Pro`.

## Six geometric compliance rules

Both `eval/spatial_lint.py` in Python and `src/domain/spatialLintEngine.ts` in TypeScript enforce the same six geometric predicates:

* `R1_WALL_CLOSURE` verifies that all room zones form non-degenerate simple polygons inside lot bounds, pairwise polygon overlap does not exceed `0.02 m²`, and wall segments leave zero dangling open gaps above `0.02m`.
* `R2_NET_USABLE_AREA` insets every room polygon inward by half-wall thickness `0.07m` for `0.14m` walls and checks that inner net usable floor area meets each required room minimum.
* `R3_DOOR_SWING_90_ARC` constructs each door's `90°` swept quarter-circle from the inner wall face with radius `door.width + 0.05m` and rejects any interior penetration above `0.5 cm` against vanities, toilets, beds, sofas, or adjacent door arcs.
* `R4_ADA_1500MM_TURNING` searches the unobstructed interior free space of bathrooms and accessible rooms using multi-resolution Euclidean clearance refinement to confirm an inscribed circle with diameter `>=1.50m`.
* `R5_WALKWAY_CLEARANCE` audits clear passage widths around the three accessible sides of beds and in front of vanities and sofas against the task threshold of `0.75m` standard or `0.90m` ADA.
* `R6_WET_VENTILATION` confirms that every bathroom either carries an exterior window on a perimeter wall or borders the building's mechanical ventilation shaft within `0.20m`.

## Interactive 3D diagnostic museum

The browser application renders three calibrated 37-node Pascal MCP 3D specimens generated over 61 MCP tool calls alongside two synthesized structural failure specimens and an in-browser `scene.json` dropzone:

* Specimen 1 loads `public/data/specimen-fail-door-clash.json` where the `0.86m` inward bathroom door arc penetrates the vanity by `56.6 cm`.
* Specimen 2 loads `public/data/specimen-fail-ada-pinch.json` where a landlocked `1.21m` clear-width bathroom blocks the `1.50m` wheelchair gauge and lacks exterior or shaft ventilation.
* Specimen 3 demonstrates `0.14m` wall-thickness net-area shrinkage from `12.00 m²` gross to `11.04 m²` net alongside a `0.43m` pinched master-bed walkway.
* Specimen 4 demonstrates a `0.72m` unclosed north exterior wall gap between `(1.60, 4.20)` and `(2.32, 4.20)`.
* Specimen 5 loads `public/data/specimen-gold-repaired.json` passing all `6/6` physical and ADA rules.
* Developers can drag, upload, or paste any custom Pascal MCP `scene.json` directly in the right panel to audit `R1` through `R6` in 3D and trigger client-side geometric auto-repair for open wall gaps (`<=2.2m`) and `R3` door-swing fixture collisions. Append `?lang=en` to switch the entire interface to English.

## Local reproduction

Install frontend dependencies and start the Vite development server:

```bash
npm install
npm run dev
```

Run the TypeScript unit tests, Python `pytest` referee suite, and production bundle build:

```bash
npm test
PYTHONPATH=. pytest eval/test_spatial_lint.py -v
npm run build
```

Regenerate the 100-task dataset and rerun the 6-system benchmark evaluation over local Ollama (`desk-qwen:latest`, `desk-hermes:qwen35`) and recorded zero-shot frontier traces (`eval/frontier_raw_outputs.json`):

```bash
PYTHONPATH=. python3 eval/tasks_100.py
PYTHONPATH=. python3 eval/run_benchmark.py
```

## License

Released under the MIT License. See `LICENSE` for full terms.
