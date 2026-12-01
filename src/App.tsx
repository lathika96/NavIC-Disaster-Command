import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import { DownloadBar } from './components/DownloadBar.tsx';
import { EdgeTelemetryView } from './components/EdgeTelemetryView.tsx';
import type { CalibrationConfig, MissionResult, ScenarioId } from './engine/types.ts';

const GeospatialMapView = lazy(() =>
  import('./components/GeospatialMapView.tsx').then((m) => ({ default: m.GeospatialMapView }))
);
const AccuracyReportView = lazy(() =>
  import('./components/AccuracyReportView.tsx').then((m) => ({ default: m.AccuracyReportView }))
);
const AgentDispatchView = lazy(() =>
  import('./components/AgentDispatchView.tsx').then((m) => ({ default: m.AgentDispatchView }))
);
const PythonModulesModal = lazy(() =>
  import('./components/PythonModulesModal.tsx').then((m) => ({ default: m.PythonModulesModal }))
);

type ViewTab = 'edge' | 'map' | 'accuracy' | 'dispatch';

const DEFAULT_CONFIG: CalibrationConfig = {
  scenario_id: 'adyar_monsoon_flood',
  pitch_bias_deg: 0.0,
  roll_bias_deg: 0.0,
  dem_bias_m: 0.0,
  navic_jitter_m: 1.8,
  flood_expansion_factor: 1.0,
};

