import React, { useEffect, useMemo, useState } from 'react';
import { Layers, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import type {
  AccessibleRoute,
  EmergencyDepot,
  Facility,
  GeoreferencedDetection,
  MissionResult,
  RoadSegment,
} from '../engine/types.ts';

interface GeospatialMapViewProps {
  mission: MissionResult;
}

type BaseLayer = 'post_optical' | 'pre_optical' | 'post_sar' | 'ndwi_hyperspectral';

const ADYAR_BASE_IMAGES: Record<Exclude<BaseLayer, 'ndwi_hyperspectral'>, string> = {
  pre_optical: '/src/assets/images/sat_pre_optical_1796096370084.jpg',
  post_optical: '/src/assets/images/sat_post_optical_1796096369812.jpg',
  post_sar: '/src/assets/images/sat_post_sar_1796096370615.jpg',
};

type SelectedFeature =
  | { kind: 'detection'; item: GeoreferencedDetection }
  | { kind: 'road'; item: RoadSegment }
  | { kind: 'facility'; item: Facility }
  | { kind: 'depot'; item: EmergencyDepot }
  | { kind: 'route'; item: AccessibleRoute };

export const GeospatialMapView: React.FC<GeospatialMapViewProps> = ({ mission }) => {
  const [baseLayer, setBaseLayer] = useState<BaseLayer>('post_optical');
  const [showFloods, setShowFloods] = useState(true);
  const [showRoads, setShowRoads] = useState(true);
  const [showDetections, setShowDetections] = useState(true);
  const [showFacilities, setShowFacilities] = useState(true);
  const [showRoutes, setShowRoutes] = useState(true);
  const [zoom, setZoom] = useState(1.0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState<{ x: number; y: number } | null>(null);
  const [cursorCoords, setCursorCoords] = useState<{ lat: number; lon: number }>({
    lat: mission.summary.center_lat,
    lon: mission.summary.center_lon,
  });
  const [selected, setSelected] = useState<SelectedFeature | null>(null);
  const [imgError, setImgError] = useState(false);

  const scenarioId = mission.summary.scenario_id;

  useEffect(() => {
    setSelected(null);
    setZoom(1.0);
    setPan({ x: 0, y: 0 });
    setCursorCoords({
      lat: mission.summary.center_lat,
      lon: mission.summary.center_lon,
    });
    setImgError(false);
  }, [scenarioId, mission.summary.center_lat, mission.summary.center_lon]);

  const bbox = mission.summary.bbox;
  const W = 900;
  const H = 640;

  const project = useMemo(() => {
    const dLon = bbox.max_lon - bbox.min_lon || 0.01;
    const dLat = bbox.max_lat - bbox.min_lat || 0.01;
    return (lon: number, lat: number): [number, number] => {
      const x = ((lon - bbox.min_lon) / dLon) * W;
      const y = ((bbox.max_lat - lat) / dLat) * H;
      return [x, y];
    };
  }, [bbox]);

  const unproject = (svgX: number, svgY: number): { lat: number; lon: number } => {
    const dLon = bbox.max_lon - bbox.min_lon || 0.01;
    const dLat = bbox.max_lat - bbox.min_lat || 0.01;
    const lon = bbox.min_lon + (svgX / W) * dLon;
    const lat = bbox.max_lat - (svgY / H) * dLat;
    return { lat, lon };
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rawX = ((e.clientX - rect.left) / rect.width) * W;
    const rawY = ((e.clientY - rect.top) / rect.height) * H;
    const adjX = (rawX - W / 2 - pan.x) / zoom + W / 2;
    const adjY = (rawY - H / 2 - pan.y) / zoom + H / 2;
    setCursorCoords(unproject(adjX, adjY));

    if (dragging) {
      setPan((p) => ({
        x: p.x + (e.clientX - dragging.x),
        y: p.y + (e.clientY - dragging.y),
      }));
      setDragging({ x: e.clientX, y: e.clientY });
    }
  };

  const blockedCount = mission.road_segments.filter((r) => r.status !== 'passable').length;
  const passableCount = mission.road_segments.length - blockedCount;
  const hasDedicatedSatImage = scenarioId === 'adyar_monsoon_flood';
  const imgSrc =
    baseLayer === 'ndwi_hyperspectral'
      ? ADYAR_BASE_IMAGES.post_sar
      : ADYAR_BASE_IMAGES[baseLayer];

  const hazardOverlayLabel =
    scenarioId === 'bhuj_seismic_debris'
      ? 'Collapse / Rubble Zones'
      : scenarioId === 'godavari_cyclone_surge'
      ? 'Surge / Wind Zones'
      : 'Flood Zones';

  const blockedLegendLabel =
    scenarioId === 'bhuj_seismic_debris'
      ? `Rubble / Blocked (${blockedCount})`
      : scenarioId === 'godavari_cyclone_surge'
      ? `Surge / Blocked (${blockedCount})`
      : `Flooded / Blocked (${blockedCount})`;

  return (
    <div className="space-y-4">
      {/* Map Toolbar */}
      <div className="bg-[#0E141F] border border-slate-800 rounded-lg p-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-400 flex items-center gap-1.5 mr-1">
            <Layers className="w-3.5 h-3.5 text-cyan-400" />
            Imagery Source
          </span>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#07090E] border border-slate-800 rounded-md">
            {(
              [
                ['pre_optical', 'Pre-Optical'],
                ['post_optical', 'Post-Optical'],
                ['post_sar', 'RISAT SAR'],
                [
                  'ndwi_hyperspectral',
                  scenarioId === 'bhuj_seismic_debris' ? 'Thermal / Shear Index' : 'Hyperspectral NDWI',
                ],
              ] as [BaseLayer, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setBaseLayer(key);
                  setImgError(false);
                }}
                className={`px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap ${
                  baseLayer === key
                    ? 'bg-cyan-500 text-slate-950 font-medium'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          {[
            [hazardOverlayLabel, showFloods, setShowFloods],
            ['Roads', showRoads, setShowRoads],
            ['Detections', showDetections, setShowDetections],
            ['Facilities', showFacilities, setShowFacilities],
            ['Rescue Routes', showRoutes, setShowRoutes],
          ].map(([label, val, setter]) => (
            <label key={String(label)} className="flex items-center gap-1.5 cursor-pointer text-slate-300">
              <input
                type="checkbox"
                checked={Boolean(val)}
                onChange={(e) => (setter as React.Dispatch<React.SetStateAction<boolean>>)(e.target.checked)}
                className="accent-cyan-500 rounded"
              />
              <span>{String(label)}</span>
            </label>
          ))}
        </div>
      </div>

      {/* Main Interactive GIS Canvas + Inspector Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        <div className="xl:col-span-9 bg-[#07090E] border border-slate-800 rounded-lg overflow-hidden relative select-none">
          {/* Top-Left Live Coordinate HUD */}
          <div className="absolute top-3 left-3 z-10 bg-[#07090E]/90 border border-slate-700/80 rounded px-3 py-1.5 text-xs font-mono text-slate-200 pointer-events-none">
            {cursorCoords.lat.toFixed(6)}° N, {cursorCoords.lon.toFixed(6)}° E ·{' '}
            {mission.summary.positioning_system} ({mission.summary.signal_bands}) · CRS EPSG:4326
          </div>

          {/* Top-Right Zoom Controls */}
          <div className="absolute top-3 right-3 z-10 flex items-center gap-1 bg-[#07090E]/90 border border-slate-700/80 rounded p-1">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.6, Number((z + 0.25).toFixed(2))))}
              className="p-1.5 text-slate-200 hover:bg-slate-800 rounded"
              title="Zoom In"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.8, Number((z - 0.25).toFixed(2))))}
              className="p-1.5 text-slate-200 hover:bg-slate-800 rounded"
              title="Zoom Out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1.0);
                setPan({ x: 0, y: 0 });
              }}
              className="p-1.5 text-slate-200 hover:bg-slate-800 rounded"
              title="Reset Viewport"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-[540px] cursor-crosshair block bg-[#090d16]"
            onMouseDown={(e) => setDragging({ x: e.clientX, y: e.clientY })}
            onMouseUp={() => setDragging(null)}
            onMouseLeave={() => setDragging(null)}
            onMouseMove={handleMouseMove}
          >
            <g transform={`translate(${W / 2 + pan.x}, ${H / 2 + pan.y}) scale(${zoom}) translate(${-W / 2}, ${-H / 2})`}>
              {/* Base Satellite Imagery or Disaster-Tailored Vector Terrain */}
              {hasDedicatedSatImage && !imgError ? (
                <image
                  href={imgSrc}
                  x={0}
                  y={0}
                  width={W}
                  height={H}
                  preserveAspectRatio="xMidYMid slice"
                  opacity={baseLayer === 'ndwi_hyperspectral' ? 0.55 : 0.72}
                  onError={() => setImgError(true)}
                />
              ) : scenarioId === 'godavari_cyclone_surge' ? (
                <g>
                  <rect
                    x={0}
                    y={0}
                    width={W}
                    height={H}
                    fill={
                      baseLayer === 'post_sar'
                        ? '#09111c'
                        : baseLayer === 'ndwi_hyperspectral'
                        ? '#082032'
                        : '#0d1d2b'
                    }
                  />
                  {/* Estuarine delta channel & coastline */}
                  <path
                    d={`M 0 ${H * 0.68} Q ${W * 0.35} ${H * 0.42}, ${W * 0.62} ${H * 0.54} T ${W} ${
                      H * 0.36
                    } L ${W} ${H} L 0 ${H} Z`}
                    fill={
                      baseLayer === 'post_sar'
                        ? '#111c2b'
                        : baseLayer === 'pre_optical'
                        ? '#19322b'
                        : '#1b2c2a'
                    }
                    opacity={0.9}
                  />
                  {/* Aquaculture & delta block parcels */}
                  {[120, 260, 410, 560, 700].map((px) => (
                    <rect
                      key={`aqua-${px}`}
                      x={px}
                      y={H * 0.62}
                      width={88}
                      height={54}
                      fill="rgba(14, 116, 144, 0.16)"
                      stroke="rgba(56, 189, 248, 0.18)"
                      strokeWidth={1}
                    />
                  ))}
                  {/* Offshore tidal contours */}
                  <path
                    d={`M 0 ${H * 0.25} Q ${W * 0.4} ${H * 0.18}, ${W} ${H * 0.28}`}
                    fill="none"
                    stroke="rgba(56, 189, 248, 0.22)"
                    strokeDasharray="6 6"
                  />
                </g>
              ) : scenarioId === 'bhuj_seismic_debris' ? (
                <g>
                  <rect
                    x={0}
                    y={0}
                    width={W}
                    height={H}
                    fill={
                      baseLayer === 'post_sar'
                        ? '#121318'
                        : baseLayer === 'ndwi_hyperspectral'
                        ? '#1e1915'
                        : baseLayer === 'pre_optical'
                        ? '#231e18'
                        : '#1c1814'
                    }
                  />
                  {/* Arid Kutch urban masonry grid */}
                  {Array.from({ length: 6 }).map((_, r) =>
                    Array.from({ length: 8 }).map((__, c) => (
                      <rect
                        key={`blk-${r}-${c}`}
                        x={65 + c * 98}
                        y={60 + r * 86}
                        width={68}
                        height={54}
                        fill={
                          baseLayer === 'post_sar'
                            ? 'rgba(148, 163, 184, 0.12)'
                            : 'rgba(161, 134, 102, 0.16)'
                        }
                        stroke="rgba(214, 187, 150, 0.16)"
                        strokeWidth={1}
                      />
                    ))
                  )}
                  {/* Hamirsar dry tank basin landmark */}
                  <ellipse
                    cx={210}
                    cy={340}
                    rx={72}
                    ry={48}
                    fill="rgba(71, 85, 105, 0.28)"
                    stroke="rgba(148, 163, 184, 0.28)"
                    strokeDasharray="4 3"
                  />
                </g>
              ) : (
                <rect x={0} y={0} width={W} height={H} fill="#0b1120" />
              )}

              {/* Hyperspectral MNDWI / Thermal false-color tint when active */}
              {baseLayer === 'ndwi_hyperspectral' && (
                <rect
                  x={0}
                  y={0}
                  width={W}
                  height={H}
                  fill={scenarioId === 'bhuj_seismic_debris' ? '#b45309' : '#0891b2'}
                  opacity={0.18}
                />
              )}

              {/* Subtle UTM Grid Overlay */}
              {[150, 300, 450, 600, 750].map((gx) => (
                <line
                  key={`gx-${gx}`}
                  x1={gx}
                  y1={0}
                  x2={gx}
                  y2={H}
                  stroke="rgba(148,163,184,0.14)"
                  strokeWidth={1}
                />
              ))}
              {[128, 256, 384, 512].map((gy) => (
                <line
                  key={`gy-${gy}`}
                  x1={0}
                  y1={gy}
                  x2={W}
                  y2={gy}
                  stroke="rgba(148,163,184,0.14)"
                  strokeWidth={1}
                />
              ))}

              {/* Population Sector Boundaries */}
              {mission.population_cells.map((cell) => {
                const pts = cell.bounds.map(([lon, lat]) => project(lon, lat).join(',')).join(' ');
                const [cx, cy] = project(cell.center_lon, cell.center_lat);
                return (
                  <g key={cell.sector_id}>
                    <polygon
                      points={pts}
                      fill="rgba(15, 23, 42, 0.25)"
                      stroke="rgba(148, 163, 184, 0.45)"
                      strokeDasharray="4 4"
                      strokeWidth={1.2}
                    />
                    <text
                      x={cx}
                      y={cy - 44}
                      textAnchor="middle"
                      fill="#e2e8f0"
                      fontSize="11"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {cell.sector_id}
                    </text>
                  </g>
                );
              })}

              {/* SAR / Optical Flood & Collapse Polygons */}
              {showFloods &&
                mission.flood_polygons.map((hz) => {
                  const pts = hz.coordinates.map(([lon, lat]) => project(lon, lat).join(',')).join(' ');
                  return (
                    <polygon
                      key={hz.id}
                      points={pts}
                      fill={
                        hz.hazard_type === 'inundation'
                          ? 'rgba(239, 68, 68, 0.32)'
                          : 'rgba(245, 158, 11, 0.34)'
                      }
                      stroke={hz.hazard_type === 'inundation' ? '#ef4444' : '#f59e0b'}
                      strokeWidth={2}
                    />
                  );
                })}

              {/* Road Network (Passable vs Flooded/Collapsed Blocked) */}
              {showRoads &&
                mission.road_segments.map((seg) => {
                  const [x1, y1] = project(seg.coords[0][0], seg.coords[0][1]);
                  const [x2, y2] = project(seg.coords[1][0], seg.coords[1][1]);
                  const blocked = seg.status !== 'passable';
                  return (
                    <g
                      key={seg.id}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelected({ kind: 'road', item: seg });
                      }}
                    >
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke={blocked ? '#ef4444' : '#10b981'}
                        strokeWidth={blocked ? 4 : 3}
                        strokeDasharray={blocked ? '7 5' : undefined}
                        opacity={0.9}
                      />
                    </g>
                  );
                })}

              {/* Accessible Dijkstra Emergency Dispatch Routes */}
              {showRoutes &&
                mission.routes
                  .filter((r) => r.reachable && r.path_coords.length > 1)
                  .map((r) => {
                    const pts = r.path_coords
                      .map(([lon, lat]) => project(lon, lat).join(','))
                      .join(' ');
                    return (
                      <polyline
                        key={r.route_id}
                        points={pts}
                        fill="none"
                        stroke="#22d3ee"
                        strokeWidth={4.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelected({ kind: 'route', item: r });
                        }}
                      />
                    );
                  })}

              {/* Road Nodes */}
              {showRoads &&
                mission.road_nodes.map((n) => {
                  const [nx, ny] = project(n.lon, n.lat);
                  return (
                    <circle
                      key={n.id}
                      cx={nx}
                      cy={ny}
                      r={3.5}
                      fill="#0f172a"
                      stroke="#94a3b8"
                      strokeWidth={1.5}
                    />
                  );
                })}

              {/* Critical Facilities & Emergency Depots */}
              {showFacilities &&
                mission.facilities.map((fac) => {
                  const [fx, fy] = project(fac.lon, fac.lat);
                  const fill =
                    fac.type === 'hospital'
                      ? '#f43f5e'
                      : fac.type === 'shelter'
                      ? '#38bdf8'
                      : '#eab308';
                  return (
                    <g
                      key={fac.id}
                      transform={`translate(${fx}, ${fy})`}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelected({ kind: 'facility', item: fac });
                      }}
                    >
                      <rect
                        x={-7}
                        y={-7}
                        width={14}
                        height={14}
                        rx={2}
                        fill={fill}
                        stroke="#07090E"
                        strokeWidth={1.5}
                      />
                      <text
                        x={0}
                        y={-11}
                        textAnchor="middle"
                        fill="#f8fafc"
                        fontSize="10"
                        fontFamily="IBM Plex Mono, monospace"
                      >
                        {fac.type === 'hospital' ? 'H' : fac.type === 'shelter' ? 'S' : 'P'}
                      </text>
                    </g>
                  );
                })}

              {showFacilities &&
                mission.depots.map((dep) => {
                  const [dx, dy] = project(dep.lon, dep.lat);
                  return (
                    <g
                      key={dep.id}
                      transform={`translate(${dx}, ${dy})`}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelected({ kind: 'depot', item: dep });
                      }}
                    >
                      <polygon
                        points="0,-9 9,7 -9,7"
                        fill="#10b981"
                        stroke="#07090E"
                        strokeWidth={1.5}
                      />
                      <text
                        x={0}
                        y={18}
                        textAnchor="middle"
                        fill="#a7f3d0"
                        fontSize="10"
                        fontFamily="IBM Plex Mono, monospace"
                      >
                        {dep.id}
                      </text>
                    </g>
                  );
                })}

              {/* Georeferenced Detections */}
              {showDetections &&
                mission.detections.map((det) => {
                  const [dx, dy] = project(det.longitude, det.latitude);
                  const color =
                    det.object_class === 'person'
                      ? '#ef4444'
                      : det.object_class === 'vehicle'
                      ? '#f59e0b'
                      : det.object_class === 'building'
                      ? '#06b6d4'
                      : '#a855f7';
                  return (
                    <circle
                      key={det.detection_id}
                      cx={dx}
                      cy={dy}
                      r={det.object_class === 'person' ? 5.5 : 4.5}
                      fill={color}
                      stroke="#ffffff"
                      strokeWidth={1.3}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelected({ kind: 'detection', item: det });
                      }}
                    />
                  );
                })}
            </g>
          </svg>

          {/* Map Legend Bar */}
          <div className="px-4 py-2.5 bg-[#0E141F] border-t border-slate-800 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-300">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-emerald-500 inline-block" /> Passable Road ({passableCount})
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-rose-500 inline-block" /> {blockedLegendLabel}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-cyan-400 inline-block" /> Dijkstra Rescue Corridor
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" /> Stranded Person
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-cyan-500 inline-block" /> Damaged Building
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 bg-rose-500 inline-block" /> Hospital / Shelter
            </span>
          </div>
        </div>

        {/* Feature & Route Inspector Panel */}
        <div className="xl:col-span-3 bg-[#0E141F] border border-slate-800 rounded-lg p-4 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">Spatial Feature Inspector</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Click any detection pin, road link, facility, or cyan route on the map
              </p>
            </div>

            {!selected ? (
              <div className="bg-[#07090E] border border-slate-800 rounded p-3 text-xs text-slate-400 space-y-2">
                <p>No feature selected.</p>
                <p>
                  Active overlay shows {mission.flood_polygons.length} SAR/optical hazard zones
                  blocking {blockedCount} of {mission.road_segments.length} road links with{' '}
                  {mission.summary.positioning_system} ({mission.summary.signal_bands}{' '}
                  {mission.summary.service_mode}) coordinates.
                </p>
              </div>
            ) : selected.kind === 'detection' ? (
              <div className="bg-[#07090E] border border-slate-800 rounded p-3 text-xs space-y-2">
                <div className="font-mono text-cyan-400 font-semibold">
                  {selected.item.detection_id} · {selected.item.object_class}
                </div>
                <div className="grid grid-cols-2 gap-y-1.5 text-slate-300">
                  <span className="text-slate-400">Positioning:</span>
                  <span className="font-mono text-cyan-300">
                    {selected.item.positioning_system} ({selected.item.signal_bands})
                  </span>
                  <span className="text-slate-400">Telemetry:</span>
                  <span className="font-mono text-amber-300">
                    {selected.item.telemetry_source === 'synthetic_benchmark'
                      ? 'Synthetic Benchmark'
                      : 'Live Telemetry'}
                  </span>
                  <span className="text-slate-400">Damage:</span>
                  <span>{selected.item.damage_status.replace('_', ' ')}</span>
                  <span className="text-slate-400">Sector:</span>
                  <span className="font-mono">{selected.item.sector_id}</span>
                  <span className="text-slate-400">Latitude:</span>
                  <span className="font-mono">{selected.item.latitude.toFixed(6)}°</span>
                  <span className="text-slate-400">Longitude:</span>
                  <span className="font-mono">{selected.item.longitude.toFixed(6)}°</span>
                  <span className="text-slate-400">Pos. Error:</span>
                  <span className="font-mono text-emerald-400">
                    {selected.item.positional_error_m.toFixed(2)} m
                  </span>
                </div>
              </div>
            ) : selected.kind === 'road' ? (
              <div className="bg-[#07090E] border border-slate-800 rounded p-3 text-xs space-y-2">
                <div className="font-mono text-slate-100 font-semibold">
                  {selected.item.id} · {selected.item.name}
                </div>
                <div className="grid grid-cols-2 gap-y-1.5 text-slate-300">
                  <span className="text-slate-400">Type:</span>
                  <span className="capitalize">{selected.item.road_type}</span>
                  <span className="text-slate-400">Status:</span>
                  <span
                    className={
                      selected.item.status === 'passable' ? 'text-emerald-400' : 'text-rose-400'
                    }
                  >
                    {selected.item.status.replace('_', ' ')}
                  </span>
                  <span className="text-slate-400">Length:</span>
                  <span className="font-mono">{selected.item.length_m} m</span>
                  {selected.item.blocked_by_hazard_id && (
                    <>
                      <span className="text-slate-400">Hazard Overlap:</span>
                      <span className="font-mono text-rose-400">
                        {selected.item.blocked_by_hazard_id}
                      </span>
                    </>
                  )}
                </div>
              </div>
            ) : selected.kind === 'facility' ? (
              <div className="bg-[#07090E] border border-slate-800 rounded p-3 text-xs space-y-2">
                <div className="font-semibold text-slate-100">{selected.item.name}</div>
                <div className="grid grid-cols-2 gap-y-1.5 text-slate-300">
                  <span className="text-slate-400">Type:</span>
                  <span className="capitalize">{selected.item.type}</span>
                  <span className="text-slate-400">Status:</span>
                  <span>{selected.item.operational_status}</span>
                  <span className="text-slate-400">Capacity:</span>
                  <span className="font-mono">{selected.item.capacity}</span>
                </div>
              </div>
            ) : selected.kind === 'depot' ? (
              <div className="bg-[#07090E] border border-slate-800 rounded p-3 text-xs space-y-2">
                <div className="font-semibold text-emerald-300">{selected.item.name}</div>
                <div className="grid grid-cols-2 gap-y-1.5 text-slate-300">
                  <span className="text-slate-400">Rescue Boats:</span>
                  <span className="font-mono">{selected.item.resources.rescue_boats}</span>
                  <span className="text-slate-400">Ambulances:</span>
                  <span className="font-mono">{selected.item.resources.ambulances}</span>
                  <span className="text-slate-400">NDRF Squads:</span>
                  <span className="font-mono">{selected.item.resources.ndrf_squads}</span>
                  <span className="text-slate-400">Relief Kits:</span>
                  <span className="font-mono">{selected.item.resources.relief_kits}</span>
                </div>
              </div>
            ) : (
              <div className="bg-[#07090E] border border-slate-800 rounded p-3 text-xs space-y-2">
                <div className="font-mono text-cyan-400 font-semibold">{selected.item.route_id}</div>
                <div className="text-slate-300">
                  {selected.item.from_depot_name} to {selected.item.to_sector_name}
                </div>
                <div className="grid grid-cols-2 gap-y-1.5 text-slate-300">
                  <span className="text-slate-400">Distance:</span>
                  <span className="font-mono">{selected.item.total_distance_m} m</span>
                  <span className="text-slate-400">Est. ETA:</span>
                  <span className="font-mono">{selected.item.eta_minutes} min</span>
                  <span className="text-slate-400">Segments:</span>
                  <span className="font-mono">{selected.item.road_segment_ids.join(', ')}</span>
                </div>
              </div>
            )}
          </div>

          {/* Accessible Route Summary List */}
          <div className="border-t border-slate-800 pt-3 space-y-2">
            <div className="text-xs font-medium text-slate-300">
              Verified Accessible Routes ({mission.routes.filter((r) => r.reachable).length}/
              {mission.routes.length})
            </div>
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {mission.routes.map((r) => (
                <button
                  key={r.route_id}
                  type="button"
                  onClick={() => setSelected({ kind: 'route', item: r })}
                  className="w-full text-left bg-[#07090E] border border-slate-800 hover:border-cyan-500/50 rounded px-2.5 py-2 text-xs transition-colors"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-slate-200">{r.to_sector_id}</span>
                    <span className={r.reachable ? 'text-emerald-400 font-mono' : 'text-rose-400 font-mono'}>
                      {r.reachable
                        ? `${r.total_distance_m} m · ${r.eta_minutes}m`
                        : scenarioId === 'bhuj_seismic_debris'
                        ? 'Isolated (USAR)'
                        : 'Isolated (Boat)'}
                    </span>
                  </div>
                  <div className="text-slate-400 truncate mt-0.5">{r.from_depot_name}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
