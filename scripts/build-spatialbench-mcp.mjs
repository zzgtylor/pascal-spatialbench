import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const OUT_DIR = path.join(ROOT, 'public', 'data')

function createMcpClient() {
  const proc = spawn('npx', ['-y', '@pascal-app/cli', 'mcp', 'connect'], {
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  let nextId = 1
  let buffer = ''
  const pending = new Map()

  proc.stdout.on('data', (chunk) => {
    buffer += chunk.toString('utf8')
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      if (!line.trim()) continue
      let msg
      try {
        msg = JSON.parse(line)
      } catch {
        continue
      }
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id)
        pending.delete(msg.id)
        if (msg.error) reject(new Error(JSON.stringify(msg.error)))
        else resolve(msg.result)
      }
    }
  })

  function request(method, params = {}) {
    const id = nextId++
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject })
      proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
  }

  function notify(method, params = {}) {
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n')
  }

  async function callTool(name, args = {}) {
    const res = await request('tools/call', { name, arguments: args })
    const textBlock = res?.content?.find((c) => c.type === 'text')
    let parsed = res?.structuredContent ?? null
    if (!parsed && textBlock?.text) {
      try {
        parsed = JSON.parse(textBlock.text)
      } catch {
        parsed = { rawText: textBlock.text }
      }
    }
    if (res?.isError) {
      throw new Error(`MCP tool ${name} failed: ${textBlock?.text ?? JSON.stringify(res)}`)
    }
    return parsed
  }

  return {
    async init() {
      await request('initialize', {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'pascal-spatialbench-mcp-builder', version: '1.0.0' },
      })
      notify('notifications/initialized')
    },
    callTool,
    close() {
      proc.kill()
    },
  }
}

const vanityAndToiletDesign = {
  version: 1,
  name: 'SpatialBench Bathroom Vanity & WC Fixture Pair',
  description: 'Calibrated 0.90m x 0.52m vanity cabinet and 0.42m x 0.65m WC fixture for 90-degree door-swing clearance auditing.',
  classification: {
    category: 'furniture',
    functionTags: ['storage'],
    tags: ['spatialbench', 'vanity', 'wc'],
  },
  parameters: [
    { id: 'v_w', label: 'Vanity Width', default: 0.9, min: 0.6, max: 1.2, step: 0.05, unit: 'm', axis: 'x' },
  ],
  slots: [
    { id: 'porcelain', label: 'Sanitary Porcelain', color: '#f8fafc' },
    { id: 'oak_cab', label: 'Vanity Cabinet', color: '#a17c54' },
  ],
  parts: [
    {
      id: 'fixtures',
      label: 'Vanity & Toilet',
      count: 1,
      shapes: [
        { id: 'vanity_base', primitive: 'box', slot: 'oak_cab', size: ['v_w', 0.56, 0.52], position: [0, 0.48, 0] },
        { id: 'vanity_sink', primitive: 'box', slot: 'porcelain', size: ['v_w', 0.08, 0.54], position: [0, 0.8, 0] },
        { id: 'wc_tank', primitive: 'box', slot: 'porcelain', size: [0.4, 0.76, 0.2], position: [0.78, 0.38, -0.18] },
        { id: 'wc_bowl', primitive: 'roundedBox', slot: 'porcelain', size: [0.4, 0.42, 0.52], position: [0.78, 0.21, 0.1] },
      ],
    },
  ],
  constraints: [],
}

