import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Code2, ExternalLink, Search, ShieldCheck } from 'lucide-react';
import type { AgentTraceStep, MissionResult, PriorityTier, ScenarioId } from '../engine/types.ts';

interface AgentDispatchViewProps {
  mission: MissionResult;
}

interface GroundingSource {
  uri: string;
  title: string;
}

interface GroundingResult {
  model: string;
  query: string;
  brief: string;
  sources: GroundingSource[];
}

interface CachedAdvisoryNote {
  agency: string;
  title: string;
  guidance: string;
}

interface CachedAdvisoryPack {
  headline: string;
  agencies: string[];
  notes: CachedAdvisoryNote[];
}

type AdvisoryMode = 'idle' | 'live' | 'cached_fallback';

function buildScenarioCachedAdvisories(mission: MissionResult): CachedAdvisoryPack {
  const scenarioId: ScenarioId = mission.summary.scenario_id;
  const topSector = mission.sector_assessments[0];
  const blockedCount = mission.road_segments.filter((r) => r.status !== 'passable').length;
  const passableCount = mission.road_segments.filter((r) => r.status === 'passable').length;
  const personCount = mission.detections.filter((d) => d.object_class === 'person').length;
  const mpe = mission.accuracy_metrics.mean_positional_error_m.toFixed(2);
  const topOrder = mission.dispatch_manifest[0];

  const sectorContextNote: CachedAdvisoryNote = {
    agency: 'ISRO DMSP / NavIC Sync',
    title: topSector
      ? `Priority Target: ${topSector.sector_id} (${topSector.sector_name})`
      : `Active Sector: ${mission.summary.region_name}`,
    guidance: topSector
      ? `${topSector.priority_tier} (${topSector.criticality_score.toFixed(
          1
        )}/100) with ${personCount} detected stranded persons across ${blockedCount} blocked and ${passableCount} passable road links. ${mission.summary.positioning_system} (${mission.summary.signal_bands} ${mission.summary.service_mode}) georeferencing MPE is ${mpe} m; ${
          topOrder?.route?.reachable
            ? `use corridor ${topOrder.route.road_segment_ids.join(' -> ')} (ETA ${
                topOrder.route.eta_minutes
              } min).`
            : 'ground corridors obstructed—execute boat/amphibious insertion.'
        }`
      : `Active pipeline monitoring ${mission.summary.region_name} via ${mission.summary.positioning_system} (${mission.summary.signal_bands}) at ${mpe} m MPE.`,
  };

  if (scenarioId === 'adyar_monsoon_flood') {
    return {
      headline: `Chennai Adyar Basin Flood Preparedness & Response Brief — ${mission.summary.region_name}`,
      agencies: ['IMD Nowcast', 'CWC River Gauge', 'NDMA Flood SOP', 'NDRF / SDRF', 'ISRO DMSP'],
      notes: [
        {
          agency: 'IMD & CWC',
          title: 'Heavy Rainfall Nowcast & Basin Runoff Thresholds',
          guidance:
            'Track 3-hourly IMD heavy-precipitation alerts and Chembarambakkam/Adyar discharge telemetry; anticipate rapid backwater rise along low-lying peri-urban bridge approaches.',
        },
        {
          agency: 'ISRO DMSP / NRSC',
          title: 'All-Weather SAR Flood Masking',
          guidance:
            'Prioritize RISAT-1A/EOS-04 SAR backscatter layers over cloud-obscured optical tiles to keep flooded corridor masks synchronized with NDEM routing.',
        },
        {
          agency: 'NDMA & NDRF',
          title: 'Swift-Water Boat Staging & Substation Isolation',
          guidance:
            'Stage inflatable rescue boats at passable arterial hubs ahead of submerged culverts, enforce electrical isolation at at-risk substations, and issue shelter-in-place advisories for isolated wards.',
        },
        sectorContextNote,
      ],
    };
  }

  if (scenarioId === 'godavari_cyclone_surge') {
    return {
      headline: `Godavari Coastal Cyclone & Storm Surge Advisory — ${mission.summary.region_name}`,
      agencies: ['IMD Cyclone Warning', 'INCOIS Surge', 'NDMA Cyclone SOP', 'NDRF', 'ISRO DMSP'],
      notes: [
        {
          agency: 'IMD & INCOIS',
          title: 'Storm Surge & Coastal High-Tide Inundation',
          guidance:
            'Align evacuation timelines with INCOIS storm-surge height and astronomical high-tide windows across Kakinada–Yanam low-elevation coastal corridors.',
        },
        {
          agency: 'ISRO DMSP / NRSC',
          title: 'Saline Surge & Coastal Wind-Damage Mapping',
          guidance:
            'Combine SAR flood extent with coastal NDWI overlays to distinguish persistent tidal inundation from intact inland evacuation spurs.',
        },
        {
          agency: 'NDMA & NDRF',
          title: 'Cyclone Shelter Readiness & Amphibious Logistics',
          guidance:
            'Pre-position high-clearance amphibious teams, chainsaw road-clearing crews, backup power generators, and potable water kits at unaffected inland cyclone shelters.',
        },
        sectorContextNote,
      ],
    };
  }

  return {
    headline: `Bhuj Seismic Structural Assessment & USAR Advisory — ${mission.summary.region_name}`,
    agencies: ['NCS / IMD Seismic', 'NDMA USAR SOP', 'NDRF Canine/Thermal', 'ISRO DMSP'],
    notes: [
      {
        agency: 'NCS & IMD',
        title: 'Aftershock Window & Structural Standoff',
        guidance:
          'Maintain exclusion perimeters around partially compromised unreinforced masonry blocks during active aftershock monitoring windows.',
        },
      {
        agency: 'ISRO DMSP / Cartosat',
        title: 'Post-Event Rubble & Arterial Blockage Verification',
        guidance:
          'Cross-check high-resolution UAV building damage detections against pre-event baselines to separate collapsed rubble zones from emergency ambulance detours.',
      },
      {
        agency: 'NDMA & NDRF USAR',
        title: 'Urban Search & Rescue and Trauma Triage Corridors',
        guidance:
          'Deploy NDRF USAR heavy-rescue and acoustic/thermal search units with dedicated trauma ambulances via debris-free arterial corridors toward base hospitals.',
      },
      sectorContextNote,
    ],
  };
}

