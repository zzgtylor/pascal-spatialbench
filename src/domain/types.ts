export type Lang = 'zh' | 'en'

export type RuleId =
  | 'R1_WALL_CLOSURE'
  | 'R2_NET_USABLE_AREA'
  | 'R3_DOOR_SWING_90_ARC'
  | 'R4_ADA_1500MM_TURNING'
  | 'R5_WALKWAY_CLEARANCE'
  | 'R6_WET_VENTILATION'

export type RoomRole =
  | 'living'
  | 'bedroom'
  | 'bathroom'
  | 'study'
  | 'kitchen'
  | 'corridor'

export type RenderViewStyle = 'cutaway_model' | 'full_height' | 'pascal_whitebox'

export type CameraPresetId = 'iso_cutaway' | 'top_plan' | 'bath_focus' | 'bedroom_walkway'

export type Point2D = [number, number]

export interface EvaluatedShapeMesh {
  key: string
  primitive: 'box' | 'roundedBox' | 'cylinder'
  slotId: string
  color: string
  size: [number, number, number]
  position: [number, number, number]
}

export interface WallOpeningSpan {
  id: string
  kind: 'door' | 'window'
  startDist: number
  endDist: number
  bottomY: number
  topY: number
  width: number
  height: number
}

export interface ParsedWallSegment3D {
  key: string
  centerX: number
  centerY: number
  centerZ: number
  length: number
  height: number
  thickness: number
  angleY: number
  isExterior: boolean
}

export interface ParsedWall3D {
  id: string
  name: string
  start: Point2D
  end: Point2D
  thickness: number
  isExterior: boolean
  openings: WallOpeningSpan[]
}

export interface ParsedDoor3D {
  id: string
  name: string
  wallId: string
  center: Point2D
  width: number
  height: number
  wallStart: Point2D
  wallEnd: Point2D
  swingDirection: 'inward' | 'outward'
  hingesSide: 'left' | 'right'
  targetRoomId?: string
}

export interface ParsedWindow3D {
  id: string
  name: string
  wallId: string
  roomId?: string
  center: Point2D
  width: number
  height: number
  sillY: number
  angleY: number
  isExterior: boolean
}

export interface ParsedZone3D {
  id: string
  name: string
  role: RoomRole
  polygon: Point2D[]
  innerPolygon: Point2D[]
  boundaryWallIds: string[]
  floorColor: string
  accentColor: string
  minNetAreaSqm?: number
}

export interface ParsedFixture3D {
  id: string
  name: string
  kind: 'vanity' | 'bed' | 'sofa' | 'fixture'
  roomId: string
  position: [number, number, number]
  rotationY: number
  aabb: [number, number, number, number]
  walkwayAabb: [number, number, number, number]
  subBoxes: Array<[number, number, number, number]>
  meshes: EvaluatedShapeMesh[]
}

export interface ParsedPascalScene3D {
  levelName: string
  nodeCount: number
  wallThickness: number
  wallHeight: number
  slabThickness: number
  lotBounds: [number, number, number, number]
  widthM: number
  depthM: number
  zones: ParsedZone3D[]
  walls: ParsedWall3D[]
  doors: ParsedDoor3D[]
  windows: ParsedWindow3D[]
  fixtures: ParsedFixture3D[]
  wetCoreShaft?: Point2D
  minWalkwayWidthM?: number
}

export interface DoorSectorDiagnostic {
  doorId: string
  doorName: string
  targetRoomId: string
  hingeX: number
  hingeZ: number
  nominalRadius: number
  radius: number
  startAngle: number
  endAngle: number
  openDirection: Point2D
  collides: boolean
  collidingFixtureName: string | null
  overlapCm: number
}

export interface TurningCircleDiagnostic {
  roomId: string
  roomName: string
  role: RoomRole
  requiresAda1500mm: boolean
  centerX: number
  centerZ: number
  diameterM: number
  passesAda1500mm: boolean
}

export interface RoomAreaDiagnostic {
  roomId: string
  name: string
  role: RoomRole
  centerlineAreaSqm: number
  netAreaSqm: number
  wallLossSqm: number
  wallLossPct: number
  requiredMinNetSqm: number
  passes: boolean
}

export interface WalkwayDiagnostic {
  fixtureId: string
  fixtureName: string
  roomName: string
  minClearanceM: number
  requiredM: number
  passes: boolean
}

