# SpatialBench and pascal-spatial-lint

![SpatialBench 3D Diagnostic Scale Model](./public/renders/spatialbench-hero.jpg)

SpatialBench is a 100-task architectural geometry benchmark that measures whether language models generate physically valid residential floorplans. The repository pairs the Python evaluation suite with `pascal-spatial-lint`, an interactive Three.js 3D diagnostic museum and client-side geometric referee for Pascal MCP `scene.json` models.

## Author contact

* X [@ZzgTylor](https://x.com/ZzgTylor)
* Email [fiee973939@gmail.com](mailto:fiee973939@gmail.com)
* Phone and WhatsApp [+1 (448) 442-6128](https://wa.me/14484426128)

## Why raw JSON floorplans fail physical code checks

Language models asked for room coordinates emit plausible numbers in text while violating basic 2D and 3D Euclidean constraints. Across 40 live local Ollama evaluations on two distinct models, raw coordinate generation hit `0.0%` full-compliance pass rate. Common physical defects fall into four repeatable categories:

* Full-lot polygon stacking where the model assigns every room the full `[0, W] x [0, D]` footprint so individual area checks pass while rooms overlap by `10.56 m²` to `44.25 m²`.
* Wall-thickness net-area shrinkage where sizing a `3.00m x 4.00m` bedroom along centerlines yields `11.04 m²` of usable inner floor after `0.14m` partition walls subtract `0.07m` per boundary face.
* Swept door-arc collisions where an inward `0.86m` bathroom door sweeps a `0.91m` quarter-circle clearance sector that slices `56.6 cm` through the bathroom vanity.
* Pinched wet cores where a `1.35m` centerline bathroom leaves `1.21m` between inner walls, blocking the `1.50m` ADA wheelchair turning circle, or traps the bathroom between interior bedrooms with zero exterior window and no mechanical shaft connection.

## Benchmark results on Apple M5

All measurements ran locally on an Apple M5 Mac with 10 logical cores, 16.0 GB unified memory, Python 3.12.14, and Ollama `llamacpp` at `http://127.0.0.1:11434/api/chat` with `temperature=0`, `seed=42`, `think=false`, `format="json"`, and `num_ctx=1024`. Each Ollama model ran one untimed warmup request before the timed loop so Metal weight-loading overhead did not distort steady-state latency.

| System | Sample size | 6/6 pass | R1 Closure | R2 Net area | R3 90° door | R4 1.5m ADA | R5 Walkway | R6 Wet vent | p50 latency | p95 latency | Schema or length errors |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `desk-qwen:latest` raw JSON | `n=20` live | `0.0%` | `0.0%` | `95.0%` | `0.0%` | `90.0%` | `0.0%` | `90.0%` | `9702.9 ms` | `14338.5 ms` | `1` |
| `desk-hermes:qwen35` raw JSON | `n=20` live | `0.0%` | `0.0%` | `30.0%` | `15.0%` | `30.0%` | `0.0%` | `35.0%` | `10185.9 ms` | `13590.7 ms` | `13` |
| Naive centerline heuristic | `n=20` matched | `0.0%` | `100.0%` | `20.0%` | `0.0%` | `80.0%` | `100.0%` | `100.0%` | `10.8 ms` | `18.5 ms` | `0` |
| Naive centerline heuristic | `n=100` full | `0.0%` | `100.0%` | `20.0%` | `0.0%` | `93.0%` | `100.0%` | `100.0%` | `6.5 ms` | `10.0 ms` | `0` |
| `desk-qwen:latest` + `pascal-spatial-lint` | `n=20` live | `100.0%` | `100.0%` | `100.0%` | `100.0%` | `100.0%` | `100.0%` | `100.0%` | `305.9 ms` | `401.9 ms` | `0` |
| `pascal-spatial-lint` geometric solver | `n=100` full | `100.0%` | `100.0%` | `100.0%` | `100.0%` | `100.0%` | `100.0%` | `100.0%` | `6.3 ms` | `8.1 ms` | `0` |

## Benchmark methodology and limiters

The 100-task suite spans five 20-task tiers covering compact studios, one-bedroom urban flats, two-bedroom family apartments, ADA barrier-free residences, and five-room wet-core layouts. The live Ollama evaluation uses a fixed stratified subset of 20 tasks with four tasks sampled at indices `0, 5, 10, 15` per tier.

1. Raw `desk-qwen:latest` uses a 596.05M Q8_0 Qwen3 checkpoint. It averaged `484.2` output tokens at `50.9 tok/s` with `p50` wall time `9702.9 ms` and untimed cold warmup `3633.6 ms`. Its `95.0%` score on `R2` is an artifact of stacking overlapping rooms across the whole lot, which fails `R1` on `20/20` tasks.
2. Raw `desk-hermes:qwen35` uses a 752.39M Q5_K_M Qwen3.5 checkpoint. It decoded at `60.9 tok/s` with untimed warmup `5571.4 ms`. On two-room and three-room tasks where its output stayed within the `num_predict=680` output cap and `num_ctx=1024` context window, it placed valid non-colliding doors on `3/20` tasks. On four-room and five-room tasks, verbose coordinate JSON hit the `num_predict=680` generation limit inside `num_ctx=1024`, causing `13` length-truncated JSON responses that are counted explicitly in `schemaErrorCount` and `truncatedCount`.
3. The naive centerline heuristic tiles `[0, W] x [0, D]` with zero polygon overlap so `R1` reaches `100.0%`, yet ignoring `0.14m` wall thickness drops `80.0%` of tasks below required net room area on `R2`, and placing the vanity near the door corner without a `90°` sector check fails `R3` on `100.0%` of tasks.
4. Pairing `desk-qwen:latest` with `pascal-spatial-lint` shifts the language model from coordinate arithmetic to compact layout-intent extraction (`bathPlacement`, `requiresAda`, `roomCount`) averaging `19.4` output tokens at `77.8 tok/s`, while the deterministic Python orthogonal solver consumes the structured task room constraints, compensates for `0.14m` wall thickness, reserves `>=1.50m` clear bathroom turning circles, places vanities outside `90°` door sectors, and verifies all six rules in `6.3 ms` at `p50`. End-to-end `p50` latency drops from `9702.9 ms` to `305.9 ms`, a `31.7x` reduction bounded by Ollama token generation rather than Python geometry.

## Six geometric compliance rules

Both `eval/spatial_lint.py` in Python and `src/domain/spatialLintEngine.ts` in TypeScript enforce the same six geometric predicates:

* `R1_WALL_CLOSURE` verifies that all room zones form non-degenerate simple polygons inside lot bounds, pairwise polygon overlap does not exceed `0.02 m²`, and wall segments leave zero dangling open gaps above `0.02m`.
* `R2_NET_USABLE_AREA` insets every room polygon inward by half-wall thickness `0.07m` for `0.14m` walls and checks that inner net usable floor area meets each required room minimum.
* `R3_DOOR_SWING_90_ARC` constructs each door's `90°` swept quarter-circle from the inner wall face with radius `door.width + 0.05m` and rejects any intersection above `0.5 cm` against vanities, toilets, beds, sofas, or adjacent door arcs.
* `R4_ADA_1500MM_TURNING` searches the unobstructed interior free space of bathrooms and accessible rooms using multi-resolution Euclidean clearance refinement to confirm an inscribed circle with diameter `>=1.50m`.
* `R5_WALKWAY_CLEARANCE` audits clear passage widths around the three accessible sides of beds and in front of vanities and sofas against the task threshold of `0.75m` standard or `0.90m` ADA.
* `R6_WET_VENTILATION` confirms that every bathroom either carries an exterior window on a perimeter wall or borders the building's mechanical ventilation shaft within `0.20m`.

## Interactive 3D diagnostic museum

The browser application renders three calibrated 37-node Pascal MCP 3D specimens generated over 61 MCP tool calls alongside two synthesized structural failure specimens and an in-browser `scene.json` dropzone:

* Specimen 1 loads `public/data/specimen-fail-door-clash.json` where the `0.86m` inward bathroom door arc penetrates the vanity by `56.6 cm`.
* Specimen 2 loads `public/data/specimen-fail-ada-pinch.json` where a landlocked `1.21m` clear-width bathroom blocks the `1.50m` wheelchair gauge and lacks exterior or shaft ventilation.
* Specimen 3 demonstrates `0.14m` wall-thickness net-area shrinkage from `12.00 m²` gross to `11.04 m²` net alongside a `0.42m` pinched master-bed walkway.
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

Regenerate the 100-task dataset and rerun the live local Ollama benchmark against `desk-qwen:latest` and `desk-hermes:qwen35`:

```bash
PYTHONPATH=. python3 eval/tasks_100.py
PYTHONPATH=. python3 eval/run_benchmark.py
```

## License

Released under the MIT License. See `LICENSE` for full terms.
