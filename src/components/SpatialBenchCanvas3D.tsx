import { useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Line, OrbitControls, RoundedBox } from '@react-three/drei'
import * as THREE from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { buildWallSolidBoxes3D, polygonCentroid } from '../domain/spatialLintEngine'
import type {
  CameraPresetId,
  DoorSectorDiagnostic,
  Lang,
  ParsedDoor3D,
  ParsedFixture3D,
  ParsedPascalScene3D,
  ParsedWindow3D,
  ParsedZone3D,
  RenderViewStyle,
  RoomAreaDiagnostic,
  SpatialLintReport,
  TurningCircleDiagnostic,
  WallGapDiagnostic,
} from '../domain/types'

interface SpatialBenchCanvas3DProps {
  scene: ParsedPascalScene3D
  report: SpatialLintReport
  lang: Lang
  viewStyle: RenderViewStyle
  cameraPreset: CameraPresetId
  presetTrigger: number
  showDoorArcs: boolean
  showAdaCircles: boolean
  showAreaLabels: boolean
}

interface WorldOverlayBadge {
  id: string
  worldPos: [number, number, number]
  text: string
  tone: 'crimson' | 'emerald' | 'amber' | 'slate'
  priority: number
}

const BADGE_TONE_CLASSES: Record<WorldOverlayBadge['tone'], string> = {
  crimson: 'bg-rose-950/95 text-rose-200 ring-rose-400 font-bold',
  emerald: 'bg-emerald-950/92 text-emerald-200 ring-emerald-400/75 font-bold',
  amber: 'bg-amber-950/95 text-amber-200 ring-amber-400 font-bold',
  slate: 'bg-slate-900/90 text-slate-200 ring-slate-600/75 font-medium',
}

function ScreenBadgeProjector({
  badges,
  badgeElsRef,
}: {
  badges: WorldOverlayBadge[]
  badgeElsRef: React.MutableRefObject<Map<string, HTMLDivElement>>
}) {
  const projVec = useMemo(() => new THREE.Vector3(), [])

  useFrame(({ camera, size }) => {
    const projected: Array<{
      id: string
      sx: number
      sy: number
      visible: boolean
      priority: number
    }> = []

    for (const b of badges) {
      projVec.set(b.worldPos[0], b.worldPos[1], b.worldPos[2]).project(camera)
      const inFront = projVec.z >= -1 && projVec.z <= 1
      const sx = (projVec.x * 0.5 + 0.5) * size.width
      const sy = (-projVec.y * 0.5 + 0.5) * size.height
      const onScreen =
        inFront && sx >= 24 && sx <= size.width - 24 && sy >= 18 && sy <= size.height - 18
      projected.push({
        id: b.id,
        sx,
        sy,
        visible: onScreen,
        priority: b.priority,
      })
    }

    projected.sort((a, b) => b.priority - a.priority)
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < projected.length; i++) {
        if (!projected[i].visible) continue
        for (let j = i + 1; j < projected.length; j++) {
          if (!projected[j].visible) continue
          const dx = Math.abs(projected[i].sx - projected[j].sx)
          const dy = projected[i].sy - projected[j].sy
          if (dx < 165 && Math.abs(dy) < 28) {
            const push = (28 - Math.abs(dy)) * 0.55 + 2
            if (dy <= 0) {
              projected[i].sy -= push
              projected[j].sy += push
            } else {
              projected[i].sy += push
              projected[j].sy -= push
            }
          }
        }
      }
    }

    for (const p of projected) {
      const el = badgeElsRef.current.get(p.id)
      if (!el) continue
      if (!p.visible) {
        el.style.opacity = '0'
        continue
      }
      el.style.opacity = '1'
      el.style.transform = `translate3d(${p.sx.toFixed(1)}px, ${p.sy.toFixed(1)}px, 0) translate(-50%, -50%)`
    }
  })

  return null
}

