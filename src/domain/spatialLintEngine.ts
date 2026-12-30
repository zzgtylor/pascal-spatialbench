import type {
  DoorSectorDiagnostic,
  EvaluatedShapeMesh,
  ParsedDoor3D,
  ParsedFixture3D,
  ParsedPascalScene3D,
  ParsedWall3D,
  ParsedWallSegment3D,
  ParsedWindow3D,
  ParsedZone3D,
  Point2D,
  RepairDeltaItem,
  RoomAreaDiagnostic,
  RoomRole,
  RuleAuditEntry,
  RuleId,
  SpatialLintReport,
  TurningCircleDiagnostic,
  WalkwayDiagnostic,
  WallGapDiagnostic,
} from './types'

type ExprValue = number | string | { op: string; args: ExprValue[] }

function evalRecipeExpr(expr: ExprValue, env: Record<string, number>): number {
  if (typeof expr === 'number') return expr
  if (typeof expr === 'string') return env[expr] ?? 0
  const vals = (expr.args ?? []).map((a) => evalRecipeExpr(a, env))
  switch (expr.op) {
    case 'add':
      return vals.reduce((acc, v) => acc + v, 0)
    case 'sub':
      return vals.length === 1 ? -vals[0] : (vals[0] ?? 0) - (vals[1] ?? 0)
    case 'mul':
      return vals.reduce((acc, v) => acc * v, 1)
    case 'div':
      return vals[1] ? (vals[0] ?? 0) / vals[1] : 0
    case 'min':
      return Math.min(...vals)
    case 'max':
      return Math.max(...vals)
    default:
      return 0
  }
}

export function polygonSignedArea(pts: Point2D[]): number {
  if (pts.length < 3) return 0
  let acc = 0
  for (let i = 0; i < pts.length; i++) {
    const [x1, z1] = pts[i]
    const [x2, z2] = pts[(i + 1) % pts.length]
    acc += x1 * z2 - x2 * z1
  }
  return 0.5 * acc
}

export function polygonArea(pts: Point2D[]): number {
  return Math.abs(polygonSignedArea(pts))
}

export function polygonBounds(pts: Point2D[]): [number, number, number, number] {
  if (pts.length === 0) return [0, 0, 0, 0]
  let minX = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxZ = -Infinity
  for (const [x, z] of pts) {
    if (x < minX) minX = x
    if (z < minZ) minZ = z
    if (x > maxX) maxX = x
    if (z > maxZ) maxZ = z
  }
  return [minX, minZ, maxX, maxZ]
}

export function polygonCentroid(pts: Point2D[]): Point2D {
  if (pts.length === 0) return [0, 0]
  const [minX, minZ, maxX, maxZ] = polygonBounds(pts)
  const mid: Point2D = [(minX + maxX) * 0.5, (minZ + maxZ) * 0.5]
  if (pointInPolygon(mid, pts)) return mid
  let sx = 0
  let sz = 0
  for (const [x, z] of pts) {
    sx += x
    sz += z
  }
  return [sx / pts.length, sz / pts.length]
}

function cleanCollinearVertices(pts: Point2D[], eps = 1e-5): Point2D[] {
  const dedup: Point2D[] = []
  for (const p of pts) {
    const last = dedup[dedup.length - 1]
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > eps) {
      dedup.push(p)
    }
  }
  if (
    dedup.length > 1 &&
    Math.hypot(
      dedup[0][0] - dedup[dedup.length - 1][0],
      dedup[0][1] - dedup[dedup.length - 1][1]
    ) <= eps
  ) {
    dedup.pop()
  }
  if (dedup.length < 3) return dedup
  const cleaned: Point2D[] = []
  const n = dedup.length
  for (let i = 0; i < n; i++) {
    const prev = dedup[(i - 1 + n) % n]
    const curr = dedup[i]
    const next = dedup[(i + 1) % n]
    const v1x = curr[0] - prev[0]
    const v1z = curr[1] - prev[1]
    const v2x = next[0] - curr[0]
    const v2z = next[1] - curr[1]
    const l1 = Math.hypot(v1x, v1z)
    const l2 = Math.hypot(v2x, v2z)
    if (l1 <= eps || l2 <= eps) continue
    const cross = Math.abs(v1x * v2z - v1z * v2x) / (l1 * l2)
    const dot = (v1x * v2x + v1z * v2z) / (l1 * l2)
    if (cross <= 1e-4 && dot > 0) continue
    cleaned.push(curr)
  }
  return cleaned
}

export function insetPolygon(ptsRaw: Point2D[], insetDist: number): Point2D[] {
  const pts = cleanCollinearVertices(ptsRaw)
  if (pts.length < 3 || insetDist <= 0) return pts
  const signed = polygonSignedArea(pts)
  if (Math.abs(signed) < 1e-6) return []
  const sign = signed > 0 ? 1 : -1
  const lines: Array<[Point2D, Point2D]> = []
  for (let i = 0; i < pts.length; i++) {
    const p1 = pts[i]
    const p2 = pts[(i + 1) % pts.length]
    const dx = p2[0] - p1[0]
    const dz = p2[1] - p1[1]
    const len = Math.hypot(dx, dz)
    if (len < 1e-7) continue
    const nx = sign * (-dz / len)
    const nz = sign * (dx / len)
    lines.push([
      [p1[0] + nx * insetDist, p1[1] + nz * insetDist],
      [p2[0] + nx * insetDist, p2[1] + nz * insetDist],
    ])
  }
  if (lines.length < 3) return []
  const result: Point2D[] = []
  for (let i = 0; i < lines.length; i++) {
    const [a1, a2] = lines[(i - 1 + lines.length) % lines.length]
    const [b1, b2] = lines[i]
    const dax = a2[0] - a1[0]
    const daz = a2[1] - a1[1]
    const dbx = b2[0] - b1[0]
    const dbz = b2[1] - b1[1]
    const denom = dax * dbz - daz * dbx
    if (Math.abs(denom) < 1e-8) {
      result.push(b1)
    } else {
      const t = ((b1[0] - a1[0]) * dbz - (b1[1] - a1[1]) * dbx) / denom
      result.push([a1[0] + t * dax, a1[1] + t * daz])
    }
  }
  const [minX, minZ, maxX, maxZ] = polygonBounds(pts)
  if (maxX - minX <= 2 * insetDist || maxZ - minZ <= 2 * insetDist) return []
  for (const [rx, rz] of result) {
    if (rx < minX - 0.5 || rx > maxX + 0.5 || rz < minZ - 0.5 || rz > maxZ + 0.5) {
      return []
    }
  }
  if (polygonSignedArea(result) * signed <= 0) return []
  return result
}

export function pointInPolygon(pt: Point2D, poly: Point2D[]): boolean {
  if (poly.length < 3) return false
  const [px, pz] = pt
  let inside = false
  for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i]
    const [x2, z2] = poly[(i + 1) % poly.length]
    if (z1 > pz !== z2 > pz) {
      const xInt = ((x2 - x1) * (pz - z1)) / (z2 - z1 + 1e-15) + x1
      if (px < xInt) inside = !inside
    }
  }
  return inside
}

export function pointToSegmentDist(pt: Point2D, a: Point2D, b: Point2D): number {
  const [px, pz] = pt
  const dx = b[0] - a[0]
  const dz = b[1] - a[1]
  const lenSq = dx * dx + dz * dz
  if (lenSq < 1e-12) return Math.hypot(px - a[0], pz - a[1])
  const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / lenSq))
  return Math.hypot(px - (a[0] + t * dx), pz - (a[1] + t * dz))
}

function distToPolygonEdges(pt: Point2D, poly: Point2D[]): number {
  if (poly.length < 3) return 0
  let best = Infinity
  for (let i = 0; i < poly.length; i++) {
    const d = pointToSegmentDist(pt, poly[i], poly[(i + 1) % poly.length])
    if (d < best) best = d
  }
  return best
}

function signedDistToAabb(pt: Point2D, box: [number, number, number, number]): number {
  const [px, pz] = pt
  const [minX, minZ, maxX, maxZ] = box
  const dx = Math.max(minX - px, 0, px - maxX)
  const dz = Math.max(minZ - pz, 0, pz - maxZ)
  if (dx > 0 || dz > 0) return Math.hypot(dx, dz)
  return -Math.min(px - minX, maxX - px, pz - minZ, maxZ - pz)
}