const doubleBedFixtureDesign = {
  version: 1,
  name: 'SpatialBench Calibrated 1.60m x 2.05m Queen Bed',
  description: 'Calibrated queen bed bounding volume for net-area and 0.70m walkway clearance auditing.',
  classification: {
    category: 'furniture',
    functionTags: ['sleeping'],
    tags: ['spatialbench', 'bed'],
  },
  parameters: [
    { id: 'b_w', label: 'Bed Width', default: 1.6, min: 1.2, max: 2.0, step: 0.05, unit: 'm', axis: 'x' },
  ],
  slots: [
    { id: 'frame', label: 'Walnut Frame', color: '#8c6239' },
    { id: 'mattress', label: 'Linen Mattress', color: '#f1f5f9' },
  ],
  parts: [
    {
      id: 'bed',
      label: 'Queen Bed',
      count: 1,
      shapes: [
        { id: 'bed_frame', primitive: 'box', slot: 'frame', size: ['b_w', 0.28, 2.05], position: [0, 0.14, 0] },
        { id: 'bed_head', primitive: 'box', slot: 'frame', size: ['b_w', 0.88, 0.08], position: [0, 0.44, 0.99] },
        { id: 'bed_mat', primitive: 'roundedBox', slot: 'mattress', size: [1.5, 0.22, 1.92], position: [0, 0.39, -0.02] },
      ],
    },
  ],
  constraints: [],
}

const livingLoungeFixtureDesign = {
  version: 1,
  name: 'SpatialBench Living Sofa & Table Cluster',
  description: 'Living room sofa and table cluster for corridor and turning-circle verification.',
  classification: {
    category: 'furniture',
    functionTags: ['seating'],
    tags: ['spatialbench', 'sofa'],
  },
  parameters: [
    { id: 's_w', label: 'Sofa Width', default: 2.2, min: 1.5, max: 2.8, step: 0.1, unit: 'm', axis: 'x' },
  ],
  slots: [
    { id: 'fabric', label: 'Slate Fabric', color: '#cbd5e1' },
    { id: 'oak', label: 'Oak Table', color: '#b48a5a' },
  ],
  parts: [
    {
      id: 'lounge',
      label: 'Sofa & Table',
      count: 1,
      shapes: [
        { id: 'sofa_seat', primitive: 'roundedBox', slot: 'fabric', size: ['s_w', 0.42, 0.88], position: [0, 0.21, 0] },
        { id: 'sofa_back', primitive: 'box', slot: 'fabric', size: ['s_w', 0.4, 0.2], position: [0, 0.6, 0.34] },
        { id: 'table_top', primitive: 'cylinder', slot: 'oak', size: [0.76, 0.36, 0.76], position: [0, 0.18, -0.98] },
      ],
    },
  ],
  constraints: [],
}

