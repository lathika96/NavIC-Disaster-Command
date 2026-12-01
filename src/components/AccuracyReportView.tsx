import React, { useState } from 'react';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import type { GeoreferencedDetection, MissionResult } from '../engine/types.ts';

interface AccuracyReportViewProps {
  mission: MissionResult;
}

export const AccuracyReportView: React.FC<AccuracyReportViewProps> = ({ mission }) => {
  const m = mission.accuracy_metrics;
  const [hoveredDet, setHoveredDet] = useState<GeoreferencedDetection | null>(null);

  // Plot scale: +/- 15m ENU displacement centered at (0,0) ground truth
  const plotSize = 380;
  const center = plotSize / 2;
  const maxRangeM = Math.max(15, Math.ceil(m.max_error_m * 1.15));
  const pxPerMeter = (plotSize * 0.43) / maxRangeM;

  return (
    <div className="space-y-6">
      {/* Compliance KPI Scorecard */}
      <div className="bg-[#0E141F] border border-slate-800 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Photogrammetric &amp; NavIC Georeferencing Compliance Report
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Pinhole camera K + Brown-Conrady undistortion + 3D R(roll, pitch, yaw) + DEM ray
              intersection · {m.positioning_system} ({m.signal_bands} {m.service_mode})
            </p>
          </div>

          <div
            className={`flex items-center gap-2 px-3.5 py-2 rounded-md border text-xs font-mono font-semibold ${
              m.compliant
                ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                : 'bg-rose-500/10 border-rose-500/40 text-rose-300'
            }`}
          >
            {m.compliant ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-400" />
            )}
            <span>
              {m.compliant
                ? `COMPLIANT · MPE ${m.mean_positional_error_m.toFixed(2)} m <= ${m.threshold_m.toFixed(1)} m`
                : `EXCEEDS THRESHOLD · MPE ${m.mean_positional_error_m.toFixed(2)} m > ${m.threshold_m.toFixed(1)} m`}
            </span>
          </div>
        </div>

        {/* NavIC Indian Landmass Context & Telemetry Source Provenance */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-4 pb-4 border-b border-slate-800 text-xs">
          <div className="bg-[#07090E] border border-slate-800 rounded px-3 py-2">
            <div className="text-slate-400">Positioning Constellation</div>
            <div className="font-mono text-cyan-300 font-medium mt-0.5">
              {m.positioning_system} (ISRO IRNSS-Only)
            </div>
          </div>
          <div className="bg-[#07090E] border border-slate-800 rounded px-3 py-2">
            <div className="text-slate-400">Signal Bands &amp; Service</div>
            <div className="font-mono text-slate-100 mt-0.5">
              {m.signal_bands} · {m.service_mode}
            </div>
          </div>
          <div className="bg-[#07090E] border border-slate-800 rounded px-3 py-2">
            <div className="text-slate-400">Regional Coverage Context</div>
            <div className="text-slate-200 mt-0.5">{m.coverage_context}</div>
          </div>
          <div className="bg-[#07090E] border border-slate-800 rounded px-3 py-2">
            <div className="text-slate-400">Evaluation Data Source</div>
            <div className="font-mono text-amber-300 mt-0.5">
              {m.telemetry_source === 'synthetic_benchmark'
                ? 'Synthetic Benchmark Test Run'
                : 'Live NavIC Telemetry'}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 pt-4">
          <div>
            <div className="text-xs text-slate-400">Mean Positional Error (MPE)</div>
            <div
              className={`text-2xl font-mono font-semibold mt-1 ${
                m.compliant ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {m.mean_positional_error_m.toFixed(2)}{' '}
              <span className="text-xs text-slate-400 font-normal">m</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Median Error (P50)</div>
            <div className="text-2xl font-mono font-semibold text-slate-100 mt-1">
              {m.median_error_m.toFixed(2)}{' '}
              <span className="text-xs text-slate-400 font-normal">m</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">95th Percentile (P95)</div>
            <div className="text-2xl font-mono font-semibold text-slate-100 mt-1">
              {m.p95_error_m.toFixed(2)}{' '}
              <span className="text-xs text-slate-400 font-normal">m</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Max Positional Error</div>
            <div className="text-2xl font-mono font-semibold text-amber-400 mt-1">
              {m.max_error_m.toFixed(2)}{' '}
              <span className="text-xs text-slate-400 font-normal">m</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">RMSE ({m.sample_count} samples)</div>
            <div className="text-2xl font-mono font-semibold text-cyan-400 mt-1">
              {m.rmse_m.toFixed(2)}{' '}
              <span className="text-xs text-slate-400 font-normal">m</span>
            </div>
          </div>
        </div>
      </div>

      {/* Polar ENU Residual Plot + Class Error Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-5 bg-[#0E141F] border border-slate-800 rounded-lg p-4 flex flex-col">
          <div className="mb-3">
            <h3 className="text-sm font-semibold text-slate-100">
              Predicted vs. Ground-Truth ENU Error Vectors
            </h3>
            <p className="text-xs text-slate-400">
              Origin (0, 0) = Ground truth · Dashed cyan ring = 10.0 m competition threshold
            </p>
          </div>

          <div className="flex-1 flex items-center justify-center bg-[#07090E] border border-slate-800 rounded-md p-3">
            <svg viewBox={`0 0 ${plotSize} ${plotSize}`} className="w-full max-w-[360px] h-auto">
              {/* Axes */}
              <line x1={center} y1={16} x2={center} y2={plotSize - 16} stroke="#1e293b" strokeWidth={1} />
              <line x1={16} y1={center} x2={plotSize - 16} y2={center} stroke="#1e293b" strokeWidth={1} />

              {/* 5m ring */}
              <circle
                cx={center}
                cy={center}
                r={5 * pxPerMeter}
                fill="none"
                stroke="#334155"
                strokeWidth={1}
              />
              {/* 10m compliance ring */}
              <circle
                cx={center}
                cy={center}
                r={10 * pxPerMeter}
                fill="rgba(6, 182, 212, 0.05)"
                stroke="#06b6d4"
                strokeWidth={1.5}
                strokeDasharray="5 4"
              />
              <text
                x={center + 4}
                y={center - 10 * pxPerMeter - 4}
                fill="#22d3ee"
                fontSize="10"
                fontFamily="IBM Plex Mono, monospace"
              >
                10.0m Limit
              </text>

              {/* Residual displacement vectors */}
              {mission.detections.map((d) => {
                const px = center + d.east_error_m * pxPerMeter;
                const py = center - d.north_error_m * pxPerMeter;
                const withinLimit = d.positional_error_m <= 10.0;
                return (
                  <g
                    key={d.detection_id}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredDet(d)}
                    onMouseLeave={() => setHoveredDet(null)}
                  >
                    <line
                      x1={center}
                      y1={center}
                      x2={px}
                      y2={py}
                      stroke={withinLimit ? 'rgba(16, 185, 129, 0.4)' : 'rgba(239, 68, 68, 0.5)'}
                      strokeWidth={1.2}
                    />
                    <circle
                      cx={px}
                      cy={py}
                      r={hoveredDet?.detection_id === d.detection_id ? 6 : 4}
                      fill={withinLimit ? '#10b981' : '#ef4444'}
                      stroke="#07090E"
                      strokeWidth={1}
                    />
                  </g>
                );
              })}

              {/* Origin Crosshair */}
              <circle cx={center} cy={center} r={3.5} fill="#f8fafc" />
              <text x={plotSize - 38} y={center - 6} fill="#64748b" fontSize="10" fontFamily="IBM Plex Mono, monospace">
                +E (m)
              </text>
              <text x={center + 6} y={24} fill="#64748b" fontSize="10" fontFamily="IBM Plex Mono, monospace">
                +N (m)
              </text>
            </svg>
          </div>

          <div className="mt-3 text-xs font-mono text-slate-300 h-5">
            {hoveredDet
              ? `${hoveredDet.detection_id} (${hoveredDet.object_class}): ΔE ${hoveredDet.east_error_m.toFixed(
                  2
                )}m, ΔN ${hoveredDet.north_error_m.toFixed(2)}m · Total ${hoveredDet.positional_error_m.toFixed(
                  2
                )}m`
              : 'Hover any point to inspect ENU displacement vector'}
          </div>
        </div>

        {/* Per-Class & Per-Detection Error Breakdown */}
        <div className="lg:col-span-7 bg-[#0E141F] border border-slate-800 rounded-lg p-4 flex flex-col gap-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Positional Error Distribution by Object Class
            </h3>
            <p className="text-xs text-slate-400 mb-3">
              Computed via local ENU / UTM geodesic projection ({m.positioning_system}{' '}
              {m.signal_bands} {m.service_mode}) against{' '}
              {m.telemetry_source === 'synthetic_benchmark'
                ? 'synthetic benchmark ground truth'
                : 'live telemetry reference'}
            </p>
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-4 font-medium">Object Class</th>
                  <th className="py-2 px-3 font-medium text-right">Samples</th>
                  <th className="py-2 px-3 font-medium text-right">Mean Error</th>
                  <th className="py-2 px-3 font-medium text-right">Median Error</th>
                  <th className="py-2 pl-3 font-medium text-right">Max Error</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {m.per_class.map((c) => (
                  <tr key={c.object_class}>
                    <td className="py-2 pr-4 capitalize text-slate-200 font-medium">
                      {c.object_class.replace('_', ' ')}
                    </td>
                    <td className="py-2 px-3 font-mono text-right text-slate-300">{c.count}</td>
                    <td
                      className={`py-2 px-3 font-mono text-right ${
                        c.mean_error_m <= 10 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {c.mean_error_m.toFixed(2)} m
                    </td>
                    <td className="py-2 px-3 font-mono text-right text-slate-200">
                      {c.median_error_m.toFixed(2)} m
                    </td>
                    <td className="py-2 pl-3 font-mono text-right text-amber-300">
                      {c.max_error_m.toFixed(2)} m
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="border-t border-slate-800 pt-4 flex-1 flex flex-col min-h-0">
            <h3 className="text-sm font-semibold text-slate-100 mb-2">
              Predicted vs. Ground-Truth Coordinate Audit
            </h3>
            <div className="overflow-y-auto max-h-60">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 bg-[#0E141F] border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="py-1.5 pr-3 font-medium">ID</th>
                    <th className="py-1.5 px-2 font-medium">Predicted (Lat, Lon)</th>
                    <th className="py-1.5 px-2 font-medium">Ground Truth (Lat, Lon)</th>
                    <th className="py-1.5 px-2 font-medium text-right">Slant Range</th>
                    <th className="py-1.5 pl-2 font-medium text-right">Error (m)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {mission.detections.map((d) => (
                    <tr key={d.detection_id} className="hover:bg-slate-900/40">
                      <td className="py-1.5 pr-3 font-mono text-cyan-300">{d.detection_id}</td>
                      <td className="py-1.5 px-2 font-mono text-slate-200">
                        {d.latitude.toFixed(6)}, {d.longitude.toFixed(6)}
                      </td>
                      <td className="py-1.5 px-2 font-mono text-slate-400">
                        {d.gt_lat.toFixed(6)}, {d.gt_lon.toFixed(6)}
                      </td>
                      <td className="py-1.5 px-2 font-mono text-right text-slate-300">
                        {d.ray_slant_range_m.toFixed(1)} m
                      </td>
                      <td
                        className={`py-1.5 pl-2 font-mono text-right ${
                          d.positional_error_m <= 10 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {d.positional_error_m.toFixed(2)} m
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