function normalizeAngle(ang: number): number {
  const twoPi = 2 * Math.PI
  const res = ang % twoPi
  return res < 0 ? res + twoPi : res
}

function angleInArc(angle: number, startAngle: number, endAngle: number): boolean {
  const a = normalizeAngle(angle)
  const s = normalizeAngle(startAngle)
  const e = normalizeAngle(endAngle)
  if (s <= e) return a >= s - 1e-6 && a <= e + 1e-6
  return a >= s - 1e-6 || a <= e + 1e-6
}

export function sectorAabbOverlapM(
  hinge: Point2D,
  radius: number,
  startAngle: number,
  endAngle: number,
  box: [number, number, number, number]
): number {
  const [hx, hz] = hinge
  const [minX, minZ, maxX, maxZ] = box
  if (maxX < hx - radius || minX > hx + radius || maxZ < hz - radius || minZ > hz + radius) {
    return 0
  }
  let maxPen = 0
  const steps = 14
  for (let ix = 0; ix <= steps; ix++) {
    const px = minX + (maxX - minX) * (ix / steps)
    for (let iz = 0; iz <= steps; iz++) {
      const pz = minZ + (maxZ - minZ) * (iz / steps)
      const dx = px - hx
      const dz = pz - hz
      const dist = Math.hypot(dx, dz)
      if (dist <= 1e-6) {
        maxPen = Math.max(maxPen, radius)
        continue
      }
      if (dist < radius - 1e-4) {
        const ang = Math.atan2(dz, dx)
        if (angleInArc(ang, startAngle, endAngle)) {
          maxPen = Math.max(maxPen, radius - dist)
        }
      }
    }
  }
  for (let k = 0; k <= 16; k++) {
    const ang = startAngle + (endAngle - startAngle) * (k / 16)
    for (const frac of [0.25, 0.5, 0.75, 0.9, 1.0]) {
      const rr = radius * frac
      const qx = hx + rr * Math.cos(ang)
      const qz = hz + rr * Math.sin(ang)
      if (qx >= minX && qx <= maxX && qz >= minZ && qz <= maxZ) {
        maxPen = Math.max(maxPen, radius - rr + 0.01)
      }
    }
  }
  return Number(maxPen.toFixed(4))
}

function sectorSectorOverlapM(
  h1: Point2D,
  r1: number,
  s1: number,
  e1: number,
  h2: Point2D,
  r2: number,
  s2: number,
  e2: number
): number {
  const dist = Math.hypot(h1[0] - h2[0], h1[1] - h2[1])
  if (dist >= r1 + r2 - 1e-4 || dist < 1e-4) return 0
  let maxPen = 0
  for (let k = 0; k <= 12; k++) {
    const ang = s1 + (e1 - s1) * (k / 12)
    for (const frac of [0.4, 0.7, 0.95]) {
      const px = h1[0] + r1 * frac * Math.cos(ang)
      const pz = h1[1] + r1 * frac * Math.sin(ang)
      const d2 = Math.hypot(px - h2[0], pz - h2[1])
      if (d2 < r2 - 1e-3) {
        const ang2 = Math.atan2(pz - h2[1], px - h2[0])
        if (angleInArc(ang2, s2, e2)) {
          maxPen = Math.max(maxPen, r2 - d2)
        }
      }
    }
  }
  return Number(maxPen.toFixed(4))
}

export function findMaxInscribedCircle(
  innerPoly: Point2D[],
  fixtureBoxes: Array<[number, number, number, number]>
): { centerX: number; centerZ: number; diameterM: number } {
  if (innerPoly.length < 3) return { centerX: 0, centerZ: 0, diameterM: 0 }
  const [minX, minZ, maxX, maxZ] = polygonBounds(innerPoly)
  if (maxX <= minX || maxZ <= minZ) {
    return { centerX: (minX + maxX) * 0.5, centerZ: (minZ + maxZ) * 0.5, diameterM: 0 }
  }
  const isAxisRect =
    innerPoly.length === 4 &&
    Math.abs(polygonArea(innerPoly) - (maxX - minX) * (maxZ - minZ)) < 1e-3

  const clearanceAt = (px: number, pz: number): number => {
    let r = 0
    if (isAxisRect) {
      if (px <= minX || px >= maxX || pz <= minZ || pz >= maxZ) return -1
      r = Math.min(px - minX, maxX - px, pz - minZ, maxZ - pz)
    } else {
      if (!pointInPolygon([px, pz], innerPoly)) return -1
      r = distToPolygonEdges([px, pz], innerPoly)
    }
    for (const fbox of fixtureBoxes) {
      const df = signedDistToAabb([px, pz], fbox)
      if (df <= 0) return -1
      if (df < r) r = df
    }
    return r
  }

  const nx = Math.min(26, Math.max(6, Math.ceil((maxX - minX) / 0.16)))
  const nz = Math.min(26, Math.max(6, Math.ceil((maxZ - minZ) / 0.16)))
  const candidates: Array<[number, number, number]> = []
  for (let ix = 0; ix <= nx; ix++) {
    const px = minX + (maxX - minX) * (ix / nx)
    for (let iz = 0; iz <= nz; iz++) {
      const pz = minZ + (maxZ - minZ) * (iz / nz)
      const r = clearanceAt(px, pz)
      if (r > 0) candidates.push([r, px, pz])
    }
  }
  if (candidates.length === 0) {
    return {
      centerX: Number(((minX + maxX) * 0.5).toFixed(3)),
      centerZ: Number(((minZ + maxZ) * 0.5).toFixed(3)),
      diameterM: 0,
    }
  }
  candidates.sort((a, b) => b[0] - a[0])
  const topSeeds = candidates.slice(0, 6)
  let [bestR, bestX, bestZ] = topSeeds[0]

  for (const [, sx, sz] of topSeeds) {
    let curX = sx
    let curZ = sz
    for (const [win, step] of [
      [0.12, 0.02],
      [0.025, 0.005],
    ] as const) {
      const half = Math.round(win / step)
      let localBest: [number, number, number] = [bestR, curX, curZ]
      for (let dxi = -half; dxi <= half; dxi++) {
        const qx = curX + dxi * step
        for (let dzi = -half; dzi <= half; dzi++) {
          const qz = curZ + dzi * step
          const qr = clearanceAt(qx, qz)
          if (qr > localBest[0]) localBest = [qr, qx, qz]
        }
      }
      if (localBest[0] > bestR) {
        ;[bestR, bestX, bestZ] = localBest
      }
      curX = localBest[1]
      curZ = localBest[2]
    }
  }

  return {
    centerX: Number(bestX.toFixed(3)),
    centerZ: Number(bestZ.toFixed(3)),
    diameterM: Number((bestR * 2).toFixed(3)),
  }
}

export function inferRoomRole(name: string, explicitRole?: string): RoomRole {
  if (
    explicitRole === 'living' ||
    explicitRole === 'bedroom' ||
    explicitRole === 'bathroom' ||
    explicitRole === 'study' ||
    explicitRole === 'kitchen' ||
    explicitRole === 'corridor'
  ) {
    return explicitRole
  }
  const low = name.toLowerCase()
  if (['bath', 'wc', 'toilet', 'restroom', '卫', '浴', '厕'].some((k) => low.includes(k))) {
    return 'bathroom'
  }
  if (['bed', 'master', '卧'].some((k) => low.includes(k))) return 'bedroom'
  if (['study', 'office', '书房'].some((k) => low.includes(k))) return 'study'
  if (['kitchen', '厨'].some((k) => low.includes(k))) return 'kitchen'
  return 'living'
}

function rolePrivacyRank(role: RoomRole): number {
  switch (role) {
    case 'bathroom':
      return 5
    case 'bedroom':
      return 4
    case 'study':
      return 3
    case 'kitchen':
      return 2
    case 'living':
      return 1
    case 'corridor':
      return 0
  }
}