export default function App() {
  const [activeTab, setActiveTab] = useState<ViewTab>('edge');
  const [config, setConfig] = useState<CalibrationConfig>(DEFAULT_CONFIG);
  const [mission, setMission] = useState<MissionResult | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [running, setRunning] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [pythonModalOpen, setPythonModalOpen] = useState<boolean>(false);

  const fetchInitialMission = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/mission');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: MissionResult = await res.json();
      setMission(data);
      setConfig(data.calibration);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load mission pipeline');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchInitialMission();
  }, [fetchInitialMission]);

  const executePipeline = useCallback(async (nextConfig: CalibrationConfig) => {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch('/api/mission/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextConfig),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: MissionResult = await res.json();
      setMission(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Mission execution failed');
    } finally {
      setRunning(false);
    }
  }, []);

  // Dynamically re-run backend pipeline whenever calibration sliders change (debounced 220ms)
  useEffect(() => {
    if (!mission) return;
    const isSame =
      mission.calibration.scenario_id === config.scenario_id &&
      mission.calibration.pitch_bias_deg === config.pitch_bias_deg &&
      mission.calibration.roll_bias_deg === config.roll_bias_deg &&
      mission.calibration.dem_bias_m === config.dem_bias_m &&
      mission.calibration.navic_jitter_m === config.navic_jitter_m &&
      mission.calibration.flood_expansion_factor === config.flood_expansion_factor;
    if (isSame) return;

    const timer = window.setTimeout(() => {
      executePipeline(config);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [config, mission, executePipeline]);

  const handleScenarioChange = (scenario_id: ScenarioId) => {
    const next = { ...config, scenario_id };
    setConfig(next);
    executePipeline(next);
  };

  const handleReset = () => {
    const next = { ...DEFAULT_CONFIG, scenario_id: config.scenario_id };
    setConfig(next);
    executePipeline(next);
  };

  const blockedRoads =
    mission?.road_segments.filter((r) => r.status !== 'passable').length ?? 0;
  const strandedPersons =
    mission?.detections.filter((d) => d.object_class === 'person').length ?? 0;
  const exportQuery = new URLSearchParams({
    scenario_id: config.scenario_id,
    pitch_bias_deg: String(config.pitch_bias_deg),
    roll_bias_deg: String(config.roll_bias_deg),
    dem_bias_m: String(config.dem_bias_m),
    navic_jitter_m: String(config.navic_jitter_m),
    flood_expansion_factor: String(config.flood_expansion_factor),
  }).toString();

  const hazardSliderLabel =
    config.scenario_id === 'bhuj_seismic_debris'
      ? 'Seismic / Rubble Extent'
      : config.scenario_id === 'godavari_cyclone_surge'
      ? 'Surge & Windfall Extent'
      : 'Flood Inundation Extent';

  const scenarioTelemetryContext =
    config.scenario_id === 'bhuj_seismic_debris'
      ? 'Seismic Collapse · SAR Coherence'
      : config.scenario_id === 'godavari_cyclone_surge'
      ? 'Storm Surge · INCOIS + SAR'
      : 'Riverine Flood · RISAT SAR + MNDWI';

  return (
    <div className="min-h-screen bg-[#07090E] text-slate-100 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="border-b border-slate-800 bg-[#07090E] px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-4 sm:gap-6">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('edge');
          }}
          className="focus-visible:outline-2 focus-visible:outline-cyan-400 rounded min-w-0"
        >
          <span className="block text-sm sm:text-base font-display font-bold tracking-tight text-slate-100 leading-snug">
            NavIC Disaster Command
          </span>
          <span className="block text-[11px] sm:text-xs font-medium text-cyan-400/90 leading-snug mt-0.5">
            Agentic AI Disaster Assessment &amp; Emergency Response System (ISRO DMSP · NavIC L1/L5/S · NDEM)
          </span>
        </a>

        <nav
          aria-label="Primary Operational Views"
          className="flex items-center gap-4 sm:gap-6 overflow-x-auto text-xs sm:text-sm font-medium"
        >
          {(
            [
              ['edge', 'Edge & Telemetry'],
              ['map', 'Geospatial Map'],
              ['accuracy', 'Accuracy Report'],
              ['dispatch', 'Agent Dispatch'],
            ] as [ViewTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-current={activeTab === id ? 'page' : undefined}
              onClick={() => setActiveTab(id)}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-cyan-400 ${
                activeTab === id
                  ? 'border-cyan-400 text-slate-100'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={() => setPythonModalOpen(true)}
            className="px-3.5 sm:px-4 py-2 text-xs font-medium bg-cyan-500 text-slate-950 rounded-md hover:bg-cyan-400 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-cyan-400"
          >
            Python Code
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex-1 flex flex-col lg:flex-row max-w-[1600px] w-full mx-auto">
        {/* Left Control & Calibration Column */}
        <aside className="w-full lg:w-80 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-800 bg-[#0B0F18] p-5 space-y-6">
          <div>
            <h1 className="text-sm font-semibold text-slate-100 text-balance">
              {mission?.summary.scenario_title ?? 'Loading Disaster Scenario...'}
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              {mission
                ? `${mission.summary.region_name} · ${mission.summary.center_lat.toFixed(
                    4
                  )}°N, ${mission.summary.center_lon.toFixed(4)}°E`
                : 'Initializing multimodal layers'}
            </p>
          </div>

          {/* Scenario Preset Selector */}
          <div className="space-y-2 border-t border-slate-800 pt-4">
            <label htmlFor="scenario-select" className="block text-xs font-medium text-slate-300">
              Disaster Mission Scenario
            </label>
            <select
              id="scenario-select"
              value={config.scenario_id}
              onChange={(e) => handleScenarioChange(e.target.value as ScenarioId)}
              className="w-full bg-[#07090E] border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
            >
              <option value="adyar_monsoon_flood">Adyar Riverine Flood (Chennai)</option>
              <option value="godavari_cyclone_surge">Godavari Cyclone Surge (Delta)</option>
              <option value="bhuj_seismic_debris">Bhuj Seismic Collapse (Urban)</option>
            </select>
          </div>

          {/* Photogrammetric & Hazard Calibration Controls */}
          <div className="space-y-4 border-t border-slate-800 pt-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-300">
                Sensor &amp; Hazard Calibration
              </span>
              <button
                type="button"
                onClick={handleReset}
                className="flex items-center gap-1 text-xs text-slate-400 hover:text-cyan-400"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <label htmlFor="slider-flood-extent" className="text-slate-400">
                  {hazardSliderLabel}
                </label>
                <span className="font-mono text-slate-200">
                  {config.flood_expansion_factor.toFixed(2)}×
                </span>
              </div>
              <input
                id="slider-flood-extent"
                type="range"
                min={0.6}
                max={1.45}
                step={0.05}
                value={config.flood_expansion_factor}
                onChange={(e) =>
                  setConfig((c) => ({ ...c, flood_expansion_factor: Number(e.target.value) }))
                }
                className="w-full accent-cyan-500"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <label htmlFor="slider-pitch-bias" className="text-slate-400">
                  Gimbal Pitch Bias
                </label>
                <span className="font-mono text-slate-200">
                  {config.pitch_bias_deg.toFixed(1)}°
                </span>
              </div>
              <input
                id="slider-pitch-bias"
                type="range"
                min={-6}
                max={6}
                step={0.5}
                value={config.pitch_bias_deg}
                onChange={(e) =>
                  setConfig((c) => ({ ...c, pitch_bias_deg: Number(e.target.value) }))
                }
                className="w-full accent-cyan-500"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <label htmlFor="slider-dem-bias" className="text-slate-400">
                  DEM Elevation Bias
                </label>
                <span className="font-mono text-slate-200">{config.dem_bias_m.toFixed(1)} m</span>
              </div>
              <input
                id="slider-dem-bias"
                type="range"
                min={-15}
                max={15}
                step={1}
                value={config.dem_bias_m}
                onChange={(e) =>
                  setConfig((c) => ({ ...c, dem_bias_m: Number(e.target.value) }))
                }
                className="w-full accent-cyan-500"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <label htmlFor="slider-navic-jitter" className="text-slate-400">
                  NavIC SPS / Pixel Jitter
                </label>
                <span className="font-mono text-slate-200">
                  {config.navic_jitter_m.toFixed(1)} m
                </span>
              </div>
              <input
                id="slider-navic-jitter"
                type="range"
                min={0.5}
                max={6.5}
                step={0.5}
                value={config.navic_jitter_m}
                onChange={(e) =>
                  setConfig((c) => ({ ...c, navic_jitter_m: Number(e.target.value) }))
                }
                className="w-full accent-cyan-500"
              />
            </div>

            <button
              type="button"
              disabled={running}
              onClick={() => executePipeline(config)}
              className="w-full py-2 px-4 bg-slate-100 text-slate-950 font-semibold text-xs rounded-md hover:bg-white disabled:opacity-50 transition-colors"
            >
              {running ? 'Recomputing Pipeline...' : 'Run Assessment Pipeline'}
            </button>
          </div>

          {/* Live Mission Metrics Summary */}
          {mission && (
            <div className="space-y-3 border-t border-slate-800 pt-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-400 font-medium">NavIC Telemetry Summary</span>
                <span className="font-mono text-cyan-400">
                  {mission.summary.positioning_system} · {mission.summary.signal_bands}
                </span>
              </div>
              <div className="bg-[#07090E] border border-slate-800 rounded px-2.5 py-2 space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-400">Hazard Mode</span>
                  <span className="font-mono text-slate-200">{scenarioTelemetryContext}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Service Mode</span>
                  <span className="font-mono text-slate-200">
                    {mission.summary.positioning_system} {mission.summary.service_mode}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Data Source</span>
                  <span className="font-mono text-amber-300">
                    {mission.summary.telemetry_source === 'synthetic_benchmark'
                      ? 'Synthetic Benchmark'
                      : 'Live Telemetry'}
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-[#07090E] border border-slate-800 rounded p-2.5">
                  <div className="text-slate-400">Georef MPE</div>
                  <div
                    className={`font-mono text-sm font-semibold mt-0.5 ${
                      mission.accuracy_metrics.compliant ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {mission.accuracy_metrics.mean_positional_error_m.toFixed(2)} m
                  </div>
                </div>
                <div className="bg-[#07090E] border border-slate-800 rounded p-2.5">
                  <div className="text-slate-400">Blocked Roads</div>
                  <div className="font-mono text-sm font-semibold text-rose-400 mt-0.5">
                    {blockedRoads} / {mission.road_segments.length}
                  </div>
                </div>
                <div className="bg-[#07090E] border border-slate-800 rounded p-2.5">
                  <div className="text-slate-400">Stranded Persons</div>
                  <div className="font-mono text-sm font-semibold text-amber-300 mt-0.5">
                    {strandedPersons}
                  </div>
                </div>
                <div className="bg-[#07090E] border border-slate-800 rounded p-2.5">
                  <div className="text-slate-400">Dispatch Orders</div>
                  <div className="font-mono text-sm font-semibold text-cyan-400 mt-0.5">
                    {mission.dispatch_manifest.length}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Direct GeoJSON / CSV Exports */}
          <div className="space-y-2 border-t border-slate-800 pt-4">
            <div className="text-xs font-medium text-slate-300">NavIC Georeferenced Exports</div>
            <div className="grid grid-cols-2 gap-2">
              <a
                href={`/api/mission/export/geojson?${exportQuery}`}
                download="detections.geojson"
                className="flex items-center justify-center gap-1.5 py-2 px-2 bg-[#07090E] border border-slate-700 hover:border-cyan-500/60 rounded text-xs text-slate-200 transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-cyan-400" />
                GeoJSON
              </a>
              <a
                href={`/api/mission/export/csv?${exportQuery}`}
                download="detections.csv"
                className="flex items-center justify-center gap-1.5 py-2 px-2 bg-[#07090E] border border-slate-700 hover:border-cyan-500/60 rounded text-xs text-slate-200 transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-cyan-400" />
                CSV
              </a>
            </div>
          </div>
        </aside>

        {/* Main Operational Viewport */}
        <main className="flex-1 min-w-0 p-4 sm:p-6">
          <DownloadBar
            calibration={config}
            scenarioTitle={
              mission?.summary.scenario_title ?? 'Severe Urban Riverine Flood — Adyar Sector'
            }
            regionName={
              mission?.summary.region_name ?? 'Chennai Peri-Urban River Basin (NDEM Sector 04)'
            }
          />

          {error && (
            <div className="mb-4 bg-rose-500/10 border border-rose-500/40 text-rose-200 rounded-md px-4 py-3 text-xs">
              Pipeline Error: {error}
            </div>
          )}

          {loading || !mission ? (
            <div className="bg-[#0E141F] border border-slate-800 rounded-lg p-8 text-center text-sm text-slate-400">
              Executing multimodal georeferencing, spatial routing, and 5-agent assessment...
            </div>
          ) : (
            <Suspense
              fallback={
                <div className="bg-[#0E141F] border border-slate-800 rounded-lg p-8 text-center text-sm text-slate-400">
                  Loading operational module...
                </div>
              }
            >
              {activeTab === 'edge' && <EdgeTelemetryView mission={mission} />}
              {activeTab === 'map' && <GeospatialMapView mission={mission} />}
              {activeTab === 'accuracy' && <AccuracyReportView mission={mission} />}
              {activeTab === 'dispatch' && <AgentDispatchView mission={mission} />}
            </Suspense>
          )}
        </main>
      </div>

      {pythonModalOpen && (
        <Suspense fallback={null}>
          <PythonModulesModal open={pythonModalOpen} onClose={() => setPythonModalOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}
