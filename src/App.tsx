import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ChangeEvent, DragEvent } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Eye,
  FileJson,
  Globe,
  Layers,
  ListChecks,
  Mail,
  MessageCircle,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Upload,
  X,
} from 'lucide-react'
import { SpatialBenchCanvas3D } from './components/SpatialBenchCanvas3D'
import { RULE_LABELS, SPECIMEN_CATALOG, UI_TEXT, readInitialLang } from './domain/i18n'
import {
  autoRepairCustomPascalScene,
  computeRepairDeltas,
  lintPascalScene,
  parsePascalScene3D,
  synthesizeNetAreaTheftScene,
  synthesizeOpenWallGapScene,
} from './domain/spatialLintEngine'
import type {
  BenchmarkResultsPayload,
  CameraPresetId,
  Lang,
  RenderViewStyle,
  RepairDeltaItem,
  RuleId,
  SpatialBenchTasksPayload,
  SpecimenKey,
} from './domain/types'

const RULE_ORDER: RuleId[] = [
  'R1_WALL_CLOSURE',
  'R2_NET_USABLE_AREA',
  'R3_DOOR_SWING_90_ARC',
  'R4_ADA_1500MM_TURNING',
  'R5_WALKWAY_CLEARANCE',
  'R6_WET_VENTILATION',
]

function ruleHeatClass(pct: number): string {
  if (pct >= 99.5) return 'bg-emerald-500/20 text-emerald-300 ring-emerald-500/40'
  if (pct >= 65) return 'bg-amber-500/20 text-amber-200 ring-amber-500/40'
  return 'bg-rose-500/20 text-rose-300 ring-rose-500/40'
}