function evaluateFixtureMeshes(
  recipe: Record<string, unknown>,
  overrideParams: Record<string, number>
): EvaluatedShapeMesh[] {
  const env: Record<string, number> = {}
  const paramsList = Array.isArray(recipe.parameters) ? recipe.parameters : []
  for (const p of paramsList) {
    if (p && typeof p === 'object' && 'id' in p) {
      const rec = p as { id: string; default?: number }
      env[String(rec.id)] = overrideParams[rec.id] ?? Number(rec.default ?? 0)
    }
  }
  const slotColors = new Map<string, string>()
  const slotsList = Array.isArray(recipe.slots) ? recipe.slots : []
  for (const s of slotsList) {
    if (s && typeof s === 'object' && 'id' in s) {
      const rec = s as { id: string; color?: string }
      slotColors.set(String(rec.id), rec.color ?? '#cbd5e1')
    }
  }
  const meshes: EvaluatedShapeMesh[] = []
  const parts = Array.isArray(recipe.parts) ? recipe.parts : []
  for (const part of parts) {
    if (!part || typeof part !== 'object') continue
    const pObj = part as { id?: string; shapes?: Array<Record<string, unknown>> }
    const shapes = Array.isArray(pObj.shapes) ? pObj.shapes : []
    for (const sh of shapes) {
      const primRaw = String(sh.primitive ?? 'box')
      const primitive: EvaluatedShapeMesh['primitive'] =
        primRaw === 'roundedBox' || primRaw === 'cylinder' ? primRaw : 'box'
      const slotId = String(sh.slot ?? '')
      const sz = Array.isArray(sh.size) ? (sh.size as ExprValue[]) : [0.6, 0.6, 0.6]
      const pos = Array.isArray(sh.position) ? (sh.position as ExprValue[]) : [0, 0, 0]
      meshes.push({
        key: `${String(pObj.id ?? 'p')}_${String(sh.id ?? 's')}`,
        primitive,
        slotId,
        color: slotColors.get(slotId) ?? '#e2e8f0',
        size: [
          evalRecipeExpr(sz[0] ?? 0.6, env),
          evalRecipeExpr(sz[1] ?? 0.6, env),
          evalRecipeExpr(sz[2] ?? 0.6, env),
        ],
        position: [
          evalRecipeExpr(pos[0] ?? 0, env),
          evalRecipeExpr(pos[1] ?? 0, env),
          evalRecipeExpr(pos[2] ?? 0, env),
        ],
      })
    }
  }
  return meshes
}

export function parsePascalScene3D(raw: unknown): ParsedPascalScene3D {
  const root = (raw && typeof raw === 'object' ? raw : {}) as {
    nodes?: Record<string, Record<string, unknown>>
    spatialBenchMeta?: {
      minNetAreaByZoneId?: Record<string, number>
      wetCoreShaft?: [number, number]
      minWalkwayWidthM?: number
    }
  }
  const nodesMap = root.nodes && typeof root.nodes === 'object' ? root.nodes : {}
  const nodes = Object.values(nodesMap)
  const metaMinAreas = root.spatialBenchMeta?.minNetAreaByZoneId ?? {}

  let levelName = 'L1 · SpatialBench Specimen'
  let wallHeight = 2.85
  let slabThickness = 0.1
  let wallThickness = 0.14

  const wallsById = new Map<string, ParsedWall3D>()
  const ceilingsByZone = new Map<string, Point2D[]>()

  for (const node of nodes) {
    if (node.type === 'level') {
      if (typeof node.name === 'string') levelName = node.name
      if (typeof node.height === 'number') wallHeight = node.height
    } else if (node.type === 'slab') {
      const elev = typeof node.elevation === 'number' ? node.elevation : 0.05
      const thick = typeof node.thickness === 'number' ? node.thickness : 0.05
      slabThickness = Math.max(0.08, Number((elev + thick).toFixed(2)))
    } else if (node.type === 'wall') {
      const wid = String(node.id)
      const st = Array.isArray(node.start) ? node.start : [0, 0]
      const en = Array.isArray(node.end) ? node.end : [0, 0]
      const thick = typeof node.thickness === 'number' ? node.thickness : 0.14
      wallThickness = thick
      const isExt = node.backSide === 'exterior' || node.frontSide === 'exterior'
      wallsById.set(wid, {
        id: wid,
        name: String(node.name ?? wid),
        start: [Number(st[0] ?? 0), Number(st[1] ?? 0)],
        end: [Number(en[0] ?? 0), Number(en[1] ?? 0)],
        thickness: thick,
        isExterior: isExt,
        openings: [],
      })
    } else if (node.type === 'ceiling' && typeof node.zoneId === 'string') {
      const rawPoly = Array.isArray(node.polygon) ? node.polygon : []
      const poly: Point2D[] = rawPoly
        .filter((p): p is [number, number] => Array.isArray(p) && p.length >= 2)
        .map((p) => [Number(p[0]), Number(p[1])])
      if (poly.length >= 3) ceilingsByZone.set(node.zoneId, poly)
    }
  }

  const zones: ParsedZone3D[] = []
  for (const node of nodes) {
    if (node.type !== 'zone') continue
    const zid = String(node.id)
    const name = String(node.name ?? zid)
    const rawPoly = Array.isArray(node.polygon) ? node.polygon : []
    const polygon: Point2D[] = rawPoly
      .filter((p): p is [number, number] => Array.isArray(p) && p.length >= 2)
      .map((p) => [Number(p[0]), Number(p[1])])
    const innerPolygon = ceilingsByZone.get(zid) ?? insetPolygon(polygon, wallThickness * 0.5)
    const role = inferRoomRole(name)
    const floorObj = node.floor as
      | { finish?: { properties?: { color?: string } } }
      | undefined
    const floorColor =
      role === 'bathroom'
        ? '#dbe4ea'
        : floorObj?.finish?.properties?.color ?? '#cbb292'
    zones.push({
      id: zid,
      name,
      role,
      polygon,
      innerPolygon,
      boundaryWallIds: Array.isArray(node.boundaryWallIds)
        ? node.boundaryWallIds.map((id) => String(id))
        : [],
      floorColor,
      accentColor: typeof node.color === 'string' ? node.color : '#6366f1',
      minNetAreaSqm: metaMinAreas[zid],
    })
  }

  const doors: ParsedDoor3D[] = []
  const windows: ParsedWindow3D[] = []

  for (const node of nodes) {
    if (node.type !== 'door' && node.type !== 'window') continue
    const wid = String(node.wallId ?? node.parentId ?? '')
    const wall = wallsById.get(wid)
    if (!wall) continue
    const dx = wall.end[0] - wall.start[0]
    const dz = wall.end[1] - wall.start[1]
    const wlen = Math.hypot(dx, dz)
    if (wlen < 1e-6) continue
    const ux = dx / wlen
    const uz = dz / wlen
    const posArr = Array.isArray(node.position) ? node.position : [wlen * 0.5, 1.05, 0]
    const distAlong = Number(posArr[0] ?? wlen * 0.5)
    const centerY = Number(posArr[1] ?? (node.type === 'door' ? 1.05 : 1.5))
    const cx = wall.start[0] + distAlong * ux
    const cz = wall.start[1] + distAlong * uz
    const width = Number(node.width ?? (node.type === 'door' ? 0.86 : 1.2))
    const height = Number(node.height ?? (node.type === 'door' ? 2.1 : 1.5))

    const bottomY = node.type === 'door' ? 0 : Math.max(0.2, centerY - height * 0.5)
    const topY = bottomY + height
    wall.openings.push({
      id: String(node.id),
      kind: node.type === 'door' ? 'door' : 'window',
      startDist: Math.max(0, distAlong - width * 0.5),
      endDist: Math.min(wlen, distAlong + width * 0.5),
      bottomY,
      topY,
      width,
      height,
    })

    if (node.type === 'door') {
      doors.push({
        id: String(node.id),
        name: String(node.name ?? node.id),
        wallId: wid,
        center: [cx, cz],
        width,
        height,
        wallStart: wall.start,
        wallEnd: wall.end,
        swingDirection: node.swingDirection === 'outward' ? 'outward' : 'inward',
        hingesSide: node.hingesSide === 'right' ? 'right' : 'left',
      })
    } else {
      windows.push({
        id: String(node.id),
        name: String(node.name ?? node.id),
        wallId: wid,
        center: [cx, cz],
        width,
        height,
        sillY: bottomY,
        angleY: Math.atan2(dx, dz),
        isExterior: wall.isExterior,
      })
    }
  }

  const fixtures: ParsedFixture3D[] = []
  for (const node of nodes) {
    if (node.type !== 'procedural-item') continue
    const name = String(node.name ?? 'Fixture')
    const recipe =
      node.recipe && typeof node.recipe === 'object'
        ? (node.recipe as Record<string, unknown>)
        : {}
    const classification = recipe.classification as { tags?: string[] } | undefined
    const tags = Array.isArray(classification?.tags) ? classification.tags : []
    const low = name.toLowerCase()
    const kind: ParsedFixture3D['kind'] =
      tags.includes('vanity') || low.includes('vanity')
        ? 'vanity'
        : tags.includes('bed') || low.includes('bed')
          ? 'bed'
          : tags.includes('sofa') || low.includes('sofa')
            ? 'sofa'
            : 'fixture'

    const overrideParams =
      node.parameters && typeof node.parameters === 'object'
        ? (node.parameters as Record<string, number>)
        : {}
    const meshes = evaluateFixtureMeshes(recipe, overrideParams)
    const pos = Array.isArray(node.position) ? node.position : [0, 0, 0]
    const rot = Array.isArray(node.rotation) ? node.rotation : [0, 0, 0]
    const px = Number(pos[0] ?? 0)
    const py = Number(pos[1] ?? 0)
    const pz = Number(pos[2] ?? 0)
    const rotY = Number(rot[1] ?? 0)
    const cosY = Math.cos(rotY)
    const sinY = Math.sin(rotY)

    const namedBoxes: Array<[string, [number, number, number, number]]> = []
    for (const m of meshes) {
      const [sxLen, , szLen] = m.size
      const [lx, , lz] = m.position
      const wx = px + lx * cosY + lz * sinY
      const wz = pz - lx * sinY + lz * cosY
      const hw = 0.5 * (Math.abs(sxLen * cosY) + Math.abs(szLen * sinY))
      const hd = 0.5 * (Math.abs(sxLen * sinY) + Math.abs(szLen * cosY))
      namedBoxes.push([m.key, [wx - hw, wz - hd, wx + hw, wz + hd]])
    }
    if (namedBoxes.length === 0) {
      namedBoxes.push(['body', [px - 0.4, pz - 0.4, px + 0.4, pz + 0.4]])
    }
    const subBoxes = namedBoxes.map((b) => b[1])
    const minFx = Math.min(...subBoxes.map((b) => b[0]))
    const minFz = Math.min(...subBoxes.map((b) => b[1]))
    const maxFx = Math.max(...subBoxes.map((b) => b[2]))
    const maxFz = Math.max(...subBoxes.map((b) => b[3]))
    const aabb: [number, number, number, number] = [minFx, minFz, maxFx, maxFz]

    let walkwayAabb = aabb
    if (kind === 'sofa') {
      const sofaOnly = namedBoxes.filter(([k]) => k.includes('sofa')).map(([, b]) => b)
      if (sofaOnly.length > 0) {
        walkwayAabb = [
          Math.min(...sofaOnly.map((b) => b[0])),
          Math.min(...sofaOnly.map((b) => b[1])),
          Math.max(...sofaOnly.map((b) => b[2])),
          Math.max(...sofaOnly.map((b) => b[3])),
        ]
      }
    }

    let roomId = ''
    for (const z of zones) {
      if (pointInPolygon([px, pz], z.polygon)) {
        roomId = z.id
        break
      }
    }

    fixtures.push({
      id: String(node.id),
      name,
      kind,
      roomId,
      position: [px, py, pz],
      rotationY: rotY,
      aabb,
      walkwayAabb,
      subBoxes,
      meshes,
    })
  }

  const allPts: Point2D[] = []
  for (const z of zones) allPts.push(...z.polygon)
  for (const w of wallsById.values()) allPts.push(w.start, w.end)
  const lotBounds: [number, number, number, number] =
    allPts.length > 0 ? polygonBounds(allPts) : [-5, -4, 5, 4]

  return {
    levelName,
    nodeCount: nodes.length,
    wallThickness,
    wallHeight,
    slabThickness,
    lotBounds,
    widthM: Number((lotBounds[2] - lotBounds[0]).toFixed(2)),
    depthM: Number((lotBounds[3] - lotBounds[1]).toFixed(2)),
    zones,
    walls: Array.from(wallsById.values()),
    doors,
    windows,
    fixtures,
    wetCoreShaft: root.spatialBenchMeta?.wetCoreShaft,
    minWalkwayWidthM: root.spatialBenchMeta?.minWalkwayWidthM,
  }
}