function CameraRig({
  preset,
  trigger,
  scene,
}: {
  preset: CameraPresetId
  trigger: number
  scene: ParsedPascalScene3D
}) {
  const { camera } = useThree()
  const controlsRef = useRef<OrbitControlsImpl | null>(null)
  const framesLeft = useRef(0)
  const goalPos = useRef(new THREE.Vector3())
  const goalTarget = useRef(new THREE.Vector3())

  useEffect(() => {
    const [minX, minZ, maxX, maxZ] = scene.lotBounds
    const cx = (minX + maxX) * 0.5
    const cz = (minZ + maxZ) * 0.5
    const span = Math.max(scene.widthM, scene.depthM, 8)
    const bath = scene.zones.find((z) => z.role === 'bathroom')
    const bathCenter = bath ? polygonCentroid(bath.polygon) : [cx, cz + 1.5]
    const bed = scene.zones.find((z) => z.role === 'bedroom')
    const bedCenter = bed ? polygonCentroid(bed.polygon) : [cx - 2.5, cz + 1.8]

    if (preset === 'iso_cutaway') {
      goalPos.current.set(cx - span * 0.78, span * 0.76, cz - span * 0.92)
      goalTarget.current.set(cx, 0.55, cz + 0.15)
    } else if (preset === 'top_plan') {
      goalPos.current.set(cx, span * 1.42, cz - 0.01)
      goalTarget.current.set(cx, 0.1, cz)
    } else if (preset === 'bath_focus') {
      goalPos.current.set(bathCenter[0] - 2.6, 4.4, bathCenter[1] - 3.6)
      goalTarget.current.set(bathCenter[0], 0.45, bathCenter[1])
    } else {
      goalPos.current.set(bedCenter[0] - 2.8, 4.5, bedCenter[1] - 3.8)
      goalTarget.current.set(bedCenter[0], 0.45, bedCenter[1])
    }
    framesLeft.current = 38
  }, [preset, trigger, scene])

  useFrame(() => {
    if (framesLeft.current <= 0) return
    framesLeft.current -= 1
    camera.position.lerp(goalPos.current, 0.17)
    if (controlsRef.current) {
      controlsRef.current.target.lerp(goalTarget.current, 0.19)
      controlsRef.current.update()
    }
  })

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      minDistance={2.8}
      maxDistance={34}
      maxPolarAngle={Math.PI / 2 - 0.04}
      onStart={() => {
        framesLeft.current = 0
      }}
    />
  )
}

function ZoneFloorPlate({
  zone,
  slabTopY,
  whitebox,
}: {
  zone: ParsedZone3D
  slabTopY: number
  whitebox: boolean
}) {
  const geom = useMemo(() => {
    const pts = zone.innerPolygon.length >= 3 ? zone.innerPolygon : zone.polygon
    if (pts.length < 3) return null
    const shape = new THREE.Shape()
    shape.moveTo(pts[0][0], -pts[0][1])
    for (let i = 1; i < pts.length; i++) {
      shape.lineTo(pts[i][0], -pts[i][1])
    }
    shape.closePath()
    return new THREE.ExtrudeGeometry(shape, { depth: 0.018, bevelEnabled: false })
  }, [zone.innerPolygon, zone.polygon])

  useEffect(() => {
    return () => {
      geom?.dispose()
    }
  }, [geom])

  if (!geom) return null
  const color = whitebox
    ? '#cbd5e1'
    : zone.role === 'bathroom'
      ? '#d9e2ec'
      : zone.floorColor

  return (
    <mesh
      geometry={geom}
      rotation={[-Math.PI / 2, 0, 0]}
      position={[0, slabTopY + 0.002, 0]}
      receiveShadow
    >
      <meshStandardMaterial
        color={color}
        roughness={zone.role === 'bathroom' ? 0.34 : 0.56}
        metalness={0.04}
      />
    </mesh>
  )
}

