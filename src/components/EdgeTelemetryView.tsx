import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import type { MissionResult, ObjectClass } from '../engine/types.ts';

interface EdgeTelemetryViewProps {
  mission: MissionResult;
}

const UAV_IMAGE_PATH = '/src/assets/images/uav_aerial_feed_1796096370887.jpg';

const CLASS_COLORS: Record<ObjectClass, string> = {
  person: '#ef4444',
  vehicle: '#f59e0b',
  building: '#06b6d4',
  affected_area: '#a855f7',
};

export const EdgeTelemetryView: React.FC<EdgeTelemetryViewProps> = ({ mission }) => {
  const frames = mission.telemetry_frames;
  const [frameIndex, setFrameIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [filterMode, setFilterMode] = useState<'frame' | 'all'>('all');
  const [imgFailed, setImgFailed] = useState<boolean>(false);
  const [imgReady, setImgReady] = useState<boolean>(false);

  const rawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const annotatedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const uavImgRef = useRef<HTMLImageElement | null>(null);

  // Pick a frame that has detections on initial mount or scenario change
  useEffect(() => {
    const firstActive = mission.detections[0]?.frame_index ?? 0;
    setFrameIndex(firstActive);
    setIsPlaying(false);
  }, [mission.summary.scenario_id, mission.detections]);

  // Preload generated UAV feed image
  useEffect(() => {
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      uavImgRef.current = img;
      setImgReady(true);
      setImgFailed(false);
    };
    img.onerror = () => {
      setImgFailed(true);
    };
    img.src = UAV_IMAGE_PATH;
  }, []);

  // Playback timer synced to simulated 6 FPS telemetry stream
  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setFrameIndex((prev) => (prev + 1) % frames.length);
    }, 260);
    return () => window.clearInterval(timer);
  }, [isPlaying, frames.length]);

  const currentFrame = frames[frameIndex] ?? frames[0];
  const frameDetections = useMemo(
    () => mission.detections.filter((d) => d.frame_index === frameIndex),
    [mission.detections, frameIndex]
  );

  const scenarioId = mission.summary.scenario_id;
  const exportQuery = useMemo(
    () =>
      new URLSearchParams({
        scenario_id: mission.calibration.scenario_id,
        pitch_bias_deg: String(mission.calibration.pitch_bias_deg),
        roll_bias_deg: String(mission.calibration.roll_bias_deg),
        dem_bias_m: String(mission.calibration.dem_bias_m),
        navic_jitter_m: String(mission.calibration.navic_jitter_m),
        flood_expansion_factor: String(mission.calibration.flood_expansion_factor),
      }).toString(),
    [mission.calibration]
  );
  const scenarioStreamTag =
    scenarioId === 'bhuj_seismic_debris'
      ? 'SEISMIC-USAR UAV-EO'
      : scenarioId === 'godavari_cyclone_surge'
      ? 'CYCLONE-SURGE UAV-EO'
      : 'RIVER-FLOOD UAV-EO';

  // Render synchronized Raw vs Annotated UAV frames onto HTML5 canvases
  useEffect(() => {
    const drawScene = (canvas: HTMLCanvasElement | null, annotated: boolean) => {
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const W = canvas.width;
      const H = canvas.height;
      ctx.clearRect(0, 0, W, H);

      // Simulate subtle UAV motion across the aerial imagery
      const progress = frameIndex / Math.max(1, frames.length - 1);
      const panX = (progress - 0.5) * 44;
      const panY = Math.sin(progress * Math.PI * 1.5) * 18;

      if (scenarioId === 'adyar_monsoon_flood' && uavImgRef.current && imgReady && !imgFailed) {
        ctx.save();
        ctx.drawImage(uavImgRef.current, -30 + panX, -20 + panY, W + 60, H + 40);
        ctx.restore();
      } else if (scenarioId === 'bhuj_seismic_debris') {
        // Tailored procedural arid Kutch urban seismic collapse aerial feed
        ctx.save();
        const bgGrad = ctx.createLinearGradient(0, 0, W, H);
        bgGrad.addColorStop(0, '#3a3026');
        bgGrad.addColorStop(0.55, '#4b3e30');
        bgGrad.addColorStop(1, '#2b241d');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, W, H);

        ctx.translate(panX * 0.7, panY * 0.7);
        // Orthogonal urban masonry blocks & arterial roads
        ctx.fillStyle = '#25211d';
        ctx.fillRect(-60, H * 0.44, W + 120, 34);
        ctx.fillRect(W * 0.46, -40, 30, H + 80);

        const blocks = [
          [40, 52, 96, 68, '#7c6a55', false],
          [160, 48, 112, 74, '#6e5c48', true],
          [340, 56, 108, 70, '#85735c', false],
          [480, 44, 118, 78, '#665543', true],
          [54, 224, 110, 80, '#786550', true],
          [190, 232, 92, 66, '#8a7760', false],
          [350, 226, 124, 82, '#695847', true],
          [500, 238, 96, 68, '#7d6b56', false],
        ] as const;

        for (const [bx, by, bw, bh, fill, collapsed] of blocks) {
          ctx.fillStyle = fill;
          ctx.fillRect(bx, by, bw, bh);
          ctx.strokeStyle = 'rgba(20, 16, 12, 0.55)';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(bx, by, bw, bh);

          if (collapsed) {
            // Rubble fracture pattern & dust halo
            ctx.fillStyle = 'rgba(214, 192, 162, 0.22)';
            ctx.beginPath();
            ctx.ellipse(bx + bw * 0.55, by + bh * 0.55, bw * 0.45, bh * 0.4, 0.3, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#1c1712';
            ctx.beginPath();
            ctx.moveTo(bx + 8, by + 10);
            ctx.lineTo(bx + bw * 0.5, by + bh * 0.48);
            ctx.lineTo(bx + bw - 10, by + bh - 12);
            ctx.stroke();
          } else {
            ctx.fillStyle = 'rgba(30, 25, 20, 0.25)';
            ctx.fillRect(bx + 10, by + 10, bw - 20, bh - 20);
          }
        }
        ctx.restore();
      } else if (scenarioId === 'godavari_cyclone_surge') {
        // Tailored procedural coastal delta storm-surge & windfall aerial feed
        ctx.save();
        const bgGrad = ctx.createLinearGradient(0, 0, W, H);
        bgGrad.addColorStop(0, '#0f2537');
        bgGrad.addColorStop(0.5, '#17384d');
        bgGrad.addColorStop(1, '#1d342f');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, W, H);

        ctx.translate(panX * 0.7, panY * 0.7);
        // Coastal embankment & breached causeway
        ctx.fillStyle = '#2c3a32';
        ctx.beginPath();
        ctx.moveTo(-60, H * 0.62);
        ctx.quadraticCurveTo(W * 0.38, H * 0.48, W + 60, H * 0.72);
        ctx.lineTo(W + 60, H + 60);
        ctx.lineTo(-60, H + 60);
        ctx.closePath();
        ctx.fill();

        // Breached causeway road ribbon
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.moveTo(-40, H * 0.52);
        ctx.lineTo(W + 40, H * 0.42);
        ctx.stroke();

        // Surge wave crest arcs
        ctx.strokeStyle = 'rgba(186, 230, 253, 0.28)';
        ctx.lineWidth = 2;
        for (let w = 0; w < 6; w++) {
          const wy = 56 + w * 46 + Math.sin(progress * 6 + w) * 6;
          ctx.beginPath();
          ctx.moveTo(20, wy);
          ctx.bezierCurveTo(W * 0.3, wy - 14, W * 0.65, wy + 16, W - 20, wy - 6);
          ctx.stroke();
        }

        // Coastal roofs / port sheds
        for (const [rx, ry, rw, rh] of [
          [110, 195, 62, 34],
          [260, 175, 72, 38],
          [420, 220, 68, 36],
          [510, 148, 54, 30],
        ]) {
          ctx.fillStyle = '#475569';
          ctx.fillRect(rx, ry, rw, rh);
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = 1;
          ctx.strokeRect(rx, ry, rw, rh);
        }
        ctx.restore();
      } else {
        // Resilient procedural riverine flood fallback
        const grad = ctx.createLinearGradient(0, 0, 0, H);
        grad.addColorStop(0, '#1e293b');
        grad.addColorStop(0.55, '#3b2f24');
        grad.addColorStop(1, '#111827');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = 'rgba(6, 182, 212, 0.14)';
        ctx.fillRect(0, H * 0.35, W, H * 0.35);
      }

      // Subtle sensor telemetry HUD bar inside frame
      ctx.fillStyle = 'rgba(7, 9, 14, 0.78)';
      ctx.fillRect(0, 0, W, 28);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '11px "IBM Plex Mono", monospace';
      ctx.fillText(
        `${annotated ? 'EDGE YOLOv11n-FP16 + NavIC GEOREF' : scenarioStreamTag} | FR ${String(
          frameIndex + 1
        ).padStart(2, '0')}/${frames.length} | ${currentFrame.positioning_system} ${
          currentFrame.signal_bands
        } (${currentFrame.navic_satellites_locked} SV) | ALT ${currentFrame.drone_alt.toFixed(
          1
        )}m | PITCH ${currentFrame.pitch.toFixed(1)}°`,
        10,
        18
      );

      if (!annotated) return;

      // Draw projected bounding boxes, classes, damage severity, and live WGS84 coords
      const scaleX = W / 1280;
      const scaleY = H / 720;

      for (const det of frameDetections) {
        const [x1, y1, x2, y2] = det.bbox_xyxy;
        const bx = x1 * scaleX;
        const by = y1 * scaleY;
        const bw = Math.max(12, (x2 - x1) * scaleX);
        const bh = Math.max(12, (y2 - y1) * scaleY);
        const color = CLASS_COLORS[det.object_class];

        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.strokeRect(bx, by, bw, bh);

        // Ground contact point marker (bottom-center pixel (u, v))
        const uPx = bx + bw / 2;
        const vPx = by + bh;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(uPx, vPx, 3, 0, Math.PI * 2);
        ctx.fill();

        const label = `${det.object_class} · ${det.damage_status} · ${(det.confidence * 100).toFixed(
          0
        )}%`;
        const coordLine = `${det.latitude.toFixed(5)}°N, ${det.longitude.toFixed(5)}°E`;

        ctx.font = '10px "IBM Plex Mono", monospace';
        const labelW = Math.max(ctx.measureText(label).width, ctx.measureText(coordLine).width) + 10;
        const boxY = Math.max(30, by - 30);

        ctx.fillStyle = 'rgba(7, 9, 14, 0.86)';
        ctx.fillRect(bx, boxY, labelW, 28);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.strokeRect(bx, boxY, labelW, 28);

        ctx.fillStyle = '#f8fafc';
        ctx.fillText(label, bx + 5, boxY + 11);
        ctx.fillStyle = '#22d3ee';
        ctx.fillText(coordLine, bx + 5, boxY + 23);
      }
    };

    drawScene(rawCanvasRef.current, false);
    drawScene(annotatedCanvasRef.current, true);
  }, [frameIndex, frames.length, currentFrame, frameDetections, imgReady, imgFailed, scenarioId, scenarioStreamTag]);

  const handleDownloadAnnotatedSnapshot = () => {
    const canvas = annotatedCanvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `annotated_uav_frame_${String(frameIndex + 1).padStart(2, '0')}.png`;
    a.click();
  };

  const visibleDetections = filterMode === 'frame' ? frameDetections : mission.detections;

  return (
    <div className="space-y-6">
      {/* Dual Side-by-Side Raw vs Annotated Video Player */}
      <div className="bg-[#0E141F] border border-slate-800 rounded-lg p-4">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Synchronized UAV Feed &amp; NavIC Edge Detection Stream
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {mission.summary.region_name} · {currentFrame.positioning_system}{' '}
              {currentFrame.signal_bands} {currentFrame.service_mode} · Frame {frameIndex + 1} of{' '}
              {frames.length} · {frameDetections.length} active detections in frame
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFrameIndex((p) => (p - 1 + frames.length) % frames.length)}
              className="p-2 bg-slate-900 border border-slate-700 rounded-md text-slate-200 hover:bg-slate-800 transition-colors"
              title="Previous Frame"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              className="flex items-center gap-2 px-4 py-2 bg-cyan-500 text-slate-950 font-medium text-xs rounded-md hover:bg-cyan-400 transition-colors whitespace-nowrap shrink-0"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {isPlaying ? 'Pause Stream' : 'Play Stream'}
            </button>
            <button
              type="button"
              onClick={() => setFrameIndex((p) => (p + 1) % frames.length)}
              className="p-2 bg-slate-900 border border-slate-700 rounded-md text-slate-200 hover:bg-slate-800 transition-colors"
              title="Next Frame"
            >
              <SkipForward className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleDownloadAnnotatedSnapshot}
              className="flex items-center gap-1.5 px-3 py-2 bg-slate-900 border border-slate-700 text-slate-200 text-xs font-medium rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Save Annotated Frame
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mt-4">
          <div className="border border-slate-800 rounded-md overflow-hidden bg-slate-950">
            <div className="px-3 py-1.5 bg-slate-900/70 border-b border-slate-800 flex items-center justify-between text-xs text-slate-300">
              <span>
                {scenarioId === 'adyar_monsoon_flood'
                  ? 'Raw UAV Electro-Optical Feed'
                  : scenarioId === 'godavari_cyclone_surge'
                  ? 'Procedural Cyclone Surge UAV Feed'
                  : 'Procedural Seismic Urban UAV Feed'}
              </span>
              <span className="font-mono text-slate-400">1280 × 720 · 6.0 FPS</span>
            </div>
            <canvas ref={rawCanvasRef} width={640} height={360} className="w-full h-auto block" />
          </div>

          <div className="border border-slate-800 rounded-md overflow-hidden bg-slate-950">
            <div className="px-3 py-1.5 bg-slate-900/70 border-b border-slate-800 flex items-center justify-between text-xs text-slate-300">
              <span>Annotated Edge Output (annotated_uav.mp4)</span>
              <span className="font-mono text-cyan-400">TensorRT FP16 · 8.4 ms</span>
            </div>
            <canvas
              ref={annotatedCanvasRef}
              width={640}
              height={360}
              className="w-full h-auto block"
            />
          </div>
        </div>

        {/* Scrubber + Live Frame Telemetry */}
        <div className="mt-4 pt-3 border-t border-slate-800 space-y-3">
          <div className="flex items-center gap-4">
            <span className="text-xs font-mono text-slate-400 whitespace-nowrap">
              Timeline Scrubber
            </span>
            <input
              type="range"
              min={0}
              max={frames.length - 1}
              value={frameIndex}
              onChange={(e) => setFrameIndex(Number(e.target.value))}
              className="w-full accent-cyan-500 cursor-pointer"
            />
            <span className="text-xs font-mono text-slate-200 whitespace-nowrap">
              {currentFrame.timestamp.slice(11, 19)} UTC
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 text-xs">
            <div className="bg-[#07090E] border border-slate-800/80 rounded px-3 py-2">
              <div className="text-slate-400">Positioning</div>
              <div className="font-mono text-cyan-300 mt-0.5">
                {currentFrame.positioning_system} ({currentFrame.signal_bands})
              </div>
              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                {currentFrame.service_mode} · {currentFrame.navic_satellites_locked} SV · HDOP{' '}
                {currentFrame.navic_hdop.toFixed(2)}
              </div>
            </div>
            <div className="bg-[#07090E] border border-slate-800/80 rounded px-3 py-2">
              <div className="text-slate-400">NavIC Latitude</div>
              <div className="font-mono text-slate-100 mt-0.5">
                {currentFrame.drone_lat.toFixed(6)}°
              </div>
            </div>
            <div className="bg-[#07090E] border border-slate-800/80 rounded px-3 py-2">
              <div className="text-slate-400">NavIC Longitude</div>
              <div className="font-mono text-slate-100 mt-0.5">
                {currentFrame.drone_lon.toFixed(6)}°
              </div>
            </div>
            <div className="bg-[#07090E] border border-slate-800/80 rounded px-3 py-2">
              <div className="text-slate-400">Altitude / DEM</div>
              <div className="font-mono text-slate-100 mt-0.5">
                {currentFrame.drone_alt.toFixed(1)} / {currentFrame.dem_ground_alt.toFixed(1)} m
              </div>
            </div>
            <div className="bg-[#07090E] border border-slate-800/80 rounded px-3 py-2">
              <div className="text-slate-400">Gimbal Pitch</div>
              <div className="font-mono text-slate-100 mt-0.5">
                {(currentFrame.pitch + mission.calibration.pitch_bias_deg).toFixed(2)}°
              </div>
            </div>
            <div className="bg-[#07090E] border border-slate-800/80 rounded px-3 py-2">
              <div className="text-slate-400">Roll / Yaw</div>
              <div className="font-mono text-slate-100 mt-0.5">
                {(currentFrame.roll + mission.calibration.roll_bias_deg).toFixed(1)}° /{' '}
                {currentFrame.yaw.toFixed(1)}°
              </div>
            </div>
            <div className="bg-[#07090E] border border-slate-800/80 rounded px-3 py-2">
              <div className="text-slate-400">Focal / Source</div>
              <div className="font-mono text-slate-100 mt-0.5">
                fx {currentFrame.intrinsics.fx} px
              </div>
              <div className="text-[11px] font-mono text-amber-300 mt-0.5">
                {currentFrame.telemetry_source === 'synthetic_benchmark'
                  ? 'Synthetic Benchmark'
                  : 'Live Telemetry'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Embedded GPU Optimization Benchmarks */}
      <div className="bg-[#0E141F] border border-slate-800 rounded-lg p-4">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Embedded GPU Edge Inference Benchmarks
            </h3>
            <p className="text-xs text-slate-400">
              Real-time latency, throughput, and memory footprint across quantized edge runtimes
            </p>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={`/api/mission/export/geojson?${exportQuery}`}
              download="detections.geojson"
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 border border-slate-700 text-xs font-medium text-slate-200 rounded-md hover:bg-slate-800 transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-cyan-400" />
              detections.geojson
            </a>
            <a
              href={`/api/mission/export/csv?${exportQuery}`}
              download="detections.csv"
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 border border-slate-700 text-xs font-medium text-slate-200 rounded-md hover:bg-slate-800 transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-cyan-400" />
              detections.csv
            </a>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2 pr-4 font-medium">Runtime &amp; Model</th>
                <th className="py-2 px-3 font-medium">Precision</th>
                <th className="py-2 px-3 font-medium">Target Embedded Platform</th>
                <th className="py-2 px-3 font-medium text-right">Latency (ms/frame)</th>
                <th className="py-2 px-3 font-medium text-right">Throughput (FPS)</th>
                <th className="py-2 px-3 font-medium text-right">Memory (MB)</th>
                <th className="py-2 pl-3 font-medium text-right">mAP@50</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {mission.edge_benchmarks.map((b) => (
                <tr key={`${b.runtime}-${b.precision}`} className="hover:bg-slate-900/40">
                  <td className="py-2.5 pr-4 font-medium text-slate-200">{b.runtime}</td>
                  <td className="py-2.5 px-3 font-mono text-cyan-400">{b.precision}</td>
                  <td className="py-2.5 px-3 text-slate-300">{b.target_device}</td>
                  <td className="py-2.5 px-3 font-mono text-right text-slate-100">
                    {b.inference_latency_ms.toFixed(1)} ms
                  </td>
                  <td className="py-2.5 px-3 font-mono text-right text-emerald-400">
                    {b.throughput_fps.toFixed(1)} FPS
                  </td>
                  <td className="py-2.5 px-3 font-mono text-right text-slate-300">
                    {b.memory_footprint_mb} MB
                  </td>
                  <td className="py-2.5 pl-3 font-mono text-right text-slate-200">
                    {b.map50_score.toFixed(3)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Georeferenced Detections Schema Table */}
      <div className="bg-[#0E141F] border border-slate-800 rounded-lg p-4">
        <div className="flex items-center justify-between gap-4 mb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              NavIC Georeferenced Detection Ledger
            </h3>
            <p className="text-xs text-slate-400">
              Showing {visibleDetections.length} records ({mission.summary.positioning_system}{' '}
              {mission.summary.signal_bands} {mission.summary.service_mode} ·{' '}
              {mission.summary.telemetry_source === 'synthetic_benchmark'
                ? 'Synthetic Benchmark'
                : 'Live Telemetry'}
              ) · Click a row to jump to its UAV frame
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-[#07090E] border border-slate-800 rounded-md">
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`px-3 py-1 text-xs rounded transition-colors ${
                filterMode === 'all'
                  ? 'bg-slate-800 text-slate-100 font-medium'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              All ({mission.detections.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('frame')}
              className={`px-3 py-1 text-xs rounded transition-colors ${
                filterMode === 'frame'
                  ? 'bg-slate-800 text-slate-100 font-medium'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Current Frame ({frameDetections.length})
            </button>
          </div>
        </div>

        <div className="overflow-x-auto max-h-72 overflow-y-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 bg-[#0E141F] border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-2 pr-3 font-medium">ID</th>
                <th className="py-2 px-3 font-medium">Class</th>
                <th className="py-2 px-3 font-medium">Damage Status</th>
                <th className="py-2 px-3 font-medium">Sensor</th>
                <th className="py-2 px-3 font-medium text-right">Latitude</th>
                <th className="py-2 px-3 font-medium text-right">Longitude</th>
                <th className="py-2 px-3 font-medium text-right">Conf</th>
                <th className="py-2 pl-3 font-medium text-right">Pos. Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {visibleDetections.map((d) => (
                <tr
                  key={d.detection_id}
                  onClick={() => setFrameIndex(d.frame_index)}
                  className={`cursor-pointer transition-colors ${
                    d.frame_index === frameIndex ? 'bg-cyan-500/10' : 'hover:bg-slate-900/50'
                  }`}
                >
                  <td className="py-2 pr-3 font-mono text-cyan-300">{d.detection_id}</td>
                  <td className="py-2 px-3 capitalize text-slate-200">{d.object_class.replace('_', ' ')}</td>
                  <td className="py-2 px-3 text-slate-300">{d.damage_status.replace('_', ' ')}</td>
                  <td className="py-2 px-3 font-mono text-slate-400">{d.source_sensor}</td>
                  <td className="py-2 px-3 font-mono text-right text-slate-100">
                    {d.latitude.toFixed(6)}
                  </td>
                  <td className="py-2 px-3 font-mono text-right text-slate-100">
                    {d.longitude.toFixed(6)}
                  </td>
                  <td className="py-2 px-3 font-mono text-right text-slate-300">
                    {(d.confidence * 100).toFixed(1)}%
                  </td>
                  <td
                    className={`py-2 pl-3 font-mono text-right ${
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
  );
};