export function buildWallSolidBoxes3D(
  walls: ParsedWall3D[],
  effectiveWallHeight: number
): ParsedWallSegment3D[] {
  const boxes: ParsedWallSegment3D[] = []
  for (const wall of walls) {
    const dx = wall.end[0] - wall.start[0]
    const dz = wall.end[1] - wall.start[1]
    const wlen = Math.hypot(dx, dz)
    if (wlen < 1e-4) continue
    const ux = dx / wlen
    const uz = dz / wlen
    const angleY = Math.atan2(dx, dz)
    const sorted = [...wall.openings]
      .map((op) => ({
        ...op,
        startDist: Math.max(0, Math.min(wlen, op.startDist)),
        endDist: Math.max(0, Math.min(wlen, op.endDist)),
      }))
      .filter((op) => op.endDist - op.startDist > 0.04)
      .sort((a, b) => a.startDist - b.startDist)

    const pushPiece = (keySuffix: string, d0: number, d1: number, y0: number, y1: number) => {
      const segLen = d1 - d0
      const segH = y1 - y0
      if (segLen <= 0.02 || segH <= 0.02) return
      const midD = (d0 + d1) * 0.5
      boxes.push({
        key: `${wall.id}_${keySuffix}`,
        centerX: wall.start[0] + midD * ux,
        centerY: (y0 + y1) * 0.5,
        centerZ: wall.start[1] + midD * uz,
        length: segLen,
        height: segH,
        thickness: wall.thickness,
        angleY,
        isExterior: wall.isExterior,
      })
    }

    let cursor = 0
    sorted.forEach((op, idx) => {
      if (op.startDist > cursor + 0.02) {
        pushPiece(`full_${idx}`, cursor, op.startDist, 0, effectiveWallHeight)
      }
      if (op.bottomY > 0.02) {
        pushPiece(
          `sill_${idx}`,
          op.startDist,
          op.endDist,
          0,
          Math.min(effectiveWallHeight, op.bottomY)
        )
      }
      if (effectiveWallHeight > op.topY + 0.04) {
        pushPiece(`head_${idx}`, op.startDist, op.endDist, op.topY, effectiveWallHeight)
      }
      cursor = Math.max(cursor, op.endDist)
    })

    if (wlen > cursor + 0.02) {
      pushPiece('tail', cursor, wlen, 0, effectiveWallHeight)
    }
  }
  return boxes
}

function rectOverlapArea(polyA: Point2D[], polyB: Point2D[]): number {
  const [ax0, az0, ax1, az1] = polygonBounds(polyA)
  const [bx0, bz0, bx1, bz1] = polygonBounds(polyB)
  const ox = Math.max(0, Math.min(ax1, bx1) - Math.max(ax0, bx0))
  const oz = Math.max(0, Math.min(az1, bz1) - Math.max(az0, bz0))
  if (ox * oz <= 1e-4) return 0
  const isRectA =
    polyA.length === 4 && Math.abs(polygonArea(polyA) - (ax1 - ax0) * (az1 - az0)) < 1e-3
  const isRectB =
    polyB.length === 4 && Math.abs(polygonArea(polyB) - (bx1 - bx0) * (bz1 - bz0)) < 1e-3
  if (isRectA && isRectB) return ox * oz
  const ix0 = Math.max(ax0, bx0)
  const iz0 = Math.max(az0, bz0)
  const ix1 = Math.min(ax1, bx1)
  const iz1 = Math.min(az1, bz1)
  const samples = 12
  let hits = 0
  for (let sx = 0; sx < samples; sx++) {
    const px = ix0 + (ix1 - ix0) * ((sx + 0.5) / samples)
    for (let sz = 0; sz < samples; sz++) {
      const pz = iz0 + (iz1 - iz0) * ((sz + 0.5) / samples)
      if (pointInPolygon([px, pz], polyA) && pointInPolygon([px, pz], polyB)) {
        hits += 1
      }
    }
  }
  return ox * oz * (hits / (samples * samples))
}