export interface WallGapDiagnostic {
  start: Point2D
  end: Point2D
  gapLengthM: number
}

export interface RuleAuditEntry {
  id: RuleId
  passed: boolean
  violations: string[]
  metricSummaryZh: string
  metricSummaryEn: string
}

export interface SpatialLintReport {
  overallPassed: boolean
  passedRuleCount: number
  totalRuleCount: number
  rules: Record<RuleId, RuleAuditEntry>
  roomAreas: RoomAreaDiagnostic[]
  doorSectors: DoorSectorDiagnostic[]
  turningCircles: TurningCircleDiagnostic[]
  walkways: WalkwayDiagnostic[]
  wallGaps: WallGapDiagnostic[]
}

export type SpecimenKey =
  | 'specimen-fail-door-clash'
  | 'specimen-fail-ada-pinch'
  | 'specimen-fail-net-area-theft'
  | 'specimen-fail-open-wall-gap'
  | 'specimen-gold-repaired'
  | 'custom-user-scene'

export interface SpecimenCatalogItem {
  key: SpecimenKey
  badgeCode: string
  isGold: boolean
  titleZh: string
  titleEn: string
  subtitleZh: string
  subtitleEn: string
  failedRulesPreview: RuleId[]
}

export interface RepairDeltaItem {
  ruleId: RuleId
  beforeZh: string
  afterZh: string
  beforeEn: string
  afterEn: string
}

export interface BenchmarkFailureSnapshot {
  taskId: string
  tierId: string
  latencyMs: number
  schemaError: boolean
  failedRules: RuleId[]
  violations: string[]
  roomCountEmitted: number
}

export interface BenchmarkSystemSummary {
  systemId: string
  labelZh: string
  labelEn: string
  category: string
  modelTag: string
  sampleSize: number
  sampleLabel: string
  overallPassedCount: number
  overallPassPct: number
  perRulePassCount: Record<RuleId, number>
  perRulePassPct: Record<RuleId, number>
  perTier: Record<string, { passed: number; total: number; passPct: number }>
  p50LatencyMs: number
  p95LatencyMs: number
  minLatencyMs: number
  maxLatencyMs: number
  warmupLatencyMs: number | null
  meanOutputTokens: number | null
  decodeTokensPerSec: number | null
  schemaErrorCount: number
  truncatedCount: number
  limiter: string
  failureSnapshots: BenchmarkFailureSnapshot[]
  fullSuite100?: {
    sampleSize: number
    overallPassPct: number
    perRulePassPct: Record<RuleId, number>
    p50LatencyMs: number
  }
}

export interface BenchmarkResultsPayload {
  benchmarkId: string
  generatedAtIso: string
  hostEnvironment: {
    os: string
    cpu: string
    logicalCores: number
    memoryGb: number
    pythonVersion: string
    ollamaEndpoint: string
    ollamaModels: Record<
      string,
      {
        digestShort: string
        parameterSize: string
        quantizationLevel: string
        family: string
        runner: string
      }
    >
  }
  methodology: {
    totalTasksInSuite: number
    liveOllamaStratifiedSampleSize: number
    liveTaskIds: string[]
    wallThicknessM: number
    doorClearanceBufferM: number
    adaTurningCircleDiameterM: number
  }
  leaderboardSystems: BenchmarkSystemSummary[]
}

export interface SpatialBenchTaskItem {
  id: string
  sequence: number
  tierIndex: number
  tierId: string
  tierNameZh: string
  tierNameEn: string
  inLiveSample20: boolean
  lotWidthM: number
  lotDepthM: number
  wallThicknessM: number
  requiresAda1500mm: boolean
  doorSwingClearanceM: number
  minWalkwayWidthM: number
  wetCoreShaft: [number, number]
  requiredRooms: Array<{
    key: string
    role: RoomRole
    nameZh: string
    nameEn: string
    minNetAreaSqm: number
    requiresAdaCircle: boolean
    requiredFixtures: string[]
  }>
  promptZh: string
  promptEn: string
}

export interface SpatialBenchTasksPayload {
  benchmarkId: string
  totalTasks: number
  liveSampleCount: number
  wallThicknessM: number
  tasks: SpatialBenchTaskItem[]
}
