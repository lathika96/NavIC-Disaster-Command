import React, { useMemo } from 'react';
import { Download, FileJson, FileSpreadsheet } from 'lucide-react';
import type { CalibrationConfig } from '../engine/types.ts';

interface DownloadBarProps {
  calibration: CalibrationConfig;
  scenarioTitle: string;
  regionName: string;
}

export const DownloadBar: React.FC<DownloadBarProps> = ({
  calibration,
  scenarioTitle,
  regionName,
}) => {
  const queryString = useMemo(() => {
    const params = new URLSearchParams({
      scenario_id: calibration.scenario_id,
      pitch_bias_deg: String(calibration.pitch_bias_deg),
      roll_bias_deg: String(calibration.roll_bias_deg),
      dem_bias_m: String(calibration.dem_bias_m),
      navic_jitter_m: String(calibration.navic_jitter_m),
      flood_expansion_factor: String(calibration.flood_expansion_factor),
    });
    return params.toString();
  }, [calibration]);

  return (
    <section
      aria-label="Mission Title and Download Bar"
      className="mb-5 bg-[#0E141F] border border-slate-800 rounded-lg p-4 space-y-3"
    >
      {/* Professional Mission Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-slate-800">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-display font-bold tracking-tight text-slate-100">
            NavIC Disaster Command
          </h1>
          <p className="text-xs font-medium text-cyan-400/90 mt-0.5 leading-relaxed">
            Agentic AI Disaster Assessment &amp; Emergency Response System (ISRO DMSP · NavIC L1/L5/S · NDEM)
          </p>
          <p className="text-[11px] font-mono text-slate-400 mt-0.5">
            {scenarioTitle} · {regionName}
          </p>
        </div>
      </div>

      {/* Direct Download Bar Links */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-slate-300">
          <Download className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span className="font-medium text-slate-200 whitespace-nowrap">
            Download Bar
          </span>
          <span className="text-slate-500 hidden md:inline">·</span>
          <span className="text-slate-400 hidden md:inline">
            Live parameter-synced GIS, accuracy &amp; dispatch exports
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`/api/mission/export/geojson?${queryString}`}
            download="detections.geojson"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#07090E] border border-slate-700 hover:border-cyan-500/60 rounded text-xs font-mono text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <FileJson className="w-3.5 h-3.5 text-cyan-400" />
            detections.geojson
          </a>
          <a
            href={`/api/mission/export/csv?${queryString}`}
            download="detections.csv"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#07090E] border border-slate-700 hover:border-cyan-500/60 rounded text-xs font-mono text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-cyan-400" />
            detections.csv
          </a>
          <a
            href={`/api/mission/export/dispatch?${queryString}`}
            download="dispatch_manifest.json"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#07090E] border border-slate-700 hover:border-cyan-500/60 rounded text-xs font-mono text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <FileJson className="w-3.5 h-3.5 text-amber-400" />
            dispatch_manifest.json
          </a>
          <a
            href={`/api/mission/export/accuracy?${queryString}`}
            download="accuracy_report.json"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#07090E] border border-slate-700 hover:border-cyan-500/60 rounded text-xs font-mono text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <FileJson className="w-3.5 h-3.5 text-emerald-400" />
            accuracy_report.json
          </a>
        </div>
      </div>
    </section>
  );
};