function findDanglingWallGaps(walls: ParsedWall3D[], tol = 0.02): WallGapDiagnostic[] {
  if (walls.length === 0) return []
  const dangling: Array<{ pt: Point2D; wallIdx: number; otherEnd: Point2D }> = []
  for (let i = 0; i < walls.length; i++) {
    const pairs: Array<[Point2D, Point2D]> = [
      [walls[i].start, walls[i].end],
      [walls[i].end, walls[i].start],
    ]
    for (const [ep, otherEnd] of pairs) {
      let connected = false
      for (let j = 0; j < walls.length; j++) {
        if (i === j) continue
        if (pointToSegmentDist(ep, walls[j].start, walls[j].end) <= tol) {
          connected = true
          break
        }
      }
      if (!connected) dangling.push({ pt: ep, wallIdx: i, otherEnd })
    }
  }
  const gaps: WallGapDiagnostic[] = []
  const used = new Set<number>()
  for (let i = 0; i < dangling.length; i++) {
    if (used.has(i)) continue
    let bestJ = -1
    let bestD = Infinity
    for (let j = i + 1; j < dangling.length; j++) {
      if (used.has(j)) continue
      const d = Math.hypot(
        dangling[i].pt[0] - dangling[j].pt[0],
        dangling[i].pt[1] - dangling[j].pt[1]
      )
      if (d < bestD) {
        bestD = d
        bestJ = j
      }
    }
    used.add(i)
    if (bestJ >= 0) {
      used.add(bestJ)
      gaps.push({
        start: dangling[i].pt,
        end: dangling[bestJ].pt,
        gapLengthM: Number(bestD.toFixed(2)),
      })
    } else {
      let nearestJunction: Point2D | null = null
      let nearestDist = Infinity
      for (let wIdx = 0; wIdx < walls.length; wIdx++) {
        if (wIdx === dangling[i].wallIdx) continue
        for (const cand of [walls[wIdx].start, walls[wIdx].end]) {
          if (
            Math.hypot(cand[0] - dangling[i].otherEnd[0], cand[1] - dangling[i].otherEnd[1]) <=
            tol
          ) {
            continue
          }
          const d = Math.hypot(dangling[i].pt[0] - cand[0], dangling[i].pt[1] - cand[1])
          if (d > tol && d < nearestDist) {
            nearestDist = d
            nearestJunction = cand
          }
        }
      }
      const targetEnd: Point2D = nearestJunction ?? [
        dangling[i].pt[0] + 0.3,
        dangling[i].pt[1],
      ]
      const len = nearestJunction ? nearestDist : 0.3
      gaps.push({
        start: dangling[i].pt,
        end: targetEnd,
        gapLengthM: Number(len.toFixed(2)),
      })
    }
  }
  return gaps
}

function computeDoorSector3D(
  door: ParsedDoor3D,
  zones: ParsedZone3D[],
  halfWall: number,
  clearanceM = 0.05
): Omit<DoorSectorDiagnostic, 'collides' | 'collidingFixtureName' | 'overlapCm'> {
  const [cx, cz] = door.center
  const [sx, sz] = door.wallStart
  const [ex, ez] = door.wallEnd
  const wlen = Math.max(1e-6, Math.hypot(ex - sx, ez - sz))
  const tx = (ex - sx) / wlen
  const tz = (ez - sz) / wlen
  const n1: Point2D = [-tz, tx]
  const n2: Point2D = [tz, -tx]

  const probeDist = halfWall + 0.25
  let roomPos1: ParsedZone3D | undefined
  let roomPos2: ParsedZone3D | undefined
  for (const z of zones) {
    if (pointInPolygon([cx + n1[0] * probeDist, cz + n1[1] * probeDist], z.polygon)) {
      roomPos1 = z
    }
    if (pointInPolygon([cx + n2[0] * probeDist, cz + n2[1] * probeDist], z.polygon)) {
      roomPos2 = z
    }
  }

  let targetRoom: ParsedZone3D | undefined
  let swingNormal: Point2D = n1
  if (door.targetRoomId) {
    targetRoom = zones.find((z) => z.id === door.targetRoomId)
    if (targetRoom && targetRoom === roomPos2) swingNormal = n2
    else if (targetRoom && targetRoom === roomPos1) swingNormal = n1
  } else if (roomPos1 && !roomPos2) {
    targetRoom = roomPos1
    swingNormal = n1
  } else if (roomPos2 && !roomPos1) {
    targetRoom = roomPos2
    swingNormal = n2
  } else if (roomPos1 && roomPos2) {
    if (rolePrivacyRank(roomPos2.role) > rolePrivacyRank(roomPos1.role)) {
      targetRoom = roomPos2
      swingNormal = n2
    } else {
      targetRoom = roomPos1
      swingNormal = n1
    }
  }

  if (door.swingDirection === 'outward') {
    swingNormal = [-swingNormal[0], -swingNormal[1]]
  }

  const [nx, nz] = swingNormal
  const alongRight: Point2D = [nz, -nx]
  const hingeLeft = door.hingesSide !== 'right'
  const hx = hingeLeft
    ? cx + nx * halfWall - alongRight[0] * (0.5 * door.width)
    : cx + nx * halfWall + alongRight[0] * (0.5 * door.width)
  const hz = hingeLeft
    ? cz + nz * halfWall - alongRight[1] * (0.5 * door.width)
    : cz + nz * halfWall + alongRight[1] * (0.5 * door.width)
  const closedVec: Point2D = hingeLeft ? alongRight : [-alongRight[0], -alongRight[1]]

  const angClosed = Math.atan2(closedVec[1], closedVec[0])
  const angOpen = Math.atan2(nz, nx)
  const rawDiff = ((angOpen - angClosed + Math.PI) % (2 * Math.PI)) - Math.PI
  const diff = rawDiff < -Math.PI ? rawDiff + 2 * Math.PI : rawDiff
  const startAngle = diff >= 0 ? angClosed : angClosed - Math.abs(diff)
  const endAngle = diff >= 0 ? angClosed + Math.abs(diff) : angClosed

  return {
    doorId: door.id,
    doorName: door.name,
    targetRoomId: targetRoom?.id ?? '',
    hingeX: Number(hx.toFixed(4)),
    hingeZ: Number(hz.toFixed(4)),
    nominalRadius: Number(door.width.toFixed(4)),
    radius: Number((door.width + clearanceM).toFixed(4)),
    startAngle: Number(startAngle.toFixed(5)),
    endAngle: Number(endAngle.toFixed(5)),
    openDirection: [Number(nx.toFixed(4)), Number(nz.toFixed(4))],
  }
}