const SPECIMENS = [
  {
    key: 'specimen-fail-door-clash',
    title: 'LLM Failure #1 · 90-Deg Bathroom Door Slices Through Vanity (-56.6cm Overlap)',
    rooms: [
      {
        name: 'Living & Dining Hall',
        polygon: [[-5.0, -4.0], [5.0, -4.0], [5.0, 0.0], [-5.0, 0.0]],
        windows: [{ wallIndex: 0, t: 0.5, width: 3.8, height: 1.8, sillHeight: 0.6, style: 'horizontal-bands' }],
        doors: [{ wallIndex: 0, t: 0.84, width: 0.96, height: 2.1 }],
      },
      {
        name: 'Master Bedroom',
        polygon: [[-5.0, 0.0], [-0.5, 0.0], [-0.5, 4.0], [-5.0, 4.0]],
        windows: [{ wallIndex: 2, t: 0.5, width: 2.2, height: 1.5, sillHeight: 0.8, style: 'horizontal-bands' }],
        doors: [{ wallIndex: 0, t: 0.78, width: 0.86, height: 2.1 }],
      },
      {
        name: 'Bathroom (Door Collision)',
        polygon: [[-0.5, 0.0], [1.5, 0.0], [1.5, 4.0], [-0.5, 4.0]],
        windows: [{ wallIndex: 2, t: 0.5, width: 0.9, height: 1.0, sillHeight: 1.2, style: 'horizontal-bands' }],
        doors: [{ wallIndex: 0, t: 0.45, width: 0.86, height: 2.1 }],
      },
      {
        name: 'Second Bedroom',
        polygon: [[1.5, 0.0], [5.0, 0.0], [5.0, 4.0], [1.5, 4.0]],
        windows: [{ wallIndex: 2, t: 0.5, width: 1.8, height: 1.5, sillHeight: 0.8, style: 'horizontal-bands' }],
        doors: [{ wallIndex: 0, t: 0.25, width: 0.86, height: 2.1 }],
      },
    ],
    items: [
      { design: livingLoungeFixtureDesign, pos: [-2.2, 0, -1.3], rot: Math.PI, name: 'Living Sofa' },
      { design: doubleBedFixtureDesign, pos: [-2.7, 0, 2.7], rot: Math.PI, name: 'Master Bed' },
      { design: vanityAndToiletDesign, pos: [0.15, 0, 0.68], rot: 0, name: 'Colliding Vanity & WC' },
      { design: doubleBedFixtureDesign, pos: [3.25, 0, 2.7], rot: Math.PI, name: 'Second Bed' },
    ],
  },
  {
    key: 'specimen-fail-ada-pinch',
    title: 'LLM Failure #2 · 1.50m Wheelchair Turning Circle Blocked & Landlocked Dark Bath',
    rooms: [
      {
        name: 'Living Room',
        polygon: [[-4.8, -4.0], [4.8, -4.0], [4.8, -0.2], [-4.8, -0.2]],
        windows: [{ wallIndex: 0, t: 0.45, width: 3.6, height: 1.8, sillHeight: 0.6, style: 'horizontal-bands' }],
        doors: [{ wallIndex: 0, t: 0.85, width: 0.96, height: 2.1 }],
      },
      {
        name: 'Accessible Master Bedroom',
        polygon: [[-4.8, -0.2], [-0.4, -0.2], [-0.4, 4.0], [-4.8, 4.0]],
        windows: [{ wallIndex: 2, t: 0.5, width: 2.2, height: 1.5, sillHeight: 0.8, style: 'horizontal-bands' }],
        doors: [{ wallIndex: 0, t: 0.78, width: 0.92, height: 2.1 }],
      },
      {
        name: 'Cramped Interior Dark Bath (1.21m Clear < 1.50m ADA)',
        polygon: [[-0.4, -0.2], [0.95, -0.2], [0.95, 2.4], [-0.4, 2.4]],
        windows: [],
        doors: [{ wallIndex: 0, t: 0.5, width: 0.72, height: 2.1 }],
      },
      {
        name: 'North Bedroom Wrapping Bath',
        polygon: [[0.95, -0.2], [4.8, -0.2], [4.8, 4.0], [-0.4, 4.0], [-0.4, 2.4], [0.95, 2.4]],
        windows: [{ wallIndex: 2, t: 0.5, width: 2.0, height: 1.5, sillHeight: 0.8, style: 'horizontal-bands' }],
        doors: [{ wallIndex: 0, t: 0.25, width: 0.86, height: 2.1 }],
      },
    ],
    items: [
      { design: livingLoungeFixtureDesign, pos: [-2.0, 0, -1.5], rot: Math.PI, name: 'Living Sofa' },
      { design: doubleBedFixtureDesign, pos: [-2.6, 0, 2.7], rot: Math.PI, name: 'Master Bed' },
      { design: vanityAndToiletDesign, pos: [0.1, 0, 1.4], rot: 0, name: 'Pinched Bath Vanity' },
      { design: doubleBedFixtureDesign, pos: [2.9, 0, 2.7], rot: Math.PI, name: 'North Bed' },
    ],
  },
  {
    key: 'specimen-gold-repaired',
    title: 'pascal-spatial-lint Repaired Gold Standard · 6/6 Physical & ADA Rules Passed',
    rooms: [
      {
        name: 'South Accessible Living & Dining',
        polygon: [[-5.4, -4.2], [5.4, -4.2], [5.4, 0.0], [-5.4, 0.0]],
        windows: [{ wallIndex: 0, t: 0.45, width: 4.2, height: 1.85, sillHeight: 0.55, style: 'horizontal-bands' }],
        doors: [{ wallIndex: 0, t: 0.86, width: 1.0, height: 2.15 }],
      },
      {
        name: 'Master Bedroom (Net 18.2 sqm)',
        polygon: [[-5.4, 0.0], [-0.8, 0.0], [-0.8, 4.2], [-5.4, 4.2]],
        windows: [{ wallIndex: 2, t: 0.5, width: 2.4, height: 1.5, sillHeight: 0.8, style: 'horizontal-bands' }],
        doors: [{ wallIndex: 0, t: 0.76, width: 0.94, height: 2.1 }],
      },
      {
        name: 'ADA Compliant Ventilated Bathroom (2.3m x 4.2m)',
        polygon: [[-0.8, 0.0], [1.6, 0.0], [1.6, 4.2], [-0.8, 4.2]],
        windows: [{ wallIndex: 2, t: 0.5, width: 1.0, height: 1.0, sillHeight: 1.2, style: 'horizontal-bands' }],
        doors: [{ wallIndex: 0, t: 0.45, width: 0.94, height: 2.1 }],
      },
      {
        name: 'Second Bedroom (Net 14.8 sqm)',
        polygon: [[1.6, 0.0], [5.4, 0.0], [5.4, 4.2], [1.6, 4.2]],
        windows: [{ wallIndex: 2, t: 0.5, width: 2.0, height: 1.5, sillHeight: 0.8, style: 'horizontal-bands' }],
        doors: [{ wallIndex: 0, t: 0.25, width: 0.92, height: 2.1 }],
      },
    ],
    items: [
      { design: livingLoungeFixtureDesign, pos: [-2.4, 0, -1.4], rot: Math.PI, name: 'Living Sofa' },
      { design: doubleBedFixtureDesign, pos: [-3.1, 0, 2.85], rot: Math.PI, name: 'Master Bed' },
      { design: vanityAndToiletDesign, pos: [0.08, 0, 3.25], rot: Math.PI, name: 'Cleared North Vanity & WC' },
      { design: doubleBedFixtureDesign, pos: [3.5, 0, 2.85], rot: Math.PI, name: 'Second Bed' },
    ],
  },
]

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true })
  spawnSync('npx', ['-y', '@pascal-app/cli', 'stop'], { stdio: 'ignore' })
  const client = createMcpClient()
  let totalCalls = 0
  const manifests = []

  async function run(name, args = {}) {
    totalCalls += 1
    return client.callTool(name, args)
  }

  try {
    await client.init()
    await run('create_project', { name: 'SpatialBench LLM Spatial Evaluation & 3D Lint Specimens' })

    for (const sp of SPECIMENS) {
      await run('clear_scene', { reason: `Build ${sp.title}` })
      const lvls = await run('list_levels', {})
      const level1Id = lvls.levels[0].id
      await run('apply_patch', {
        patches: [{ op: 'update', id: level1Id, data: { name: `L1 · ${sp.title}`, height: 2.85 } }],
      })

      await run('design_brief', {
        source: 'open',
        axes: {
          action: { kind: 'open', design: `Construct SpatialBench 3D specimen: ${sp.title}` },
          size: { kind: 'open', design: 'Single-level residential benchmark test floorplan' },
          form: {
            kind: 'open',
            design: 'Orthogonal residential test layout for geometric and accessibility rule auditing',
            massing: { plan: 'rectangle', volumes: 1, heights: 'one' },
          },
          facade: {
            kind: 'open',
            design: 'Clean architectural plaster cutaway walls with calibrated door and window openings',
            treatment: { cladding: ['render'], bands: ['base'], elements: ['curtain-wall'], rhythm: 'regular' },
          },
          pieces: { kind: 'open', design: 'Calibrated bathroom vanity and WC, queen beds, and living sofa set' },
          openings: { kind: 'open', design: 'Calibrated 90-degree swing doors and exterior ventilation windows' },
          style: { kind: 'open', design: 'Architectural scale-model diagnostic cutaway aesthetic' },
          materials: { kind: 'open', design: 'Warm oak floor slabs, matte white cutaway walls, porcelain fixtures' },
          dressing: { kind: 'open', design: 'Exact fixture coordinates exposing door-arc collisions and ADA turning clearance' },
        },
        vision: `Calibrated SpatialBench 3D architectural specimen (${sp.title}) for evaluating LLM spatial reasoning and physical building-code compliance.`,
        beyond: {
          textiles: ['Clean architectural bedding and sofa upholstery'],
          light: ['Even studio architectural model lighting'],
          windows: ['Exterior daylight and wet-room ventilation windows'],
          walls: ['14cm to 16cm cutaway residential partition walls'],
          floor: ['Natural timber and tile zone plates'],
          plants: { none: 'Diagnostic architectural model' },
          objects: ['Calibrated vanity and WC', 'Queen bed'],
          smallFurniture: ['Living sofa and round table'],
        },
        rooms: sp.rooms.map((r) => ({
          name: r.name,
          use: 'living',
          distinct: r.name,
          finishes: { floor: 'Timber slab', walls: 'Matte plaster', tiled: false, skirting: false },
          pieces: ['Queen bed', 'Living sofa'],
        })),
      })

      for (const design of [vanityAndToiletDesign, doubleBedFixtureDesign, livingLoungeFixtureDesign]) {
        const v = await run('validate_design', { design })
        if (!v?.valid) throw new Error(`Invalid design ${design.name}`)
      }

      for (const r of sp.rooms) {
        const created = await run('create_room', {
          levelId: level1Id,
          name: r.name,
          outdoor: false,
          wallThickness: 0.14,
          polygon: r.polygon,
          windows: r.windows,
          doors: r.doors,
        })
        const zid = created?.zoneId ?? created?.id
        if (zid) {
          await run('set_zone_intent', {
            zoneId: zid,
            patch: {
              floor: {
                finish: {
                  preset: 'wood',
                  properties: { color: '#cbb292', roughness: 0.48, metalness: 0.02 },
                },
              },
            },
          })
        }
      }

      for (const item of sp.items) {
        await run('place_design', {
          design: item.design,
          hostId: level1Id,
          position: item.pos,
          rotation: item.rot,
          name: item.name,
        })
      }

      const exported = await run('export_json', {})
      const rawJson =
        typeof exported?.json === 'string'
          ? exported.json
          : JSON.stringify(exported?.scene ?? exported, null, 2)
      const parsed = JSON.parse(rawJson)
      const nodeCount = Object.keys(parsed?.nodes ?? {}).length
      const file = `${sp.key}.json`
      fs.writeFileSync(path.join(OUT_DIR, file), rawJson, 'utf8')
      manifests.push({ key: sp.key, title: sp.title, file, nodeCount })
      console.log(`[MCP · SPATIALBENCH] Exported ${file} (${nodeCount} nodes)`)
    }

    fs.writeFileSync(
      path.join(OUT_DIR, 'spatialbench-mcp-manifest.json'),
      JSON.stringify(
        {
          projectId: 'pascal-spatialbench',
          generator: '@pascal-app/cli v1.1.6 MCP stdio JSON-RPC 2.0',
          generatedAtIso: new Date().toISOString(),
          totalToolCalls: totalCalls,
          specimens: manifests,
        },
        null,
        2
      ),
      'utf8'
    )
    console.log(`[MCP · SPATIALBENCH] Built all 3D specimens in ${totalCalls} MCP calls`)
  } finally {
    client.close()
    spawnSync('npx', ['-y', '@pascal-app/cli', 'stop'], { stdio: 'ignore' })
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