function FixtureGroup3D({
  fixture,
  slabTopY,
  whitebox,
  isCollidingTarget,
}: {
  fixture: ParsedFixture3D
  slabTopY: number
  whitebox: boolean
  isCollidingTarget: boolean
}) {
  return (
    <group
      position={[fixture.position[0], fixture.position[1] + slabTopY + 0.02, fixture.position[2]]}
      rotation={[0, fixture.rotationY, 0]}
    >
      {fixture.meshes.map((m) => {
        const baseColor = whitebox
          ? '#dbe4ee'
          : isCollidingTarget
            ? '#fca5a5'
            : m.color
        const emissive = isCollidingTarget ? '#dc2626' : '#000000'
        const emissiveIntensity = isCollidingTarget ? 0.28 : 0

        if (m.primitive === 'cylinder') {
          const rad = m.size[0] * 0.5
          return (
            <mesh key={m.key} position={m.position} castShadow receiveShadow>
              <cylinderGeometry args={[rad, rad, m.size[1], 24]} />
              <meshStandardMaterial
                color={baseColor}
                roughness={0.48}
                metalness={0.06}
                emissive={emissive}
                emissiveIntensity={emissiveIntensity}
              />
            </mesh>
          )
        }
        if (m.primitive === 'roundedBox') {
          return (
            <RoundedBox
              key={m.key}
              args={m.size}
              position={m.position}
              radius={Math.min(0.035, Math.min(...m.size) * 0.2)}
              smoothness={3}
              castShadow
              receiveShadow
            >
              <meshStandardMaterial
                color={baseColor}
                roughness={0.45}
                metalness={0.05}
                emissive={emissive}
                emissiveIntensity={emissiveIntensity}
              />
            </RoundedBox>
          )
        }
        return (
          <mesh key={m.key} position={m.position} castShadow receiveShadow>
            <boxGeometry args={m.size} />
            <meshStandardMaterial
              color={baseColor}
              roughness={0.45}
              metalness={0.05}
              emissive={emissive}
              emissiveIntensity={emissiveIntensity}
            />
          </mesh>
        )
      })}
    </group>
  )
}

function DoorLeafAndSector3D({
  door,
  sector,
  slabTopY,
  effectiveWallHeight,
  whitebox,
  showDoorArcs,
}: {
  door: ParsedDoor3D
  sector: DoorSectorDiagnostic
  slabTopY: number
  effectiveWallHeight: number
  whitebox: boolean
  showDoorArcs: boolean
}) {
  const leafHeight = Math.min(door.height, effectiveWallHeight - 0.04)
  const openPreviewAngle = sector.startAngle + (sector.endAngle - sector.startAngle) * 0.62
  const leafDirX = Math.cos(openPreviewAngle)
  const leafDirZ = Math.sin(openPreviewAngle)
  const leafCenterX = sector.hingeX + leafDirX * (sector.nominalRadius * 0.5)
  const leafCenterZ = sector.hingeZ + leafDirZ * (sector.nominalRadius * 0.5)
  const leafRotY = -openPreviewAngle

  const { sectorGeom, arcPoints } = useMemo(() => {
    const segs = 28
    const shape = new THREE.Shape()
    shape.moveTo(0, 0)
    const pts3d: Array<[number, number, number]> = [[sector.hingeX, slabTopY + 0.032, sector.hingeZ]]
    for (let i = 0; i <= segs; i++) {
      const a = sector.startAngle + ((sector.endAngle - sector.startAngle) * i) / segs
      const lx = Math.cos(a) * sector.radius
      const lz = Math.sin(a) * sector.radius
      shape.lineTo(lx, -lz)
      pts3d.push([sector.hingeX + lx, slabTopY + 0.032, sector.hingeZ + lz])
    }
    shape.closePath()
    pts3d.push([sector.hingeX, slabTopY + 0.032, sector.hingeZ])
    return {
      sectorGeom: new THREE.ShapeGeometry(shape),
      arcPoints: pts3d,
    }
  }, [sector.hingeX, sector.hingeZ, sector.radius, sector.startAngle, sector.endAngle, slabTopY])

  useEffect(() => {
    return () => {
      sectorGeom.dispose()
    }
  }, [sectorGeom])

  const arcColor = sector.collides ? '#ef4444' : '#10b981'
  const lineColor = sector.collides ? '#f87171' : '#34d399'

  return (
    <group>
      {leafHeight > 0.25 && (
        <mesh
          position={[leafCenterX, slabTopY + 0.02 + leafHeight * 0.5, leafCenterZ]}
          rotation={[0, leafRotY, 0]}
          castShadow
        >
          <boxGeometry args={[sector.nominalRadius, leafHeight, 0.042]} />
          <meshStandardMaterial
            color={
              sector.collides
                ? '#f87171'
                : whitebox
                  ? '#e2e8f0'
                  : '#d6b68c'
            }
            roughness={0.42}
            emissive={sector.collides ? '#dc2626' : '#000000'}
            emissiveIntensity={sector.collides ? 0.35 : 0}
          />
        </mesh>
      )}

      {showDoorArcs && (
        <group>
          <mesh
            geometry={sectorGeom}
            rotation={[-Math.PI / 2, 0, 0]}
            position={[sector.hingeX, slabTopY + 0.028, sector.hingeZ]}
          >
            <meshBasicMaterial
              color={arcColor}
              transparent
              opacity={sector.collides ? 0.42 : 0.22}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
          <Line points={arcPoints} color={lineColor} lineWidth={sector.collides ? 3 : 2.2} />
        </group>
      )}
    </group>
  )
}