export function lintPascalScene(sceneInput: ParsedPascalScene3D | unknown): SpatialLintReport {
  const scene =
    sceneInput &&
    typeof sceneInput === 'object' &&
    'zones' in sceneInput &&
    'walls' in sceneInput
      ? (sceneInput as ParsedPascalScene3D)
      : parsePascalScene3D(sceneInput)

  const halfWall = scene.wallThickness * 0.5
  const reqWalkway = scene.minWalkwayWidthM ?? 0.75
  const [lotMinX, lotMinZ, lotMaxX, lotMaxZ] = scene.lotBounds

  const r1Violations: string[] = []
  const wallGaps = findDanglingWallGaps(scene.walls, 0.02)
  for (const g of wallGaps) {
    r1Violations.push(
      `Open wall gap ${g.gapLengthM.toFixed(2)}m between (${g.start[0].toFixed(2)}, ${g.start[1].toFixed(2)}) and (${g.end[0].toFixed(2)}, ${g.end[1].toFixed(2)})`
    )
  }
  if (scene.zones.length === 0) {
    r1Violations.push('Scene contains zero valid enclosed room zones')
  }
  for (let i = 0; i < scene.zones.length; i++) {
    const z = scene.zones[i]
    const cArea = polygonArea(z.polygon)
    if (cArea < 0.5 || z.innerPolygon.length < 3) {
      r1Violations.push(`Room '${z.name}' polygon is degenerate (${cArea.toFixed(2)} m²)`)
    }
    const [rx0, rz0, rx1, rz1] = polygonBounds(z.polygon)
    if (
      rx0 < lotMinX - 0.04 ||
      rz0 < lotMinZ - 0.04 ||
      rx1 > lotMaxX + 0.04 ||
      rz1 > lotMaxZ + 0.04
    ) {
      r1Violations.push(`Room '${z.name}' exceeds lot boundary`)
    }
    for (let j = i + 1; j < scene.zones.length; j++) {
      const ov = rectOverlapArea(z.polygon, scene.zones[j].polygon)
      if (ov > 0.02) {
        r1Violations.push(
          `Rooms '${z.name}' and '${scene.zones[j].name}' overlap by ${ov.toFixed(2)} m²`
        )
      }
    }
  }
  const r1Passed = r1Violations.length === 0

  const r2Violations: string[] = []
  const roomAreas: RoomAreaDiagnostic[] = scene.zones.map((z) => {
    const cArea = Number(polygonArea(z.polygon).toFixed(2))
    const nArea = Number(polygonArea(z.innerPolygon).toFixed(2))
    const lossSqm = Number(Math.max(0, cArea - nArea).toFixed(2))
    const lossPct = Number(((100 * lossSqm) / Math.max(0.01, cArea)).toFixed(1))
    const defaultMin =
      z.role === 'bathroom' ? 4.0 : z.role === 'bedroom' ? 9.5 : z.role === 'study' ? 7.0 : 14.0
    const requiredMin = z.minNetAreaSqm ?? defaultMin
    const passes = nArea + 1e-3 >= requiredMin
    if (!passes) {
      r2Violations.push(
        `${z.name}: net ${nArea.toFixed(2)} m² < required ${requiredMin.toFixed(2)} m² (gross ${cArea.toFixed(2)} m²)`
      )
    }
    return {
      roomId: z.id,
      name: z.name,
      role: z.role,
      centerlineAreaSqm: cArea,
      netAreaSqm: nArea,
      wallLossSqm: lossSqm,
      wallLossPct: lossPct,
      requiredMinNetSqm: requiredMin,
      passes,
    }
  })
  const r2Passed = r2Violations.length === 0 && roomAreas.length > 0

  const r3Violations: string[] = []
  if (scene.doors.length === 0) {
    r3Violations.push('Zero doors placed in scene')
  }
  const doorSectors: DoorSectorDiagnostic[] = scene.doors.map((door) => {
    const base = computeDoorSector3D(door, scene.zones, halfWall, 0.05)
    let collidingName: string | null = null
    let maxOverlapM = 0
    for (const fix of scene.fixtures) {
      for (const sbox of fix.subBoxes) {
        const pen = sectorAabbOverlapM(
          [base.hingeX, base.hingeZ],
          base.radius,
          base.startAngle,
          base.endAngle,
          sbox
        )
        if (pen > maxOverlapM) {
          maxOverlapM = pen
          collidingName = fix.name
        }
      }
    }
    const overlapCm = Number((maxOverlapM * 100).toFixed(1))
    const collides = overlapCm >= 0.5
    if (collides && collidingName) {
      r3Violations.push(
        `${door.name} 90° swing arc collides with '${collidingName}' (-${overlapCm.toFixed(1)} cm)`
      )
    }
    return {
      ...base,
      collides,
      collidingFixtureName: collides ? collidingName : null,
      overlapCm: collides ? overlapCm : 0,
    }
  })

  for (let i = 0; i < doorSectors.length; i++) {
    for (let j = i + 1; j < doorSectors.length; j++) {
      const s1 = doorSectors[i]
      const s2 = doorSectors[j]
      const pen = sectorSectorOverlapM(
        [s1.hingeX, s1.hingeZ],
        s1.radius,
        s1.startAngle,
        s1.endAngle,
        [s2.hingeX, s2.hingeZ],
        s2.radius,
        s2.startAngle,
        s2.endAngle
      )
      if (pen >= 0.01) {
        const cm = Number((pen * 100).toFixed(1))
        s1.collides = true
        s2.collides = true
        s1.overlapCm = Math.max(s1.overlapCm, cm)
        s2.overlapCm = Math.max(s2.overlapCm, cm)
        r3Violations.push(`${s1.doorName} and ${s2.doorName} 90° arcs intersect (-${cm} cm)`)
      }
    }
  }
  const r3Passed = r3Violations.length === 0

  const r4Violations: string[] = []
  const hasBathroom = scene.zones.some((z) => z.role === 'bathroom')
  if (!hasBathroom) {
    r4Violations.push('No bathroom zone present for Ø1.50m ADA turning audit')
  }
  const turningCircles: TurningCircleDiagnostic[] = scene.zones.map((z) => {
    const roomBoxes = scene.fixtures
      .filter((f) => f.roomId === z.id)
      .flatMap((f) => f.subBoxes)
    const circle = findMaxInscribedCircle(z.innerPolygon, roomBoxes)
    const low = z.name.toLowerCase()
    const requiresAda =
      z.role === 'bathroom' || low.includes('accessible') || low.includes('ada')
    const ok1500 = circle.diameterM + 1e-3 >= 1.5
    if (requiresAda && !ok1500) {
      r4Violations.push(
        `${z.name}: max clear circle Ø${circle.diameterM.toFixed(2)}m < Ø1.50m ADA minimum`
      )
    }
    return {
      roomId: z.id,
      roomName: z.name,
      role: z.role,
      requiresAda1500mm: requiresAda,
      centerX: circle.centerX,
      centerZ: circle.centerZ,
      diameterM: circle.diameterM,
      passesAda1500mm: ok1500 || !requiresAda,
    }
  })
  const r4Passed = r4Violations.length === 0

  const r5Violations: string[] = []
  const walkways: WalkwayDiagnostic[] = []
  for (const fix of scene.fixtures) {
    const room = scene.zones.find((z) => z.id === fix.roomId)
    if (!room || room.innerPolygon.length < 3) {
      r5Violations.push(`Fixture '${fix.name}' lies outside any valid room`)
      continue
    }
    const [ix0, iz0, ix1, iz1] = polygonBounds(room.innerPolygon)
    const [fx0, fz0, fx1, fz1] = fix.walkwayAabb
    const gaps4 = [
      Number((fx0 - ix0).toFixed(3)),
      Number((ix1 - fx1).toFixed(3)),
      Number((fz0 - iz0).toFixed(3)),
      Number((iz1 - fz1).toFixed(3)),
    ]
    if (fix.kind === 'bed') {
      const sorted = [...gaps4].sort((a, b) => a - b)
      const minClear = Math.min(...sorted.slice(1))
      const passes = minClear + 1e-3 >= reqWalkway && sorted[0] >= -0.04
      if (!passes) {
        r5Violations.push(
          `${fix.name}: bedside walkway ${minClear.toFixed(2)}m < ${reqWalkway.toFixed(2)}m minimum`
        )
      }
      walkways.push({
        fixtureId: fix.id,
        fixtureName: fix.name,
        roomName: room.name,
        minClearanceM: Number(minClear.toFixed(2)),
        requiredM: reqWalkway,
        passes,
      })
    } else if (fix.kind === 'vanity' || fix.kind === 'sofa') {
      const frontClear = Math.max(...gaps4)
      const passes = frontClear + 1e-3 >= reqWalkway
      if (!passes) {
        r5Violations.push(
          `${fix.name}: front clear passage ${frontClear.toFixed(2)}m < ${reqWalkway.toFixed(2)}m`
        )
      }
      walkways.push({
        fixtureId: fix.id,
        fixtureName: fix.name,
        roomName: room.name,
        minClearanceM: Number(frontClear.toFixed(2)),
        requiredM: reqWalkway,
        passes,
      })
    }
  }
  const r5Passed = r5Violations.length === 0

  const r6Violations: string[] = []
  const bathrooms = scene.zones.filter((z) => z.role === 'bathroom')
  if (bathrooms.length === 0) {
    r6Violations.push('Missing bathroom for wet-ventilation audit')
  }
  for (const bath of bathrooms) {
    const wallIdSet = new Set(bath.boundaryWallIds)
    let hasExtWindow = false
    for (const win of scene.windows) {
      if (!win.isExterior) continue
      if (wallIdSet.has(win.wallId) || distToPolygonEdges(win.center, bath.polygon) <= 0.16) {
        hasExtWindow = true
        break
      }
    }
    let nearShaft = false
    if (scene.wetCoreShaft) {
      const dShaft = pointInPolygon(scene.wetCoreShaft, bath.polygon)
        ? 0
        : distToPolygonEdges(scene.wetCoreShaft, bath.polygon)
      if (dShaft <= 0.2 + 1e-3) nearShaft = true
    }
    if (!hasExtWindow && !nearShaft) {
      r6Violations.push(
        `Bathroom '${bath.name}' is landlocked without exterior window or <=0.20m vent shaft`
      )
    }
  }
  const r6Passed = r6Violations.length === 0

  const totalWallLossSqm = roomAreas.reduce((acc, r) => acc + r.wallLossSqm, 0)
  const collidingDoors = doorSectors.filter((d) => d.collides)
  const bathCircle = turningCircles.find((c) => c.role === 'bathroom')
  const minWalk = walkways.length > 0 ? Math.min(...walkways.map((w) => w.minClearanceM)) : 0

  const rules: Record<RuleId, RuleAuditEntry> = {
    R1_WALL_CLOSURE: {
      id: 'R1_WALL_CLOSURE',
      passed: r1Passed,
      violations: r1Violations,
      metricSummaryZh: r1Passed
        ? `${scene.zones.length} 个闭合房间 · ${scene.walls.length} 段墙体零悬空缺口`
        : `检出 ${wallGaps.length} 处外墙断口 / 拓扑冲突`,
      metricSummaryEn: r1Passed
        ? `${scene.zones.length} closed rooms · ${scene.walls.length} walls with 0 gaps`
        : `${wallGaps.length} open wall gap(s) / overlap detected`,
    },
    R2_NET_USABLE_AREA: {
      id: 'R2_NET_USABLE_AREA',
      passed: r2Passed,
      violations: r2Violations,
      metricSummaryZh: `14cm 墙厚累计扣除 ${totalWallLossSqm.toFixed(2)} m² · ${roomAreas.filter((r) => r.passes).length}/${roomAreas.length} 间达标`,
      metricSummaryEn: `0.14m walls deduct ${totalWallLossSqm.toFixed(2)} m² · ${roomAreas.filter((r) => r.passes).length}/${roomAreas.length} rooms meet net min`,
    },
    R3_DOOR_SWING_90_ARC: {
      id: 'R3_DOOR_SWING_90_ARC',
      passed: r3Passed,
      violations: r3Violations,
      metricSummaryZh:
        collidingDoors.length === 0
          ? `${doorSectors.length}/${doorSectors.length} 樘门 90° 扫掠弧零碰撞`
          : `${collidingDoors[0].doorName} 侵入洁具 ${collidingDoors[0].overlapCm.toFixed(1)} cm`,
      metricSummaryEn:
        collidingDoors.length === 0
          ? `${doorSectors.length}/${doorSectors.length} 90° door sectors clear`
          : `${collidingDoors[0].doorName} overlaps fixture by ${collidingDoors[0].overlapCm.toFixed(1)} cm`,
    },
    R4_ADA_1500MM_TURNING: {
      id: 'R4_ADA_1500MM_TURNING',
      passed: r4Passed,
      violations: r4Violations,
      metricSummaryZh: bathCircle
        ? `卫浴最大无遮挡内切圆 Ø${bathCircle.diameterM.toFixed(2)}m (阈值 ≥1.50m)`
        : '未检出卫生间区域',
      metricSummaryEn: bathCircle
        ? `Bath max unobstructed circle Ø${bathCircle.diameterM.toFixed(2)}m (min 1.50m)`
        : 'No bathroom zone detected',
    },
    R5_WALKWAY_CLEARANCE: {
      id: 'R5_WALKWAY_CLEARANCE',
      passed: r5Passed,
      violations: r5Violations,
      metricSummaryZh: `全屋最窄家具/床侧通行净宽 ${minWalk.toFixed(2)}m (下限 ≥${reqWalkway.toFixed(2)}m)`,
      metricSummaryEn: `Tightest bed/fixture clear walkway ${minWalk.toFixed(2)}m (min ${reqWalkway.toFixed(2)}m)`,
    },
    R6_WET_VENTILATION: {
      id: 'R6_WET_VENTILATION',
      passed: r6Passed,
      violations: r6Violations,
      metricSummaryZh: r6Passed
        ? '卫生间具备外墙自然通风窗或核心筒风井连接'
        : '暗卫四面被内墙包裹且无排风竖井',
      metricSummaryEn: r6Passed
        ? 'Bathroom carries exterior window or <=0.20m vent shaft'
        : 'Landlocked interior wet room without window or shaft',
    },
  }

  const passedRuleCount = Object.values(rules).filter((r) => r.passed).length
  return {
    overallPassed: passedRuleCount === 6,
    passedRuleCount,
    totalRuleCount: 6,
    rules,
    roomAreas,
    doorSectors,
    turningCircles,
    walkways,
    wallGaps,
  }
}