const TIER_STYLES: Record<PriorityTier, string> = {
  'P1 - Critical': 'text-rose-300 border-rose-500/40 bg-rose-500/10',
  'P2 - High': 'text-amber-300 border-amber-500/40 bg-amber-500/10',
  'P3 - Medium': 'text-cyan-300 border-cyan-500/40 bg-cyan-500/10',
  'P4 - Low': 'text-slate-300 border-slate-700 bg-slate-800/40',
};

const TONE_STYLES: Record<AgentTraceStep['status_tone'], string> = {
  nominal: 'text-emerald-300 border-emerald-500/40 bg-emerald-500/10',
  warning: 'text-amber-300 border-amber-500/40 bg-amber-500/10',
  critical: 'text-rose-300 border-rose-500/40 bg-rose-500/10',
};

export const AgentDispatchView: React.FC<AgentDispatchViewProps> = ({ mission }) => {
  const [openJsonAgents, setOpenJsonAgents] = useState<Record<number, boolean>>({});
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [groundingLoading, setGroundingLoading] = useState<boolean>(false);
  const [advisoryMode, setAdvisoryMode] = useState<AdvisoryMode>('idle');
  const [fallbackNote, setFallbackNote] = useState<string | null>(null);
  const [groundingResult, setGroundingResult] = useState<GroundingResult | null>(null);

  const cachedAdvisoryPack = useMemo(() => buildScenarioCachedAdvisories(mission), [mission]);

  useEffect(() => {
    const defaultPrompt =
      mission.summary.scenario_id === 'adyar_monsoon_flood'
        ? 'Chennai Adyar river basin flood alerts, IMD rainfall bulletins, and NDRF response guidelines'
        : mission.summary.scenario_id === 'godavari_cyclone_surge'
        ? 'Godavari delta Kakinada cyclone storm surge advisories, INCOIS warnings, and shelter protocols'
        : 'Kutch Bhuj seismic preparedness, NDMA urban search and rescue protocols, and hospital readiness';
    setSearchQuery(defaultPrompt);
    setGroundingResult(null);
    setAdvisoryMode('idle');
    setFallbackNote(null);
  }, [mission.summary.scenario_id]);

  const toggleJson = (agentNumber: number) => {
    setOpenJsonAgents((prev) => ({
      ...prev,
      [agentNumber]: !prev[agentNumber],
    }));
  };

  const handleFetchGroundedIntel = async (e: React.FormEvent) => {
    e.preventDefault();
    setGroundingLoading(true);
    try {
      const res = await fetch('/api/mission/search-grounding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: searchQuery }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const reason =
          res.status === 429
            ? 'Live search quota limit reached (HTTP 429)'
            : `Live search service unavailable (HTTP ${res.status})`;
        setGroundingResult(null);
        setFallbackNote(reason);
        setAdvisoryMode('cached_fallback');
        return;
      }
      setGroundingResult(data);
      setFallbackNote(null);
      setAdvisoryMode('live');
    } catch {
      setGroundingResult(null);
      setFallbackNote('Live search endpoint unreachable');
      setAdvisoryMode('cached_fallback');
    } finally {
      setGroundingLoading(false);
    }
  };

  const handleShowCachedAdvisories = () => {
    setGroundingResult(null);
    setFallbackNote('Offline sector advisory brief selected');
    setAdvisoryMode('cached_fallback');
  };

  const blockedRoads = mission.road_segments.filter((r) => r.status !== 'passable');
  const passableRoads = mission.road_segments.filter((r) => r.status === 'passable');
  const personCount = mission.detections.filter((d) => d.object_class === 'person').length;
  const vehicleCount = mission.detections.filter((d) => d.object_class === 'vehicle').length;
  const buildingCount = mission.detections.filter((d) => d.object_class === 'building').length;
  const areaCount = mission.detections.filter((d) => d.object_class === 'affected_area').length;

  return (
    <div className="space-y-6">
      {/* 5-Agent Collaborative Operational Cards */}
      <section className="space-y-4" aria-label="5-Agent Collaborative Decision-Support Pipeline">
        <div className="bg-[#0E141F] border border-slate-800 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              5-Agent Collaborative Decision-Support Pipeline
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Live operational reasoning across all five NDEM agents — dynamically synced to{' '}
              {mission.summary.scenario_title}
            </p>
          </div>
          <span className="text-xs font-mono text-slate-300">
            Pipeline Latency:{' '}
            {mission.agent_trace.reduce((acc, s) => acc + s.execution_ms, 0).toFixed(1)} ms
          </span>
        </div>

        <div className="space-y-4">
          {mission.agent_trace.map((step) => {
            const jsonOpen = Boolean(openJsonAgents[step.agent_number]);
            return (
              <article
                key={step.agent_number}
                className="bg-[#0E141F] border border-slate-800 rounded-lg p-4 space-y-3"
              >
                {/* Agent Card Header */}
                <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-800">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h3 className="text-sm font-semibold text-slate-100">
                        0{step.agent_number}. {step.agent_name}
                      </h3>
                      <span
                        className={`px-2 py-0.5 rounded border text-xs font-mono ${
                          TONE_STYLES[step.status_tone]
                        }`}
                      >
                        {step.status_badge}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1">{step.role_summary}</p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-xs font-mono text-cyan-400">
                      {step.execution_ms.toFixed(1)} ms
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleJson(step.agent_number)}
                      aria-expanded={jsonOpen}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#07090E] border border-slate-700 hover:border-cyan-500/60 rounded text-xs text-slate-300 transition-colors whitespace-nowrap"
                    >
                      <Code2 className="w-3.5 h-3.5 text-cyan-400" />
                      {jsonOpen ? 'Hide Raw JSON' : 'Show Raw JSON'}
                      {jsonOpen ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Plain-English Operational Summary */}
                <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                  {step.output_summary}
                </p>

                {/* Structured Operational Bullet Findings */}
                <ul className="space-y-1.5 text-xs text-slate-300 list-disc pl-5">
                  {step.key_findings.map((finding, idx) => (
                    <li key={idx} className="leading-relaxed">
                      {finding}
                    </li>
                  ))}
                </ul>

                {/* Agent-Specific Structured Operational Tables */}
                {step.agent_number === 1 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                    <div className="bg-[#07090E] border border-slate-800 rounded p-2.5 text-xs">
                      <div className="text-slate-400">Stranded Persons</div>
                      <div className="font-mono text-base font-semibold text-rose-400 mt-0.5">
                        {personCount}
                      </div>
                    </div>
                    <div className="bg-[#07090E] border border-slate-800 rounded p-2.5 text-xs">
                      <div className="text-slate-400">Immobilized Vehicles</div>
                      <div className="font-mono text-base font-semibold text-amber-300 mt-0.5">
                        {vehicleCount}
                      </div>
                    </div>
                    <div className="bg-[#07090E] border border-slate-800 rounded p-2.5 text-xs">
                      <div className="text-slate-400">Assessed Buildings</div>
                      <div className="font-mono text-base font-semibold text-cyan-300 mt-0.5">
                        {buildingCount}
                      </div>
                    </div>
                    <div className="bg-[#07090E] border border-slate-800 rounded p-2.5 text-xs">
                      <div className="text-slate-400">SAR Hazard Zones</div>
                      <div className="font-mono text-base font-semibold text-slate-100 mt-0.5">
                        {areaCount}
                      </div>
                    </div>
                  </div>
                )}

                {step.agent_number === 2 && (
                  <div className="bg-[#07090E] border border-slate-800 rounded-md p-3 text-xs space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-slate-300">
                      <span className="font-medium text-slate-200">
                        Road &amp; Bridge Corridor Impact
                      </span>
                      <span className="font-mono">
                        Passable: <span className="text-emerald-400">{passableRoads.length}</span> ·
                        Blocked: <span className="text-rose-400">{blockedRoads.length}</span>
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-800 text-slate-400">
                            <th className="py-1.5 pr-3 font-medium">Corridor</th>
                            <th className="py-1.5 px-2 font-medium">Type</th>
                            <th className="py-1.5 px-2 font-medium">Status</th>
                            <th className="py-1.5 pl-2 font-medium text-right">Length</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60">
                          {blockedRoads.slice(0, 6).map((r) => (
                            <tr key={r.id}>
                              <td className="py-1.5 pr-3 font-mono text-slate-200">
                                {r.id} · {r.name}
                              </td>
                              <td className="py-1.5 px-2 capitalize text-slate-400">{r.road_type}</td>
                              <td className="py-1.5 px-2 text-rose-400 font-medium">
                                {r.status.replace('_', ' ')}
                              </td>
                              <td className="py-1.5 pl-2 font-mono text-right text-slate-300">
                                {r.length_m} m
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {step.agent_number === 3 && (
                  <div className="bg-[#07090E] border border-slate-800 rounded-md p-3 text-xs overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400">
                          <th className="py-1.5 pr-3 font-medium">Sector</th>
                          <th className="py-1.5 px-2 font-medium text-right">Population</th>
                          <th className="py-1.5 px-2 font-medium">Nearest Hospital</th>
                          <th className="py-1.5 px-2 font-medium">Nearest Shelter</th>
                          <th className="py-1.5 pl-2 font-medium text-right">Corridor Access</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {mission.sector_assessments.map((sec) => {
                          const route = mission.routes.find((r) => r.to_sector_id === sec.sector_id);
                          return (
                            <tr key={sec.sector_id}>
                              <td className="py-1.5 pr-3 text-slate-200 font-medium">
                                {sec.sector_id} · {sec.sector_name}
                              </td>
                              <td className="py-1.5 px-2 font-mono text-right text-slate-300">
                                {sec.population.toLocaleString()}
                              </td>
                              <td className="py-1.5 px-2 text-slate-300">
                                {sec.nearest_hospital_name} ({sec.nearest_hospital_dist_m} m)
                              </td>
                              <td className="py-1.5 px-2 text-slate-300">
                                {sec.nearest_shelter_name} ({sec.nearest_shelter_dist_m} m)
                              </td>
                                <td
                                  className={`py-1.5 pl-2 font-mono text-right ${
                                    route?.reachable ? 'text-emerald-400' : 'text-amber-300'
                                  }`}
                                >
                                  {route?.reachable
                                    ? `${route.total_distance_m} m`
                                    : mission.summary.scenario_id === 'bhuj_seismic_debris'
                                    ? 'USAR Foot / Helo'
                                    : 'Boat Insertion'}
                                </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {step.agent_number === 4 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                    {mission.sector_assessments.map((sec) => (
                      <div
                        key={sec.sector_id}
                        className="bg-[#07090E] border border-slate-800 rounded-md p-3.5 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-xs font-mono text-slate-400">
                              {sec.sector_id} · {sec.center_lat.toFixed(5)}°N,{' '}
                              {sec.center_lon.toFixed(5)}°E
                            </div>
                            <div className="text-sm font-semibold text-slate-100 mt-0.5">
                              {sec.sector_name}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <span
                              className={`inline-block px-2 py-0.5 rounded border text-xs font-mono font-semibold ${
                                TIER_STYLES[sec.priority_tier]
                              }`}
                            >
                              {sec.priority_tier}
                            </span>
                            <div className="text-xs font-mono text-slate-300 mt-1">
                              {sec.criticality_score.toFixed(1)} / 100
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-4 gap-2 text-xs border-t border-slate-800 pt-2">
                          <div>
                            <div className="text-slate-400">Life Risk</div>
                            <div className="font-mono text-slate-100">
                              {sec.score_breakdown.life_risk}/40
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-400">Isolation</div>
                            <div className="font-mono text-slate-100">
                              {sec.score_breakdown.isolation_penalty}/25
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-400">Damage</div>
                            <div className="font-mono text-slate-100">
                              {sec.score_breakdown.damage_index}/25
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-400">Facility</div>
                            <div className="font-mono text-slate-100">
                              {sec.score_breakdown.facility_vulnerability}/10
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {step.agent_number === 5 && (
                  <div className="bg-[#07090E] border border-slate-800 rounded-md p-3 overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400">
                          <th className="py-2 pr-3 font-medium">Order</th>
                          <th className="py-2 px-2 font-medium">Priority</th>
                          <th className="py-2 px-2 font-medium">Target Location &amp; Coordinates</th>
                          <th className="py-2 px-2 font-medium">Staging Depot</th>
                          <th className="py-2 px-2 font-medium">Units &amp; Supplies</th>
                          <th className="py-2 pl-2 font-medium">Accessible Corridor</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {mission.dispatch_manifest.map((ord) => (
                          <tr key={ord.dispatch_id} className="align-top">
                            <td className="py-2.5 pr-3 font-mono text-cyan-300">
                              {ord.dispatch_id}
                            </td>
                            <td className="py-2.5 px-2 font-mono whitespace-nowrap">
                              <span
                                className={`inline-block px-2 py-0.5 rounded border text-xs ${
                                  TIER_STYLES[ord.priority_tier]
                                }`}
                              >
                                {ord.priority_tier}
                              </span>
                            </td>
                            <td className="py-2.5 px-2">
                              <div className="font-medium text-slate-100">{ord.sector_name}</div>
                              <div className="font-mono text-slate-400 mt-0.5">
                                {ord.target_coords[0].toFixed(5)}°N,{' '}
                                {ord.target_coords[1].toFixed(5)}°E
                              </div>
                              <div className="text-slate-300 mt-1 max-w-sm">
                                {ord.mission_objective}
                              </div>
                            </td>
                            <td className="py-2.5 px-2 text-slate-300">{ord.assigned_depot_name}</td>
                            <td className="py-2.5 px-2 font-mono text-slate-200 whitespace-nowrap">
                              <div>
                                {ord.allocated_assets.ndrf_squads}{' '}
                                {mission.summary.scenario_id === 'bhuj_seismic_debris'
                                  ? 'USAR Squads'
                                  : 'NDRF Squads'}
                              </div>
                              {ord.allocated_assets.rescue_boats > 0 && (
                                <div>{ord.allocated_assets.rescue_boats} Rescue Boats</div>
                              )}
                              <div>{ord.allocated_assets.ambulances} Ambulances</div>
                              <div className="text-slate-400">
                                {ord.allocated_assets.relief_kits} Relief Kits
                              </div>
                            </td>
                            <td className="py-2.5 pl-2 font-mono">
                              {ord.route?.reachable ? (
                                <>
                                  <div className="text-emerald-400">
                                    {ord.route.total_distance_m} m · ETA {ord.route.eta_minutes} min
                                  </div>
                                  <div className="text-slate-300 mt-0.5">
                                    {ord.route.road_segment_ids.join(' -> ')}
                                  </div>
                                </>
                              ) : (
                                <div className="text-amber-300">
                                  {mission.summary.scenario_id === 'bhuj_seismic_debris'
                                    ? 'USAR Helo / Foot Staging (Rubble Blocked)'
                                    : 'Boat Insertion (Roads Blocked)'}
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Collapsed Raw JSON Toggle */}
                {jsonOpen && (
                  <div className="bg-[#07090E] border border-slate-800 rounded-md p-3">
                    <div className="text-xs font-mono text-slate-400 mb-2">
                      Raw Structured Agent Payload · Inputs: {step.input_keys.join(', ')}
                    </div>
                    <pre className="text-xs font-mono text-slate-200 overflow-x-auto max-h-60 overflow-y-auto leading-relaxed">
                      {JSON.stringify(step.structured_payload, null, 2)}
                    </pre>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {/* Optional Live Situational Intelligence via Google Search Grounding */}
      <section className="bg-[#0E141F] border border-slate-800 rounded-lg p-4">
        <div className="pb-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Live Regional Advisories (Google Search Grounding)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Retrieve real-time IMD, NDMA, INCOIS, and ISRO NRSC/DMSP context; deterministic 5-agent
              dispatch above always remains active offline
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {advisoryMode === 'cached_fallback' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-cyan-500/40 bg-cyan-500/10 text-xs font-mono text-cyan-300">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                Deterministic / Cached Advisory Mode Active (Quota-Safe)
              </span>
            )}
            <span className="text-xs font-mono text-cyan-400">gemini-4-hydrogen</span>
          </div>
        </div>

        <form onSubmit={handleFetchGroundedIntel} className="mt-3 flex flex-col sm:flex-row gap-2.5">
          <label htmlFor="grounding-query" className="sr-only">
            Situational Intelligence Search Query
          </label>
          <input
            id="grounding-query"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              mission.summary.scenario_id === 'bhuj_seismic_debris'
                ? 'Query regional seismic alerts, NCS bulletins, or NDMA USAR guidelines...'
                : mission.summary.scenario_id === 'godavari_cyclone_surge'
                ? 'Query regional cyclone surge alerts, IMD/INCOIS bulletins, or NDMA guidelines...'
                : 'Query regional flood alerts, IMD bulletins, or NDMA guidelines...'
            }
            className="flex-1 bg-[#07090E] border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
          />
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="submit"
              disabled={groundingLoading}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-semibold text-xs rounded-md transition-colors whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5" />
              {groundingLoading ? 'Searching Web...' : 'Fetch Live Advisories'}
            </button>
            <button
              type="button"
              onClick={handleShowCachedAdvisories}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#07090E] border border-slate-700 hover:border-cyan-500/60 text-slate-200 font-medium text-xs rounded-md transition-colors whitespace-nowrap"
            >
              Cached Sector Brief
            </button>
          </div>
        </form>

        {advisoryMode === 'cached_fallback' && (
          <div className="mt-3 bg-[#07090E] border border-slate-800 rounded-md p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-800">
              <div>
                <div className="text-xs font-semibold text-slate-100">
                  {cachedAdvisoryPack.headline}
                </div>
                <div className="text-xs text-slate-400 mt-0.5">
                  {fallbackNote ? `${fallbackNote} · ` : ''}
                  Verified offline preparedness and operational notes synced to the active sector;
                  5-agent dispatch remains fully operational.
                </div>
              </div>
              <span className="text-xs font-mono text-emerald-400">5-Agent Dispatch Active</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {cachedAdvisoryPack.notes.map((note) => (
                <div
                  key={`${note.agency}-${note.title}`}
                  className="bg-[#0E141F] border border-slate-800 rounded p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono text-cyan-300">{note.agency}</span>
                  </div>
                  <div className="text-xs font-semibold text-slate-100">{note.title}</div>
                  <p className="text-xs text-slate-300 leading-relaxed">{note.guidance}</p>
                </div>
              ))}
            </div>

            <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
              <span className="font-medium text-slate-300">Reference Frameworks:</span>
              {cachedAdvisoryPack.agencies.map((agency) => (
                <span key={agency} className="font-mono text-slate-300">
                  {agency}
                </span>
              ))}
            </div>
          </div>
        )}

        {advisoryMode === 'live' && groundingResult && (
          <div className="mt-3 bg-[#07090E] border border-slate-800 rounded-md p-3.5 space-y-3">
            <div className="text-xs text-slate-200 leading-relaxed whitespace-pre-line">
              {groundingResult.brief}
            </div>
            {groundingResult.sources.length > 0 && (
              <div className="pt-2.5 border-t border-slate-800 space-y-1.5">
                <div className="text-xs font-medium text-slate-400">
                  Grounded Web Sources ({groundingResult.sources.length})
                </div>
                <div className="flex flex-wrap gap-2">
                  {groundingResult.sources.map((src, idx) => (
                    <a
                      key={`${src.uri}-${idx}`}
                      href={src.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#0E141F] border border-slate-700 hover:border-cyan-500/60 rounded text-xs text-cyan-300 transition-colors max-w-xs truncate"
                    >
                      <ExternalLink className="w-3 h-3 shrink-0" />
                      <span className="truncate">{src.title}</span>
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