function WindowGlass3D({
  win,
  slabTopY,
  effectiveWallHeight,
}: {
  win: ParsedWindow3D
  slabTopY: number
  effectiveWallHeight: number
}) {
  if (effectiveWallHeight <= win.sillY + 0.08) return null
  const h = Math.min(win.height, effectiveWallHeight - win.sillY)
  if (h <= 0.05) return null
  const cy = slabTopY + win.sillY + h * 0.5

  return (
    <group position={[win.center[0], cy, win.center[1]]} rotation={[0, win.angleY, 0]}>
      <mesh>
        <boxGeometry args={[0.03, h, win.width]} />
        <meshStandardMaterial
          color="#bae6fd"
          transparent
          opacity={0.38}
          roughness={0.12}
          metalness={0.2}
        />
      </mesh>
      <mesh position={[0, -h * 0.5 + 0.015, 0]}>
        <boxGeometry args={[0.16, 0.03, win.width + 0.04]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.5} />
      </mesh>
    </group>
  )
}

function AdaTurningGauge3D({
  circle,
  slabTopY,
}: {
  circle: TurningCircleDiagnostic
  slabTopY: number
}) {
  const actualRadius = Math.max(0.2, circle.diameterM * 0.5)
  const passes = circle.diameterM + 1e-3 >= 1.5
  const color = passes ? '#10b981' : '#ef4444'
  const ringColor = passes ? '#34d399' : '#f87171'

  const { actualRingPts, ticks, ref1500Pts } = useMemo(() => {
    const segs = 48
    const ring: Array<[number, number, number]> = []
    for (let i = 0; i <= segs; i++) {
      const a = (2 * Math.PI * i) / segs
      ring.push([
        circle.centerX + Math.cos(a) * actualRadius,
        slabTopY + 0.036,
        circle.centerZ + Math.sin(a) * actualRadius,
      ])
    }
    const tickSegments: Array<Array<[number, number, number]>> = []
    for (let i = 0; i < 24; i++) {
      const a = (2 * Math.PI * i) / 24
      const rIn = Math.max(0.08, actualRadius - 0.08)
      tickSegments.push([
        [
          circle.centerX + Math.cos(a) * rIn,
          slabTopY + 0.037,
          circle.centerZ + Math.sin(a) * rIn,
        ],
        [
          circle.centerX + Math.cos(a) * actualRadius,
          slabTopY + 0.037,
          circle.centerZ + Math.sin(a) * actualRadius,
        ],
      ])
    }
    const refRing: Array<[number, number, number]> = []
    if (!passes) {
      for (let i = 0; i <= segs; i++) {
        const a = (2 * Math.PI * i) / segs
        refRing.push([
          circle.centerX + Math.cos(a) * 0.75,
          slabTopY + 0.042,
          circle.centerZ + Math.sin(a) * 0.75,
        ])
      }
    }
    return { actualRingPts: ring, ticks: tickSegments, ref1500Pts: refRing }
  }, [circle.centerX, circle.centerZ, actualRadius, passes, slabTopY])

  return (
    <group>
      <mesh position={[circle.centerX, slabTopY + 0.075, circle.centerZ]}>
        <cylinderGeometry args={[actualRadius, actualRadius, 0.11, 40]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={passes ? 0.12 : 0.24}
          depthWrite={false}
        />
      </mesh>
      <Line points={actualRingPts} color={ringColor} lineWidth={passes ? 2.4 : 3} />
      {ticks.map((seg, idx) => (
        <Line key={`tk_${idx}`} points={seg} color={ringColor} lineWidth={1.4} />
      ))}
      {!passes && ref1500Pts.length > 0 && (
        <Line
          points={ref1500Pts}
          color="#fbbf24"
          lineWidth={1.8}
          dashed
          dashSize={0.12}
          gapSize={0.08}
        />
      )}
    </group>
  )
}

function WallGapBeacon3D({
  gap,
  slabTopY,
  effectiveWallHeight,
}: {
  gap: WallGapDiagnostic
  slabTopY: number
  effectiveWallHeight: number
}) {
  const topY = slabTopY + effectiveWallHeight

  return (
    <group>
      <mesh position={[gap.start[0], slabTopY + effectiveWallHeight * 0.5, gap.start[1]]}>
        <cylinderGeometry args={[0.055, 0.055, effectiveWallHeight + 0.16, 14]} />
        <meshBasicMaterial color="#ef4444" />
      </mesh>
      <mesh position={[gap.end[0], slabTopY + effectiveWallHeight * 0.5, gap.end[1]]}>
        <cylinderGeometry args={[0.055, 0.055, effectiveWallHeight + 0.16, 14]} />
        <meshBasicMaterial color="#ef4444" />
      </mesh>
      <Line
        points={[
          [gap.start[0], topY + 0.06, gap.start[1]],
          [gap.end[0], topY + 0.06, gap.end[1]],
        ]}
        color="#f87171"
        lineWidth={3.5}
      />
      <Line
        points={[
          [gap.start[0], slabTopY + 0.08, gap.start[1]],
          [gap.end[0], slabTopY + 0.08, gap.end[1]],
        ]}
        color="#ef4444"
        lineWidth={3}
      />
    </group>
  )
}

export function SpatialBenchCanvas3D({
  scene,
  report,
  lang,
  viewStyle,
  cameraPreset,
  presetTrigger,
  showDoorArcs,
  showAdaCircles,
  showAreaLabels,
}: SpatialBenchCanvas3DProps) {
  const badgeElsRef = useRef<Map<string, HTMLDivElement>>(new Map())

  const whitebox = viewStyle === 'pascal_whitebox'
  const effectiveWallHeight =
    viewStyle === 'full_height'
      ? scene.wallHeight
      : viewStyle === 'pascal_whitebox'
        ? 1.55
        : 1.38

  const slabTopY = scene.slabThickness
  const [minX, minZ, maxX, maxZ] = scene.lotBounds
  const centerX = (minX + maxX) * 0.5
  const centerZ = (minZ + maxZ) * 0.5

  const wallBoxes = useMemo(
    () => buildWallSolidBoxes3D(scene.walls, effectiveWallHeight),
    [scene.walls, effectiveWallHeight]
  )

  const collidingFixtureNames = useMemo(() => {
    const names = new Set<string>()
    for (const d of report.doorSectors) {
      if (d.collides && d.collidingFixtureName) names.add(d.collidingFixtureName)
    }
    return names
  }, [report.doorSectors])

  const doorSectorById = useMemo(() => {
    const map = new Map<string, DoorSectorDiagnostic>()
    for (const s of report.doorSectors) map.set(s.doorId, s)
    return map
  }, [report.doorSectors])

  const areaByRoomId = useMemo(() => {
    const map = new Map<string, RoomAreaDiagnostic>()
    for (const a of report.roomAreas) map.set(a.roomId, a)
    return map
  }, [report.roomAreas])

  const displayCircles = useMemo(() => {
    return report.turningCircles.filter(
      (c) => c.role === 'bathroom' || !c.passesAda1500mm || c.requiresAda1500mm
    )
  }, [report.turningCircles])

  const worldBadges = useMemo<WorldOverlayBadge[]>(() => {
    const list: WorldOverlayBadge[] = []

    if (showDoorArcs) {
      for (const sec of report.doorSectors) {
        if (!sec.collides) continue
        const midAngle = (sec.startAngle + sec.endAngle) * 0.5
        const lx = sec.hingeX + Math.cos(midAngle) * (sec.radius * 0.65)
        const lz = sec.hingeZ + Math.sin(midAngle) * (sec.radius * 0.65)
        list.push({
          id: `door_${sec.doorId}`,
          worldPos: [lx, slabTopY + effectiveWallHeight + 0.18, lz],
          text:
            lang === 'zh'
              ? `90° 门碰洁具 -${sec.overlapCm.toFixed(1)} cm`
              : `90° DOOR CLASH -${sec.overlapCm.toFixed(1)} cm`,
          tone: 'crimson',
          priority: 10,
        })
      }
    }

    report.wallGaps.forEach((gap, idx) => {
      const mx = (gap.start[0] + gap.end[0]) * 0.5
      const mz = (gap.start[1] + gap.end[1]) * 0.5
      list.push({
        id: `gap_${idx}`,
        worldPos: [mx, slabTopY + effectiveWallHeight + 0.35, mz],
        text:
          lang === 'zh'
            ? `R1 外墙悬空缺口 ${gap.gapLengthM.toFixed(2)}m`
            : `R1 OPEN WALL GAP ${gap.gapLengthM.toFixed(2)}m`,
        tone: 'crimson',
        priority: 11,
      })
    })

    if (showAdaCircles) {
      for (const c of displayCircles) {
        if (c.role !== 'bathroom' && c.passesAda1500mm) continue
        const passes = c.diameterM + 1e-3 >= 1.5
        list.push({
          id: `ada_${c.roomId}`,
          worldPos: [c.centerX, slabTopY + 0.25, c.centerZ],
          text: passes
            ? `ADA Ø${c.diameterM.toFixed(2)}m ≥ 1.50m`
            : lang === 'zh'
              ? `轮椅受阻 Ø${c.diameterM.toFixed(2)}m < 1.50m`
              : `ADA PINCH Ø${c.diameterM.toFixed(2)}m < 1.50m`,
          tone: passes ? 'emerald' : 'crimson',
          priority: passes ? 5 : 9,
        })
      }
    }

    if (showAreaLabels) {
      for (const zone of scene.zones) {
        const areaDiag = areaByRoomId.get(zone.id)
        if (!areaDiag) continue
        const [cx, cz] = polygonCentroid(zone.innerPolygon)
        const shortName = zone.name.split('(')[0].trim().slice(0, 16)
        list.push({
          id: `area_${zone.id}`,
          worldPos: [cx, slabTopY + effectiveWallHeight + 0.26, cz],
          text:
            lang === 'zh'
              ? `${shortName} · 净 ${areaDiag.netAreaSqm.toFixed(2)}m² (轴 ${areaDiag.centerlineAreaSqm.toFixed(1)})`
              : `${shortName} · Net ${areaDiag.netAreaSqm.toFixed(2)}m² (Gross ${areaDiag.centerlineAreaSqm.toFixed(1)})`,
          tone: areaDiag.passes ? 'slate' : 'amber',
          priority: areaDiag.passes ? 2 : 7,
        })
      }
    }

    return list
  }, [
    areaByRoomId,
    displayCircles,
    effectiveWallHeight,
    lang,
    report.doorSectors,
    report.wallGaps,
    scene.zones,
    showAdaCircles,
    showAreaLabels,
    showDoorArcs,
    slabTopY,
  ])

  return (
    <div className="relative h-full w-full overflow-hidden">
      <Canvas
        shadows
        dpr={[1, 2]}
        gl={{ antialias: true, preserveDrawingBuffer: true }}
        camera={{ position: [-8.6, 8.2, -9.8], fov: 40, near: 0.1, far: 120 }}
        className="h-full w-full"
      >
        <color attach="background" args={[whitebox ? '#0f172a' : '#080e1a']} />
        <fog attach="fog" args={[whitebox ? '#0f172a' : '#080e1a', 26, 56]} />

        <ambientLight intensity={whitebox ? 0.88 : 0.72} />
        <directionalLight
          position={[-9, 15, -10]}
          intensity={1.45}
          castShadow
          shadow-mapSize-width={2048}
          shadow-mapSize-height={2048}
          shadow-camera-near={1}
          shadow-camera-far={42}
          shadow-camera-left={-12}
          shadow-camera-right={12}
          shadow-camera-top={12}
          shadow-camera-bottom={-12}
        />
        <directionalLight position={[11, 10, 9]} intensity={0.55} color="#e0f2fe" />

        <CameraRig preset={cameraPreset} trigger={presetTrigger} scene={scene} />
        <ScreenBadgeProjector badges={worldBadges} badgeElsRef={badgeElsRef} />

        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} receiveShadow>
          <planeGeometry args={[68, 68]} />
          <meshStandardMaterial color="#0b1220" roughness={0.86} metalness={0.06} />
        </mesh>
        <gridHelper args={[34, 34, '#1e293b', '#111827']} position={[0, 0.001, 0]} />

        <mesh position={[centerX, slabTopY * 0.5, centerZ]} receiveShadow castShadow>
          <boxGeometry args={[scene.widthM + 0.24, slabTopY, scene.depthM + 0.24]} />
          <meshStandardMaterial
            color={whitebox ? '#94a3b8' : '#e2e8f0'}
            roughness={0.72}
            metalness={0.05}
          />
        </mesh>

        {scene.zones.map((zone) => (
          <ZoneFloorPlate key={zone.id} zone={zone} slabTopY={slabTopY} whitebox={whitebox} />
        ))}

        {wallBoxes.map((wb) => (
          <mesh
            key={wb.key}
            position={[wb.centerX, slabTopY + wb.centerY, wb.centerZ]}
            rotation={[0, wb.angleY, 0]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[wb.thickness, wb.height, wb.length]} />
            <meshStandardMaterial
              color={whitebox ? '#e2e8f0' : wb.isExterior ? '#f8fafc' : '#eef2f6'}
              roughness={0.65}
              metalness={0.03}
            />
          </mesh>
        ))}

        {scene.windows.map((win) => (
          <WindowGlass3D
            key={win.id}
            win={win}
            slabTopY={slabTopY}
            effectiveWallHeight={effectiveWallHeight}
          />
        ))}

        {scene.fixtures.map((fix) => (
          <FixtureGroup3D
            key={fix.id}
            fixture={fix}
            slabTopY={slabTopY}
            whitebox={whitebox}
            isCollidingTarget={collidingFixtureNames.has(fix.name)}
          />
        ))}

        {scene.doors.map((door) => {
          const sec = doorSectorById.get(door.id)
          if (!sec) return null
          return (
            <DoorLeafAndSector3D
              key={door.id}
              door={door}
              sector={sec}
              slabTopY={slabTopY}
              effectiveWallHeight={effectiveWallHeight}
              whitebox={whitebox}
              showDoorArcs={showDoorArcs}
            />
          )
        })}

        {showAdaCircles &&
          displayCircles.map((c) => (
            <AdaTurningGauge3D key={c.roomId} circle={c} slabTopY={slabTopY} />
          ))}

        {report.wallGaps.map((gap, idx) => (
          <WallGapBeacon3D
            key={`gap_${idx}`}
            gap={gap}
            slabTopY={slabTopY}
            effectiveWallHeight={effectiveWallHeight}
          />
        ))}
      </Canvas>

      <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
        {worldBadges.map((b) => (
          <div
            key={b.id}
            ref={(el) => {
              if (el) badgeElsRef.current.set(b.id, el)
              else badgeElsRef.current.delete(b.id)
            }}
            style={{ opacity: 0 }}
            className={`absolute top-0 left-0 select-none rounded-md px-2 py-0.5 font-mono text-[11px] shadow-lg ring-1 whitespace-nowrap transition-opacity duration-100 ${BADGE_TONE_CLASSES[b.tone]}`}
          >
            {b.text}
          </div>
        ))}
      </div>
    </div>
  )
}
