import React, { useEffect, useState } from 'react';
import { Check, Copy, Terminal, X } from 'lucide-react';

interface PythonModuleFile {
  filename: string;
  content: string;
}

interface PythonModulesModalProps {
  open: boolean;
  onClose: () => void;
}

const TERMINAL_COMMANDS = `# 1. Create virtual environment & install dependencies
cd python_system
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

# 2. Generate multimodal synthetic disaster dataset (UAV + Telemetry + GeoTIFF + GIS)
python data_pipeline.py

# 3. Run photogrammetric georeferencing & <= 10.0m MPE compliance check
python -c "
import json, pandas as pd, geopandas as gpd
from pathlib import Path
from georef_engine import evaluate_georeferencing_accuracy, export_detections
from vision_edge import EdgeDisasterDetector
tel = pd.read_csv('data/sample_mission/uav/telemetry.csv')
gt = gpd.read_file('data/sample_mission/ground_truth/ground_truth.geojson')
det = EdgeDisasterDetector(use_fp16=True)
enriched, rep = det.infer_and_annotate_video(Path('data/sample_mission/uav/raw_uav.mp4'), tel, gt.drop(columns=['geometry']).to_dict('records'))
pred, _, _ = export_detections(enriched)
print('Edge Benchmark:', rep)
print('Accuracy Report:', json.dumps(evaluate_georeferencing_accuracy(pred, gt), indent=2))
"

# 4. Launch Streamlit Post-Mission Command Dashboard
streamlit run app.py --server.port 8501`;

export const PythonModulesModal: React.FC<PythonModulesModalProps> = ({ open, onClose }) => {
  const [modules, setModules] = useState<PythonModuleFile[]>([]);
  const [activeFile, setActiveFile] = useState<string>('CLI_COMMANDS');
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || modules.length > 0) return;
    let active = true;
    setLoading(true);
    setLoadError(null);
    fetch('/api/python-modules')
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => {
        if (active && Array.isArray(data.modules)) {
          setModules(data.modules);
        }
      })
      .catch(() => {
        if (active) setLoadError('Unable to load Python module sources from backend.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, modules.length]);

  if (!open) return null;

  const activeContent =
    activeFile === 'CLI_COMMANDS'
      ? TERMINAL_COMMANDS
      : modules.find((m) => m.filename === activeFile)?.content ?? '';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeContent);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="bg-[#0E141F] border border-slate-700 rounded-lg w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Terminal className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Python Architecture &amp; CLI Execution Guide (`python_system/`)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded hover:bg-slate-800"
            aria-label="Close Python Modules Modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-col md:flex-row flex-1 min-h-0">
          {/* File Selector */}
          <div className="w-full md:w-60 border-b md:border-b-0 md:border-r border-slate-800 bg-[#07090E] p-3 space-y-1 overflow-y-auto shrink-0">
            <button
              type="button"
              onClick={() => setActiveFile('CLI_COMMANDS')}
              className={`w-full text-left px-3 py-2 rounded text-xs font-mono transition-colors ${
                activeFile === 'CLI_COMMANDS'
                  ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/40'
                  : 'text-slate-300 hover:bg-slate-900'
              }`}
            >
              Terminal Commands
            </button>
            <div className="pt-2 pb-1 px-2 text-xs text-slate-500">Python Modules</div>
            {loading && <div className="px-3 py-2 text-xs text-slate-500">Loading modules...</div>}
            {loadError && <div className="px-3 py-2 text-xs text-rose-300">{loadError}</div>}
            {modules.map((m) => (
              <button
                key={m.filename}
                type="button"
                onClick={() => setActiveFile(m.filename)}
                className={`w-full text-left px-3 py-2 rounded text-xs font-mono transition-colors ${
                  activeFile === m.filename
                    ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/40'
                    : 'text-slate-300 hover:bg-slate-900'
                }`}
              >
                {m.filename}
              </button>
            ))}
          </div>

          {/* Code Viewer */}
          <div className="flex-1 flex flex-col min-w-0 bg-[#07090E]">
            <div className="px-4 py-2 border-b border-slate-800 flex items-center justify-between text-xs">
              <span className="font-mono text-slate-300">
                {activeFile === 'CLI_COMMANDS' ? 'bash — Setup & Benchmark' : `python_system/${activeFile}`}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="flex items-center gap-1.5 px-3 py-1 bg-slate-900 border border-slate-700 rounded text-slate-200 hover:bg-slate-800 transition-colors"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="p-4 text-xs font-mono text-slate-200 overflow-auto flex-1 leading-relaxed">
              {activeContent}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