export function synthesizeNetAreaTheftScene(baseDoorClashRaw: Record<string, unknown>): Record<string, unknown> {
  const cloned = JSON.parse(JSON.stringify(baseDoorClashRaw)) as {
    nodes: Record<string, Record<string, unknown>>
    spatialBenchMeta?: {
      minNetAreaByZoneId?: Record<string, number>
      minWalkwayWidthM?: number
    }
  }
  const nodes = cloned.nodes
  for (const node of Object.values(nodes)) {
    if (node.type === 'level') {
      node.name = 'L1 · LLM Failure #3 · 14cm Wall-Thickness Net-Area Theft & Pinched Bed Walkway'
    }
  }

  if (nodes.wall_e6ri6ji8si25j8hy) nodes.wall_e6ri6ji8si25j8hy.start = [-2.42, 0]
  if (nodes.wall_z5ba5m3xnaqya49e) {
    nodes.wall_z5ba5m3xnaqya49e.start = [-2.42, 0]
    nodes.wall_z5ba5m3xnaqya49e.end = [-2.42, 4]
  }
  if (nodes.wall_jdfpwdzxdan592ak) nodes.wall_jdfpwdzxdan592ak.start = [-2.42, 4]
  if (nodes.door_wuocnsrd3j0pwi7q) nodes.door_wuocnsrd3j0pwi7q.position = [1.29, 1.05, 0]
  if (nodes.window_m3wixwgv8ft915gp) {
    nodes.window_m3wixwgv8ft915gp.position = [1.29, 1.55, 0]
    nodes.window_m3wixwgv8ft915gp.width = 1.4
  }
  if (nodes.zone_te46vwfcvfepuoon) {
    nodes.zone_te46vwfcvfepuoon.name = 'Pinched Master Bed (0.42m Side Walkway)'
    nodes.zone_te46vwfcvfepuoon.polygon = [
      [-5, 0],
      [-2.42, 0],
      [-2.42, 4],
      [-5, 4],
    ]
  }
  if (nodes.ceiling_23uoussedvf1q84b) {
    nodes.ceiling_23uoussedvf1q84b.polygon = [
      [-4.93, 0.07],
      [-2.49, 0.07],
      [-2.49, 3.93],
      [-4.93, 3.93],
    ]
  }
  if (nodes['procedural-item_zzjv0lyiwsqkwl68']) {
    nodes['procedural-item_zzjv0lyiwsqkwl68'].position = [-3.71, 0, 2.7]
  }

  if (nodes.wall_oqxft4h9bcf64t12) {
    nodes.wall_oqxft4h9bcf64t12.start = [2.0, 0]
    nodes.wall_oqxft4h9bcf64t12.end = [-2.42, 0]
  }
  if (nodes.wall_m37a1sjcx4wx62kv) {
    nodes.wall_m37a1sjcx4wx62kv.start = [2.0, 0]
    nodes.wall_m37a1sjcx4wx62kv.end = [2.0, 4]
  }
  if (nodes.wall_sco4902wze3l3sgy) {
    nodes.wall_sco4902wze3l3sgy.start = [2.0, 4]
    nodes.wall_sco4902wze3l3sgy.end = [-2.42, 4]
  }
  if (nodes.door_dfw26ftbdll4r4fo) nodes.door_dfw26ftbdll4r4fo.position = [2.21, 1.05, 0]
  if (nodes.window_guz8e0kkjnaq1ily) nodes.window_guz8e0kkjnaq1ily.position = [2.21, 1.7, 0]
  if (nodes.zone_n4h7uzy84evw4zhg) {
    nodes.zone_n4h7uzy84evw4zhg.name = 'Bathroom'
    nodes.zone_n4h7uzy84evw4zhg.polygon = [
      [-2.42, 0],
      [2.0, 0],
      [2.0, 4],
      [-2.42, 4],
    ]
  }
  if (nodes.ceiling_lhxur5qmrbcuotc2) {
    nodes.ceiling_lhxur5qmrbcuotc2.polygon = [
      [-2.35, 0.07],
      [1.93, 0.07],
      [1.93, 3.93],
      [-2.35, 3.93],
    ]
  }
  if (nodes['procedural-item_me2fr6pubhk16pjl']) {
    nodes['procedural-item_me2fr6pubhk16pjl'].name = 'Cleared North Vanity & WC'
    nodes['procedural-item_me2fr6pubhk16pjl'].position = [-0.4, 0, 3.25]
  }
  if (nodes['procedural-item_zzjv0lyiwsqkwl68']) {
    nodes['procedural-item_zzjv0lyiwsqkwl68'].position = [-3.71, 0, 2.7]
  }

  if (nodes.wall_grxvqmafdpmuninm) {
    nodes.wall_grxvqmafdpmuninm.start = [5.0, 0]
    nodes.wall_grxvqmafdpmuninm.end = [2.0, 0]
  }
  if (nodes.wall_jaowf4qkt7tjpwl3) {
    nodes.wall_jaowf4qkt7tjpwl3.start = [5.0, 4]
    nodes.wall_jaowf4qkt7tjpwl3.end = [2.0, 4]
  }
  if (nodes.door_7if3adrzcxxwcmlf) nodes.door_7if3adrzcxxwcmlf.position = [1.5, 1.05, 0]
  if (nodes.window_cylgzpvx3ppaki7f) {
    nodes.window_cylgzpvx3ppaki7f.position = [1.5, 1.55, 0]
    nodes.window_cylgzpvx3ppaki7f.width = 1.5
  }
  if (nodes.zone_txd9xdyy74p416pq) {
    nodes.zone_txd9xdyy74p416pq.name = 'Second Bedroom (Gross 12.0 -> Net 11.04 m²)'
    nodes.zone_txd9xdyy74p416pq.polygon = [
      [2.0, 0],
      [5.0, 0],
      [5.0, 4],
      [2.0, 4],
    ]
  }
  if (nodes.ceiling_b01xzyewfuw938ta) {
    nodes.ceiling_b01xzyewfuw938ta.polygon = [
      [2.07, 0.07],
      [4.93, 0.07],
      [4.93, 3.93],
      [2.07, 3.93],
    ]
  }
  if (nodes['procedural-item_hi1dpx7ghe9x0wms']) {
    nodes['procedural-item_hi1dpx7ghe9x0wms'].position = [3.5, 0, 2.7]
  }

  if (nodes.zone_a9jzluzw9462u04b) {
    nodes.zone_a9jzluzw9462u04b.polygon = [
      [-5, -4],
      [5, -4],
      [5, 0],
      [-5, 0],
    ]
  }

  cloned.spatialBenchMeta = {
    minNetAreaByZoneId: {
      zone_a9jzluzw9462u04b: 34.0,
      zone_te46vwfcvfepuoon: 8.5,
      zone_n4h7uzy84evw4zhg: 5.5,
      zone_txd9xdyy74p416pq: 12.0,
    },
    minWalkwayWidthM: 0.75,
  }
  return cloned as unknown as Record<string, unknown>
}