export default function App() {
  const [lang, setLang] = useState<Lang>(() => readInitialLang())
  const t = UI_TEXT[lang]

  const [rawSpecimens, setRawSpecimens] = useState<Record<string, Record<string, unknown>>>({})
  const [benchmarkData, setBenchmarkData] = useState<BenchmarkResultsPayload | null>(null)
  const [tasksData, setTasksData] = useState<SpatialBenchTasksPayload | null>(null)
  const [loadingError, setLoadingError] = useState<string | null>(null)

  const [activeKey, setActiveKey] = useState<SpecimenKey>('specimen-fail-door-clash')
  const [preRepairKey, setPreRepairKey] = useState<SpecimenKey | null>(null)
  const [preRepairCustomRaw, setPreRepairCustomRaw] = useState<Record<string, unknown> | null>(null)
  const [repairDeltas, setRepairDeltas] = useState<RepairDeltaItem[]>([])

  const [customRawScene, setCustomRawScene] = useState<Record<string, unknown> | null>(null)
  const [uploadModalOpen, setUploadModalOpen] = useState(false)
  const [jsonDraft, setJsonDraft] = useState('')
  const [jsonParseErr, setJsonParseErr] = useState<string | null>(null)

  const [tasksModalOpen, setTasksModalOpen] = useState(false)
  const [tierFilter, setTierFilter] = useState<string>('ALL')
  const [liveOnlyFilter, setLiveOnlyFilter] = useState(false)
  const [showFailureSnapshots, setShowFailureSnapshots] = useState(false)

  const [viewStyle, setViewStyle] = useState<RenderViewStyle>('cutaway_model')
  const [cameraPreset, setCameraPreset] = useState<CameraPresetId>('iso_cutaway')
  const [presetTrigger, setPresetTrigger] = useState(1)
  const [showDoorArcs, setShowDoorArcs] = useState(true)
  const [showAdaCircles, setShowAdaCircles] = useState(true)
  const [showAreaLabels, setShowAreaLabels] = useState(false)

  const [splitCurtainOpen, setSplitCurtainOpen] = useState(false)
  const [splitPercent, setSplitPercent] = useState(52)

  const toggleLanguage = useCallback(() => {
    setLang((prev) => {
      const next: Lang = prev === 'zh' ? 'en' : 'zh'
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href)
        url.searchParams.set('lang', next)
        window.history.replaceState({}, '', url.toString())
      }
      return next
    })
  }, [])

  useEffect(() => {
    let cancelled = false
    async function loadAll() {
      try {
        const [clashRes, pinchRes, goldRes, benchRes, tasksRes] = await Promise.all([
          fetch('./data/specimen-fail-door-clash.json'),
          fetch('./data/specimen-fail-ada-pinch.json'),
          fetch('./data/specimen-gold-repaired.json'),
          fetch('./data/benchmark-results.json'),
          fetch('./data/spatialbench-100-tasks.json'),
        ])
        if (!clashRes.ok || !pinchRes.ok || !goldRes.ok) {
          throw new Error('Failed to load Pascal MCP 3D specimen JSON files')
        }
        const [clashJson, pinchJson, goldJson] = (await Promise.all([
          clashRes.json(),
          pinchRes.json(),
          goldRes.json(),
        ])) as Array<Record<string, unknown>>

        const areaTheftJson = synthesizeNetAreaTheftScene(clashJson)
        const openGapJson = synthesizeOpenWallGapScene(goldJson)

        const benchJson = benchRes.ok
          ? ((await benchRes.json()) as BenchmarkResultsPayload)
          : null
        const tasksJson = tasksRes.ok
          ? ((await tasksRes.json()) as SpatialBenchTasksPayload)
          : null

        if (cancelled) return
        setRawSpecimens({
          'specimen-fail-door-clash': clashJson,
          'specimen-fail-ada-pinch': pinchJson,
          'specimen-fail-net-area-theft': areaTheftJson,
          'specimen-fail-open-wall-gap': openGapJson,
          'specimen-gold-repaired': goldJson,
        })
        setBenchmarkData(benchJson)
        setTasksData(tasksJson)
      } catch (err) {
        if (!cancelled) {
          setLoadingError(err instanceof Error ? err.message : String(err))
        }
      }
    }
    void loadAll()
    return () => {
      cancelled = true
    }
  }, [])

  const activeRawScene = useMemo(() => {
    if (activeKey === 'custom-user-scene' && customRawScene) {
      return customRawScene
    }
    return rawSpecimens[activeKey] ?? null
  }, [activeKey, customRawScene, rawSpecimens])

  const parsedScene = useMemo(() => {
    if (!activeRawScene) return null
    return parsePascalScene3D(activeRawScene)
  }, [activeRawScene])

  const lintReport = useMemo(() => {
    if (!parsedScene) return null
    return lintPascalScene(parsedScene)
  }, [parsedScene])

  const handleSelectSpecimen = useCallback((key: SpecimenKey) => {
    setActiveKey(key)
    setPreRepairKey(null)
    setPreRepairCustomRaw(null)
    setRepairDeltas([])
    setPresetTrigger((n) => n + 1)
  }, [])

  const handleAutoRepair = useCallback(() => {
    if (!lintReport || lintReport.overallPassed) return
    if (activeKey === 'custom-user-scene' && customRawScene) {
      const repairedRaw = autoRepairCustomPascalScene(customRawScene)
      const afterRep = lintPascalScene(repairedRaw)
      setPreRepairCustomRaw(customRawScene)
      setCustomRawScene(repairedRaw)
      setRepairDeltas(computeRepairDeltas(lintReport, afterRep))
      setPresetTrigger((n) => n + 1)
      return
    }
    const goldRaw = rawSpecimens['specimen-gold-repaired']
    if (!goldRaw) return
    const goldRep = lintPascalScene(goldRaw)
    setPreRepairKey(activeKey)
    setActiveKey('specimen-gold-repaired')
    setRepairDeltas(computeRepairDeltas(lintReport, goldRep))
    setPresetTrigger((n) => n + 1)
  }, [activeKey, customRawScene, lintReport, rawSpecimens])

  const handleRevertRepair = useCallback(() => {
    if (activeKey === 'custom-user-scene' && preRepairCustomRaw) {
      setCustomRawScene(preRepairCustomRaw)
      setPreRepairCustomRaw(null)
      setRepairDeltas([])
      setPresetTrigger((n) => n + 1)
      return
    }
    if (preRepairKey) {
      setActiveKey(preRepairKey)
      setPreRepairKey(null)
      setRepairDeltas([])
      setPresetTrigger((n) => n + 1)
    }
  }, [activeKey, preRepairCustomRaw, preRepairKey])

  const ingestJsonText = useCallback((text: string) => {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>
      if (!parsed || typeof parsed !== 'object' || !('nodes' in parsed)) {
        setJsonParseErr('JSON must contain a top-level "nodes" map from Pascal MCP scene.json')
        return
      }
      setJsonParseErr(null)
      setCustomRawScene(parsed)
      setActiveKey('custom-user-scene')
      setPreRepairKey(null)
      setPreRepairCustomRaw(null)
      setRepairDeltas([])
      setUploadModalOpen(false)
      setPresetTrigger((n) => n + 1)
    } catch (err) {
      setJsonParseErr(err instanceof Error ? err.message : 'Invalid JSON syntax')
    }
  }, [])

  const handleFileInput = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      if (!file) return
      const reader = new FileReader()
      reader.onload = () => {
        const txt = typeof reader.result === 'string' ? reader.result : ''
        setJsonDraft(txt)
        ingestJsonText(txt)
      }
      reader.readAsText(file)
    },
    [ingestJsonText]
  )

  const handleDropJson = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault()
      const file = e.dataTransfer.files?.[0]
      if (!file) return
      const reader = new FileReader()
      reader.onload = () => {
        const txt = typeof reader.result === 'string' ? reader.result : ''
        setJsonDraft(txt)
        ingestJsonText(txt)
      }
      reader.readAsText(file)
    },
    [ingestJsonText]
  )

  const filteredTasks = useMemo(() => {
    const list = tasksData?.tasks ?? []
    return list.filter((item) => {
      if (tierFilter !== 'ALL' && item.tierId !== tierFilter) return false
      if (liveOnlyFilter && !item.inLiveSample20) return false
      return true
    })
  }, [liveOnlyFilter, tasksData, tierFilter])

  const triggerPreset = useCallback((preset: CameraPresetId) => {
    setCameraPreset(preset)
    setPresetTrigger((n) => n + 1)
  }, [])

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/95 px-3 py-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500 font-mono text-xs font-black text-slate-950 shadow-sm">
            SB
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-bold tracking-tight text-slate-50">
              {t.appTitle}
            </h1>
            <p className="truncate text-[11px] text-slate-400">{t.appSubtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/80 px-2 py-1 text-[11px]">
            <span className="text-slate-500">{t.contactAuthor}:</span>
            <a
              href="https://x.com/ZzgTylor"
              target="_blank"
              rel="noreferrer"
              className="font-mono font-semibold text-sky-400 hover:text-sky-300 hover:underline"
            >
              @ZzgTylor
            </a>
            <span className="text-slate-700">|</span>
            <a
              href="mailto:fiee973939@gmail.com"
              className="inline-flex items-center gap-1 font-mono text-slate-300 hover:text-emerald-300 hover:underline"
            >
              <Mail className="h-3 w-3 text-emerald-400" />
              fiee973939@gmail.com
            </a>
            <span className="text-slate-700">|</span>
            <a
              href="https://wa.me/14484426128"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono text-emerald-400 hover:text-emerald-300 hover:underline"
            >
              <MessageCircle className="h-3 w-3" />
              +1 (448) 442-6128
            </a>
          </div>

          <button
            type="button"
            onClick={() => setTasksModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/90 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:border-emerald-500/60 hover:bg-slate-800"
          >
            <ListChecks className="h-3.5 w-3.5 text-emerald-400" />
            {t.explore100Btn}
          </button>

          <button
            type="button"
            onClick={() => {
              if (!jsonDraft && rawSpecimens['specimen-fail-door-clash']) {
                setJsonDraft(JSON.stringify(rawSpecimens['specimen-fail-door-clash'], null, 2))
              }
              setUploadModalOpen(true)
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
          >
            <Upload className="h-3.5 w-3.5 text-emerald-300" />
            {t.uploadJsonBtn}
          </button>

          <a
            href="https://github.com/zzgtylor/pascal-spatialbench"
            target="_blank"
            rel="noreferrer"
            data-testid="github-repo-link"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/90 px-2.5 py-1 font-mono text-xs font-semibold text-slate-200 hover:border-emerald-400 hover:text-emerald-300"
          >
            GitHub
          </a>

          <button
            type="button"
            onClick={toggleLanguage}
            data-testid="lang-toggle-btn"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 font-mono text-xs font-bold text-sky-300 hover:border-sky-400"
          >
            <Globe className="h-3.5 w-3.5" />
            {t.langSwitchLabel}
          </button>
        </div>
      </header>

      {loadingError && (
        <div className="bg-rose-950 px-4 py-2 text-xs text-rose-200">{loadingError}</div>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside className="flex w-[390px] shrink-0 flex-col gap-3 overflow-y-auto border-r border-slate-800 bg-slate-900/60 p-3">
          <section className="rounded-xl border border-slate-800 bg-slate-950/90 p-3">
            <div className="mb-2 flex items-start justify-between gap-2">
              <div>
                <h2 className="text-xs font-bold text-slate-100">{t.leaderboardTitle}</h2>
                <p className="text-[10px] text-slate-400">{t.leaderboardMeta}</p>
              </div>
              {benchmarkData && (
                <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300 ring-1 ring-slate-700">
                  {benchmarkData.hostEnvironment.cpu}
                </span>
              )}
            </div>

            <div className="space-y-2">
              {(benchmarkData?.leaderboardSystems ?? []).map((sys) => {
                const isGuardrail = sys.category === 'neuro_symbolic'
                return (
                  <div
                    key={sys.systemId}
                    className={`rounded-lg border p-2 transition-colors ${
                      isGuardrail
                        ? 'border-emerald-500/50 bg-emerald-950/20'
                        : 'border-slate-800 bg-slate-900/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[11px] font-semibold text-slate-100">
                        {lang === 'zh' ? sys.labelZh : sys.labelEn}
                      </span>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-xs font-black ${
                          sys.overallPassPct >= 90
                            ? 'bg-emerald-500 text-slate-950'
                            : sys.overallPassPct >= 50
                              ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
                              : 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40'
                        }`}
                      >
                        {sys.overallPassPct.toFixed(1)}%
                      </span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-400 font-mono">
                      <span>
                        n={sys.sampleSize} ({sys.overallPassedCount}/{sys.sampleSize})
                        {sys.fullSuite100
                          ? ` · n=100: ${sys.fullSuite100.overallPassPct.toFixed(0)}%`
                          : ''}
                      </span>
                      <span>
                        p50 {sys.p50LatencyMs >= 100 ? `${(sys.p50LatencyMs / 1000).toFixed(2)}s` : `${sys.p50LatencyMs.toFixed(1)}ms`}
                      </span>
                    </div>

                    <div className="mt-1.5 grid grid-cols-6 gap-1">
                      {RULE_ORDER.map((rk) => {
                        const pct = sys.perRulePassPct[rk] ?? 0
                        return (
                          <div
                            key={rk}
                            className={`rounded px-1 py-0.5 text-center font-mono text-[9px] ring-1 ${ruleHeatClass(pct)}`}
                            title={`${RULE_LABELS[rk].code}: ${pct}%`}
                          >
                            <div className="font-bold">{RULE_LABELS[rk].code}</div>
                            <div>{Math.round(pct)}%</div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>

            {benchmarkData && (
              <div className="mt-2">
                <button
                  type="button"
                  onClick={() => setShowFailureSnapshots((v) => !v)}
                  className="w-full rounded-md border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-slate-700 hover:text-white"
                >
                  {showFailureSnapshots ? t.hideSnapshotsBtn : t.showSnapshotsBtn}
                </button>
                {showFailureSnapshots && (
                  <div className="mt-2 max-h-44 space-y-1.5 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950 p-2 text-[10px]">
                    {benchmarkData.leaderboardSystems
                      .filter((s) => s.failureSnapshots.length > 0)
                      .flatMap((s) =>
                        s.failureSnapshots.slice(0, 2).map((snap) => (
                          <div
                            key={`${s.systemId}_${snap.taskId}`}
                            className="rounded border border-slate-800/80 bg-slate-900/60 p-1.5"
                          >
                            <div className="flex items-center justify-between font-mono text-[10px]">
                              <span className="font-bold text-rose-300">
                                {s.modelTag} · {snap.taskId}
                              </span>
                              <span className="text-slate-400">
                                {Math.round(snap.latencyMs)}ms · {snap.roomCountEmitted} rooms
                              </span>
                            </div>
                            <div className="mt-0.5 text-slate-300">
                              {snap.violations[0] ?? snap.failedRules.join(', ')}
                            </div>
                          </div>
                        ))
                      )}
                  </div>
                )}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-800 bg-slate-950/90 p-3">
            <h2 className="mb-2 text-xs font-bold text-slate-100">{t.specimensTitle}</h2>
            <div className="space-y-1.5">
              {SPECIMEN_CATALOG.map((item) => {
                const selected = activeKey === item.key
                return (
                  <button
                    key={item.key}
                    type="button"
                    data-testid={`specimen-btn-${item.key}`}
                    onClick={() => handleSelectSpecimen(item.key)}
                    className={`w-full rounded-lg border p-2.5 text-left transition-all ${
                      selected
                        ? item.isGold
                          ? 'border-emerald-400 bg-emerald-950/35 shadow-sm'
                          : 'border-rose-400 bg-rose-950/30 shadow-sm'
                        : 'border-slate-800 bg-slate-900/65 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                          item.isGold
                            ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                            : 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40'
                        }`}
                      >
                        {item.badgeCode}
                      </span>
                      {item.failedRulesPreview.length > 0 && (
                        <div className="flex gap-1">
                          {item.failedRulesPreview.map((rid) => (
                            <span
                              key={rid}
                              className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[9px] text-rose-300"
                            >
                              {RULE_LABELS[rid].code}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="mt-1 text-xs font-bold text-slate-100">
                      {lang === 'zh' ? item.titleZh : item.titleEn}
                    </div>
                    <div className="mt-0.5 text-[11px] leading-snug text-slate-400">
                      {lang === 'zh' ? item.subtitleZh : item.subtitleEn}
                    </div>
                  </button>
                )
              })}

              {customRawScene && (
                <button
                  type="button"
                  onClick={() => handleSelectSpecimen('custom-user-scene')}
                  className={`w-full rounded-lg border p-2.5 text-left ${
                    activeKey === 'custom-user-scene'
                      ? 'border-sky-400 bg-sky-950/35'
                      : 'border-slate-800 bg-slate-900/65'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                      CUSTOM JSON
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-bold text-slate-100">
                    {t.customSpecimenTitle}
                  </div>
                </button>
              )}
            </div>
          </section>
        </aside>

        <main className="relative flex min-w-0 flex-1 flex-col bg-slate-950">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/80 px-3 py-1.5 text-xs">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  ['iso_cutaway', t.camIso],
                  ['top_plan', t.camTop],
                  ['bath_focus', t.camBath],
                  ['bedroom_walkway', t.camBed],
                ] as Array<[CameraPresetId, string]>
              ).map(([pid, label]) => (
                <button
                  key={pid}
                  type="button"
                  onClick={() => triggerPreset(pid)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium ${
                    cameraPreset === pid
                      ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/50'
                      : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Compass className="h-3 w-3" />
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  ['cutaway_model', t.viewCutaway],
                  ['full_height', t.viewFullWall],
                  ['pascal_whitebox', t.viewWhitebox],
                ] as Array<[RenderViewStyle, string]>
              ).map(([sid, label]) => (
                <button
                  key={sid}
                  type="button"
                  onClick={() => setViewStyle(sid)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium ${
                    viewStyle === sid
                      ? 'bg-indigo-500/25 text-indigo-200 ring-1 ring-indigo-400/50'
                      : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Layers className="h-3 w-3" />
                  {label}
                </button>
              ))}

              <button
                type="button"
                onClick={() => setSplitCurtainOpen((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                  splitCurtainOpen
                    ? 'bg-amber-500 text-slate-950'
                    : 'border border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                }`}
              >
                <SlidersHorizontal className="h-3 w-3" />
                {splitCurtainOpen ? t.exitSplitBtn : t.splitCurtainBtn}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-950/90 px-3 py-1 text-[11px]">
            <div className="truncate font-mono text-slate-400">
              {parsedScene
                ? `${parsedScene.levelName} · ${parsedScene.widthM}m × ${parsedScene.depthM}m · ${parsedScene.nodeCount} nodes`
                : ''}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowDoorArcs((v) => !v)}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] ${
                  showDoorArcs
                    ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                <Eye className="h-3 w-3" />
                {t.layerDoorArc}
              </button>
              <button
                type="button"
                onClick={() => setShowAdaCircles((v) => !v)}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] ${
                  showAdaCircles
                    ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                <Eye className="h-3 w-3" />
                {t.layerAdaCircle}
              </button>
              <button
                type="button"
                onClick={() => setShowAreaLabels((v) => !v)}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] ${
                  showAreaLabels
                    ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                <Eye className="h-3 w-3" />
                {t.layerAreaTag}
              </button>
            </div>
          </div>

          <div className="relative min-h-0 flex-1 overflow-hidden">
            {parsedScene && lintReport && (
              <SpatialBenchCanvas3D
                scene={parsedScene}
                report={lintReport}
                lang={lang}
                viewStyle={viewStyle}
                cameraPreset={cameraPreset}
                presetTrigger={presetTrigger}
                showDoorArcs={showDoorArcs}
                showAdaCircles={showAdaCircles}
                showAreaLabels={showAreaLabels}
              />
            )}

            {splitCurtainOpen && (
              <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
                <div
                  className="absolute inset-0 overflow-hidden"
                  style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
                >
                  <img
                    src="./renders/spatialbench-hero.jpg"
                    alt="SpatialBench Studio Scale Model"
                    className="h-full w-full object-cover"
                  />
                </div>
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.9)]"
                  style={{ left: `${splitPercent}%` }}
                />
                <div className="pointer-events-auto absolute top-3 left-3 rounded-md bg-slate-950/90 px-2.5 py-1 text-[11px] font-semibold text-amber-200 ring-1 ring-amber-400/50">
                  {t.splitLeftTag}
                </div>
                <div className="pointer-events-auto absolute top-3 right-3 rounded-md bg-slate-950/90 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 ring-1 ring-emerald-400/50">
                  {t.splitRightTag}
                </div>
                <div className="pointer-events-auto absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full border border-slate-700 bg-slate-950/90 px-4 py-1.5 shadow-xl">
                  <input
                    type="range"
                    min={8}
                    max={92}
                    value={splitPercent}
                    onChange={(e) => setSplitPercent(Number(e.target.value))}
                    className="w-56 accent-amber-400"
                  />
                </div>
              </div>
            )}
          </div>

          {lintReport && (
            <div className="shrink-0 border-t border-slate-800 bg-slate-900/95 px-4 py-2.5">
              {!lintReport.overallPassed ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs text-rose-200">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
                    <span className="font-semibold">
                      {lintReport.passedRuleCount}/6 {t.rulesPassedUnit}
                    </span>
                    <span className="hidden text-slate-400 sm:inline">
                      ·{' '}
                      {Object.values(lintReport.rules)
                        .find((r) => !r.passed)
                        ?.violations[0]?.slice(0, 72)}
                    </span>
                  </div>
                  <button
                    type="button"
                    data-testid="auto-repair-btn"
                    onClick={handleAutoRepair}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-black text-slate-950 shadow-lg shadow-emerald-500/20 hover:bg-emerald-400"
                  >
                    <Sparkles className="h-4 w-4" />
                    {t.autoRepairBtn}
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-emerald-300">
                      <ShieldCheck className="h-4 w-4 text-emerald-400" />
                      <span>{t.alreadyGoldBadge}</span>
                    </div>
                    {(preRepairKey || preRepairCustomRaw) && (
                      <button
                        type="button"
                        onClick={handleRevertRepair}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {t.restoreFailBtn}
                      </button>
                    )}
                  </div>

                  {repairDeltas.length > 0 && (
                    <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/25 p-2 text-[11px]">
                      <div className="mb-1 font-bold text-emerald-200">{t.repairLogTitle}</div>
                      <div className="grid gap-1 sm:grid-cols-2">
                        {repairDeltas.map((d) => (
                          <div
                            key={d.ruleId}
                            className="rounded bg-slate-950/70 px-2 py-1 font-mono text-[10px]"
                          >
                            <span className="font-bold text-emerald-400">
                              {RULE_LABELS[d.ruleId].code}:
                            </span>{' '}
                            <span className="text-rose-300 line-through">
                              {lang === 'zh' ? d.beforeZh : d.beforeEn}
                            </span>{' '}
                            <span className="text-emerald-300">
                              {'->'} {lang === 'zh' ? d.afterZh : d.afterEn}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </main>

        <aside className="flex w-[375px] shrink-0 flex-col gap-3 overflow-y-auto border-l border-slate-800 bg-slate-900/60 p-3">
          {lintReport && (
            <section className="rounded-xl border border-slate-800 bg-slate-950/90 p-3">
              <div className="mb-2.5 flex items-center justify-between">
                <h2 className="text-xs font-bold text-slate-100">{t.scorecardTitle}</h2>
                <span
                  data-testid="scorecard-badge"
                  className={`rounded-md px-2 py-0.5 font-mono text-xs font-black ${
                    lintReport.overallPassed
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/50'
                  }`}
                >
                  {lintReport.passedRuleCount}/6 {t.rulesPassedUnit}
                </span>
              </div>

              <div className="space-y-2">
                {RULE_ORDER.map((rid) => {
                  const entry = lintReport.rules[rid]
                  const meta = RULE_LABELS[rid]
                  return (
                    <div
                      key={rid}
                      data-testid={`rule-card-${rid}`}
                      className={`rounded-lg border p-2 ${
                        entry.passed
                          ? 'border-slate-800 bg-slate-900/60'
                          : 'border-rose-500/50 bg-rose-950/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {entry.passed ? (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                          ) : (
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                          )}
                          <span className="truncate text-[11px] font-bold text-slate-100">
                            {lang === 'zh' ? meta.titleZh : meta.titleEn}
                          </span>
                        </div>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                            entry.passed
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-rose-500/25 text-rose-200'
                          }`}
                        >
                          {entry.passed ? 'PASS' : 'FAIL'}
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-[10px] text-slate-300">
                        {lang === 'zh' ? entry.metricSummaryZh : entry.metricSummaryEn}
                      </div>
                      {!entry.passed && entry.violations.length > 0 && (
                        <div className="mt-1 rounded bg-rose-950/70 px-1.5 py-1 font-mono text-[10px] text-rose-200">
                          {entry.violations[0]}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </section>
          )}

          {lintReport && (
            <section className="rounded-xl border border-slate-800 bg-slate-950/90 p-3">
              <h2 className="mb-2 text-xs font-bold text-slate-100">{t.areaTableTitle}</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-[10px]">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="pb-1 font-semibold">{t.colRoom}</th>
                      <th className="pb-1 text-right font-semibold">{t.colCenterline}</th>
                      <th className="pb-1 text-right font-semibold">{t.colNetArea}</th>
                      <th className="pb-1 text-right font-semibold">{t.colWallLoss}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {lintReport.roomAreas.map((rm) => (
                      <tr key={rm.roomId}>
                        <td className="py-1 pr-2 font-sans text-[11px] text-slate-200">
                          {rm.name.split('(')[0].trim().slice(0, 18)}
                        </td>
                        <td className="py-1 text-right text-slate-400">
                          {rm.centerlineAreaSqm.toFixed(2)}
                        </td>
                        <td
                          className={`py-1 text-right font-bold ${
                            rm.passes ? 'text-emerald-300' : 'text-rose-300'
                          }`}
                        >
                          {rm.netAreaSqm.toFixed(2)}
                        </td>
                        <td className="py-1 text-right text-amber-300">
                          -{rm.wallLossSqm.toFixed(2)} ({rm.wallLossPct.toFixed(1)}%)
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDropJson}
            className="rounded-xl border border-dashed border-emerald-500/40 bg-emerald-950/15 p-3"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-200">
              <FileJson className="h-4 w-4 text-emerald-400" />
              <span>{t.dropzoneCtaTitle}</span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{t.dropzoneCtaDesc}</p>
            <button
              type="button"
              onClick={() => setUploadModalOpen(true)}
              className="mt-2 w-full rounded-lg border border-emerald-500/40 bg-emerald-500/20 py-1.5 text-xs font-bold text-emerald-200 hover:bg-emerald-500/30"
            >
              {t.openLinterModalBtn}
            </button>
          </section>
        </aside>
      </div>

      {uploadModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xs">
          <div className="flex max-h-[86vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
              <h3 className="text-sm font-bold text-slate-100">{t.modalUploadTitle}</h3>
              <button
                type="button"
                onClick={() => setUploadModalOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              <p className="text-xs text-slate-300">{t.modalUploadHint}</p>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700">
                  <Upload className="h-3.5 w-3.5 text-emerald-400" />
                  <span>{t.loadFileBtn}</span>
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={handleFileInput}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    if (rawSpecimens['specimen-fail-door-clash']) {
                      setJsonDraft(
                        JSON.stringify(rawSpecimens['specimen-fail-door-clash'], null, 2)
                      )
                    }
                  }}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700"
                >
                  {t.loadSampleFailBtn}
                </button>
              </div>
              <textarea
                value={jsonDraft}
                onChange={(e) => setJsonDraft(e.target.value)}
                rows={13}
                spellCheck={false}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-emerald-200 focus:border-emerald-500 focus:outline-none"
                placeholder='{"nodes": { ... }}'
              />
              {jsonParseErr && (
                <div className="rounded-lg bg-rose-950/90 px-3 py-2 font-mono text-xs text-rose-200 ring-1 ring-rose-500/50">
                  {jsonParseErr}
                </div>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-slate-800 px-4 py-3">
              <button
                type="button"
                onClick={() => setUploadModalOpen(false)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
              >
                {t.closeBtn}
              </button>
              <button
                type="button"
                onClick={() => ingestJsonText(jsonDraft)}
                className="rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                {t.runCustomLintBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {tasksModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xs">
          <div className="flex max-h-[88vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
              <h3 className="text-sm font-bold text-slate-100">{t.tasksModalTitle}</h3>
              <button
                type="button"
                data-testid="close-tasks-icon-btn"
                aria-label="Close"
                onClick={() => setTasksModalOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/60 px-4 py-2 text-xs">
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setTierFilter('ALL')}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                    tierFilter === 'ALL'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {t.allTiersFilter}
                </button>
                {[
                  'T1_STUDIO_COMPACT',
                  'T2_ONE_BED_URBAN',
                  'T3_TWO_BED_FAMILY',
                  'T4_ADA_ACCESSIBLE',
                  'T5_HIGH_DENSITY_CORE',
                ].map((tid, idx) => (
                  <button
                    key={tid}
                    type="button"
                    onClick={() => setTierFilter(tid)}
                    className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-semibold ${
                      tierFilter === tid
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    T{idx + 1} (20)
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setLiveOnlyFilter((v) => !v)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                  liveOnlyFilter
                    ? 'bg-sky-500 text-slate-950'
                    : 'border border-sky-500/40 bg-sky-500/10 text-sky-300'
                }`}
              >
                {t.liveSampleOnlyFilter}
              </button>
            </div>

            <div className="flex-1 space-y-2 overflow-y-auto p-4">
              {filteredTasks.map((task) => (
                <div
                  key={task.id}
                  className="rounded-xl border border-slate-800 bg-slate-950/90 p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-slate-800 px-2 py-0.5 font-mono font-bold text-emerald-300">
                        {task.id}
                      </span>
                      <span className="font-semibold text-slate-200">
                        {lang === 'zh' ? task.tierNameZh : task.tierNameEn}
                      </span>
                      {task.inLiveSample20 && (
                        <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300 ring-1 ring-sky-500/40">
                          {t.liveSampleBadge}
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-[11px] text-slate-400">
                      {t.lotLabel}: {task.lotWidthM}m × {task.lotDepthM}m · {t.walkwayLabel}:{' '}
                      {task.minWalkwayWidthM}m · {t.shaftLabel}: ({task.wetCoreShaft[0]},{' '}
                      {task.wetCoreShaft[1]})
                    </div>
                  </div>
                  <p className="mt-1.5 leading-relaxed text-slate-300">
                    {lang === 'zh' ? task.promptZh : task.promptEn}
                  </p>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end border-t border-slate-800 px-4 py-2.5">
              <button
                type="button"
                data-testid="close-tasks-modal-btn"
                onClick={() => setTasksModalOpen(false)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              >
                {t.closeBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
