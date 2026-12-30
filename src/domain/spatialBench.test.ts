import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  autoRepairCustomPascalScene,
  lintPascalScene,
  parsePascalScene3D,
  synthesizeNetAreaTheftScene,
  synthesizeOpenWallGapScene,
} from './spatialLintEngine'
import type { BenchmarkResultsPayload, SpatialBenchTasksPayload } from './types'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_DIR = path.resolve(__dirname, '..', '..', 'public', 'data')

function loadJson<T>(fileName: string): T {
  const raw = fs.readFileSync(path.join(DATA_DIR, fileName), 'utf8')
  return JSON.parse(raw) as T
}

describe('SpatialBench TypeScript R1-R6 Geometric Referee & Benchmark Artifacts', () => {
  it('flags R3_DOOR_SWING_90_ARC collision on specimen-fail-door-clash.json with exact vanity overlap', () => {
    const raw = loadJson<Record<string, unknown>>('specimen-fail-door-clash.json')
    const scene = parsePascalScene3D(raw)
    expect(scene.nodeCount).toBe(37)
    const report = lintPascalScene(scene)

    expect(report.overallPassed).toBe(false)
    expect(report.rules.R3_DOOR_SWING_90_ARC.passed).toBe(false)
    const colliding = report.doorSectors.find((d) => d.collides)
    expect(colliding).toBeDefined()
    expect(colliding?.collidingFixtureName).toBe('Colliding Vanity & WC')
    expect(colliding?.overlapCm).toBeGreaterThan(40)
    expect(colliding?.hingeX).toBeCloseTo(-0.03, 2)
    expect(colliding?.hingeZ).toBeCloseTo(0.07, 2)
  })

  it('flags R4_ADA_1500MM_TURNING and R6_WET_VENTILATION on specimen-fail-ada-pinch.json', () => {
    const raw = loadJson<Record<string, unknown>>('specimen-fail-ada-pinch.json')
    const report = lintPascalScene(raw)

    expect(report.overallPassed).toBe(false)
    expect(report.rules.R4_ADA_1500MM_TURNING.passed).toBe(false)
    expect(report.rules.R6_WET_VENTILATION.passed).toBe(false)

    const bathCircle = report.turningCircles.find((c) => c.role === 'bathroom')
    expect(bathCircle).toBeDefined()
    expect(bathCircle!.diameterM).toBeLessThan(1.5)
    expect(bathCircle!.diameterM).toBeCloseTo(1.21, 1)
  })

  it('passes all 6/6 physical and ADA rules cleanly on specimen-gold-repaired.json', () => {
    const raw = loadJson<Record<string, unknown>>('specimen-gold-repaired.json')
    const report = lintPascalScene(raw)

    expect(report.overallPassed).toBe(true)
    expect(report.passedRuleCount).toBe(6)
    expect(report.rules.R1_WALL_CLOSURE.passed).toBe(true)
    expect(report.rules.R2_NET_USABLE_AREA.passed).toBe(true)
    expect(report.rules.R3_DOOR_SWING_90_ARC.passed).toBe(true)
    expect(report.rules.R4_ADA_1500MM_TURNING.passed).toBe(true)
    expect(report.rules.R5_WALKWAY_CLEARANCE.passed).toBe(true)
    expect(report.rules.R6_WET_VENTILATION.passed).toBe(true)
  })

  it('synthesizes Net-Area Theft (R2/R5) and Open Wall Gap (R1) specimens and repairs custom scenes', () => {
    const baseClash = loadJson<Record<string, unknown>>('specimen-fail-door-clash.json')
    const baseGold = loadJson<Record<string, unknown>>('specimen-gold-repaired.json')

    const areaTheft = synthesizeNetAreaTheftScene(baseClash)
    const repArea = lintPascalScene(areaTheft)
    expect(repArea.rules.R1_WALL_CLOSURE.passed).toBe(true)
    expect(repArea.rules.R2_NET_USABLE_AREA.passed).toBe(false)
    expect(repArea.rules.R5_WALKWAY_CLEARANCE.passed).toBe(false)

    const openGap = synthesizeOpenWallGapScene(baseGold)
    const repGap = lintPascalScene(openGap)
    expect(repGap.rules.R1_WALL_CLOSURE.passed).toBe(false)
    expect(repGap.wallGaps.length).toBeGreaterThanOrEqual(1)
    expect(repGap.wallGaps[0].gapLengthM).toBeCloseTo(0.72, 2)

    const repairedCustom = autoRepairCustomPascalScene(openGap)
    const repFixedGap = lintPascalScene(repairedCustom)
    expect(repFixedGap.overallPassed).toBe(true)

    const repairedClash = autoRepairCustomPascalScene(baseClash)
    const repFixedClash = lintPascalScene(repairedClash)
    expect(repFixedClash.rules.R3_DOOR_SWING_90_ARC.passed).toBe(true)
  })

  it('loads 100 SpatialBench tasks across 5 tiers and 4 measured benchmark systems', () => {
    const tasksPayload = loadJson<SpatialBenchTasksPayload>('spatialbench-100-tasks.json')
    expect(tasksPayload.totalTasks).toBe(100)
    expect(tasksPayload.tasks).toHaveLength(100)
    expect(tasksPayload.liveSampleCount).toBe(20)
    const tierSet = new Set(tasksPayload.tasks.map((t) => t.tierId))
    expect(tierSet.size).toBe(5)

    const benchPayload = loadJson<BenchmarkResultsPayload>('benchmark-results.json')
    expect(benchPayload.leaderboardSystems).toHaveLength(4)
    for (const sys of benchPayload.leaderboardSystems) {
      expect(sys.sampleSize).toBeGreaterThanOrEqual(20)
      expect(sys.p50LatencyMs).toBeGreaterThan(0)
      expect(typeof sys.overallPassPct).toBe('number')
    }
  })
})