export function synthesizeOpenWallGapScene(baseGoldRaw: Record<string, unknown>): Record<string, unknown> {
  const cloned = JSON.parse(JSON.stringify(baseGoldRaw)) as {
    nodes: Record<string, Record<string, unknown>>
  }
  const nodes = cloned.nodes
  for (const node of Object.values(nodes)) {
    if (node.type === 'level') {
      node.name = 'L1 · LLM Failure #4 · 72cm Unclosed North Exterior Wall Gap ([1.60, 4.20] -> [2.32, 4.20])'
    }
  }
  if (nodes.wall_1inrmhpl5sztz4go) {
    nodes.wall_1inrmhpl5sztz4go.end = [2.32, 4.2]
  }
  if (nodes.window_2r68ztvvt744yxaa) {
    nodes.window_2r68ztvvt744yxaa.position = [1.54, 1.55, 0]
    nodes.window_2r68ztvvt744yxaa.width = 1.4
  }
  return cloned as unknown as Record<string, unknown>
}

export function autoRepairCustomPascalScene(rawScene: Record<string, unknown>): Record<string, unknown> {
  const cloned = JSON.parse(JSON.stringify(rawScene)) as {
    nodes?: Record<string, Record<string, unknown>>
  }
  if (!cloned.nodes) return rawScene
  const nodes = cloned.nodes

  const wallEntries = Object.values(nodes).filter((n) => n.type === 'wall')
  for (let i = 0; i < wallEntries.length; i++) {
    const w = wallEntries[i]
    for (const key of ['start', 'end'] as const) {
      const ep = w[key] as [number, number]
      let connected = false
      let nearestPt: [number, number] | null = null
      let nearestDist = Infinity
      for (let j = 0; j < wallEntries.length; j++) {
        if (i === j) continue
        const s2 = wallEntries[j].start as [number, number]
        const e2 = wallEntries[j].end as [number, number]
        if (pointToSegmentDist(ep, s2, e2) <= 0.02) {
          connected = true
          break
        }
        for (const cand of [s2, e2]) {
          const d = Math.hypot(ep[0] - cand[0], ep[1] - cand[1])
          if (d < nearestDist) {
            nearestDist = d
            nearestPt = cand
          }
        }
      }
      if (!connected && nearestPt && nearestDist <= 2.2) {
        w[key] = [nearestPt[0], nearestPt[1]]
      }
    }
  }

  const parsed = parsePascalScene3D(cloned)
  const report = lintPascalScene(parsed)
  if (!report.rules.R3_DOOR_SWING_90_ARC.passed) {
    for (const sec of report.doorSectors) {
      if (!sec.collides || !sec.collidingFixtureName) continue
      const targetFix = parsed.fixtures.find((f) => f.name === sec.collidingFixtureName)
      const room = parsed.zones.find((z) => z.id === (targetFix?.roomId ?? sec.targetRoomId))
      if (targetFix && room && nodes[targetFix.id]) {
        const [ix0, iz0, ix1, iz1] = polygonBounds(room.innerPolygon)
        const farZ = Math.abs(iz1 - sec.hingeZ) > Math.abs(sec.hingeZ - iz0) ? iz1 - 0.55 : iz0 + 0.55
        const midX = (ix0 + ix1) * 0.5 - 0.25
        nodes[targetFix.id].position = [Number(midX.toFixed(2)), 0, Number(farZ.toFixed(2))]
      }
    }
  }

  return cloned as unknown as Record<string, unknown>
}

export function computeRepairDeltas(
  beforeReport: SpatialLintReport,
  afterReport: SpatialLintReport
): RepairDeltaItem[] {
  const deltas: RepairDeltaItem[] = []
  const ruleOrder: RuleId[] = [
    'R1_WALL_CLOSURE',
    'R2_NET_USABLE_AREA',
    'R3_DOOR_SWING_90_ARC',
    'R4_ADA_1500MM_TURNING',
    'R5_WALKWAY_CLEARANCE',
    'R6_WET_VENTILATION',
  ]
  for (const rid of ruleOrder) {
    const b = beforeReport.rules[rid]
    const a = afterReport.rules[rid]
    if (!b.passed && a.passed) {
      deltas.push({
        ruleId: rid,
        beforeZh: b.metricSummaryZh,
        afterZh: a.metricSummaryZh,
        beforeEn: b.metricSummaryEn,
        afterEn: a.metricSummaryEn,
      })
    }
  }
  return deltas
}
