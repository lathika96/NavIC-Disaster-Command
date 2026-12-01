import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { detectionsToCSV, detectionsToGeoJSON } from './src/engine/georefEngine.ts';
import { DEFAULT_CALIBRATION, executeMissionPipeline } from './src/engine/missionRunner.ts';
import type { CalibrationConfig, ScenarioId } from './src/engine/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const VALID_SCENARIOS = new Set<ScenarioId>([
  'adyar_monsoon_flood',
  'godavari_cyclone_surge',
  'bhuj_seismic_debris',
]);

function clampNumber(val: unknown, fallback: number, min: number, max: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function parseCalibration(raw: Record<string, unknown>): CalibrationConfig {
  const scenarioRaw = String(raw.scenario_id ?? DEFAULT_CALIBRATION.scenario_id) as ScenarioId;
  return {
    scenario_id: VALID_SCENARIOS.has(scenarioRaw) ? scenarioRaw : DEFAULT_CALIBRATION.scenario_id,
    pitch_bias_deg: clampNumber(raw.pitch_bias_deg, DEFAULT_CALIBRATION.pitch_bias_deg, -10, 10),
    roll_bias_deg: clampNumber(raw.roll_bias_deg, DEFAULT_CALIBRATION.roll_bias_deg, -10, 10),
    dem_bias_m: clampNumber(raw.dem_bias_m, DEFAULT_CALIBRATION.dem_bias_m, -25, 25),
    navic_jitter_m: clampNumber(
      raw.navic_jitter_m ?? raw.gnss_jitter_m,
      DEFAULT_CALIBRATION.navic_jitter_m,
      0.2,
      8.0
    ),
    flood_expansion_factor: clampNumber(
      raw.flood_expansion_factor,
      DEFAULT_CALIBRATION.flood_expansion_factor,
      0.5,
      1.6
    ),
  };
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  let latestCalibration: CalibrationConfig = { ...DEFAULT_CALIBRATION };
  let latestMission = executeMissionPipeline(latestCalibration);

  app.get('/api/mission', (_req, res) => {
    res.json(latestMission);
  });

  app.post('/api/mission/run', (req, res) => {
    try {
      const nextConfig = parseCalibration(req.body ?? {});
      latestCalibration = nextConfig;
      latestMission = executeMissionPipeline(nextConfig);
      res.json(latestMission);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to execute mission pipeline',
      });
    }
  });

  app.get('/api/mission/export/geojson', (req, res) => {
    const config = Object.keys(req.query).length > 0 ? parseCalibration(req.query) : latestCalibration;
    const result = Object.keys(req.query).length > 0 ? executeMissionPipeline(config) : latestMission;
    const geojson = detectionsToGeoJSON(result.detections);
    res.setHeader('Content-Type', 'application/geo+json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="detections.geojson"');
    res.send(geojson);
  });

  app.get('/api/mission/export/csv', (req, res) => {
    const config = Object.keys(req.query).length > 0 ? parseCalibration(req.query) : latestCalibration;
    const result = Object.keys(req.query).length > 0 ? executeMissionPipeline(config) : latestMission;
    const csv = detectionsToCSV(result.detections);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="detections.csv"');
    res.send(csv);
  });

  app.get('/api/mission/export/dispatch', (req, res) => {
    const result =
      Object.keys(req.query).length > 0
        ? executeMissionPipeline(parseCalibration(req.query))
        : latestMission;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="dispatch_manifest.json"');
    res.send(
      JSON.stringify(
        {
          positioning_system: result.summary.positioning_system,
          signal_bands: result.summary.signal_bands,
          service_mode: result.summary.service_mode,
          telemetry_source: result.summary.telemetry_source,
          scenario: result.summary,
          sector_assessments: result.sector_assessments,
          agent_trace: result.agent_trace,
          dispatch_manifest: result.dispatch_manifest,
        },
        null,
        2
      )
    );
  });

  app.get('/api/mission/export/accuracy', (req, res) => {
    const result =
      Object.keys(req.query).length > 0
        ? executeMissionPipeline(parseCalibration(req.query))
        : latestMission;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="accuracy_report.json"');
    res.send(
      JSON.stringify(
        {
          positioning_system: result.summary.positioning_system,
          signal_bands: result.summary.signal_bands,
          service_mode: result.summary.service_mode,
          telemetry_source: result.summary.telemetry_source,
          coverage_context: result.summary.coverage_context,
          scenario: result.summary,
          calibration: result.calibration,
          accuracy_metrics: result.accuracy_metrics,
        },
        null,
        2
      )
    );
  });

  app.get('/api/python-modules', (_req, res) => {
    const pyDir = path.resolve(__dirname, 'python_system');
    const orderedFiles = [
      'requirements.txt',
      'data_pipeline.py',
      'vision_edge.py',
      'georef_engine.py',
      'spatial_router.py',
      'agent_orchestrator.py',
      'app.py',
    ];
    const modules = orderedFiles
      .filter((fname) => fs.existsSync(path.join(pyDir, fname)))
      .map((fname) => ({
        filename: fname,
        content: fs.readFileSync(path.join(pyDir, fname), 'utf-8'),
      }));
    res.json({ modules });
  });

  app.post('/api/mission/search-grounding', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured in server secrets. Configure it in Settings > Secrets to enable Search Grounding.',
      });
      return;
    }

    const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    const query =
      rawQuery ||
      `Latest IMD weather alerts, flood/cyclone status, and NDMA emergency response protocols for ${latestMission.summary.region_name}`;

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const prompt = [
        `Active Disaster Scenario: ${latestMission.summary.scenario_title}`,
        `Region: ${latestMission.summary.region_name} (${latestMission.summary.center_lat.toFixed(4)}°N, ${latestMission.summary.center_lon.toFixed(4)}°E)`,
        `Operator Query: ${query}`,
        'Provide a concise, factual operational intelligence brief citing real-world meteorological/hydrological context, regional emergency agencies (IMD, NDMA, SDRF, NDRF, ISRO DMSP/NRSC Bhuvan), and actionable field precautions in under 180 words.',
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
          systemInstruction:
            'You are an emergency operations intelligence analyst supporting ISRO DMSP and NDEM command teams. Be concise, factual, and strictly grounded in search results.',
        },
      });

      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const sources = chunks
        .map((c) => c.web)
        .filter((w): w is { uri: string; title: string } => Boolean(w?.uri))
        .map((w) => ({
          uri: w.uri,
          title: w.title || w.uri,
        }));

      res.json({
        model: 'gemini-4-hydrogen',
        query,
        brief: response.text ?? 'No briefing returned.',
        sources,
      });
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Search Grounding request failed';
      let cleanMsg = rawMsg;
      let status = 502;
      try {
        const parsed = JSON.parse(rawMsg);
        if (parsed?.error?.code === 429) {
          status = 429;
          cleanMsg =
            'Gemini Search Grounding quota exceeded (429). Select a billing-enabled API key in Settings > Secrets to increase quota.';
        } else if (parsed?.error?.message) {
          cleanMsg = parsed.error.message;
        }
      } catch {
        // keep rawMsg
      }
      res.status(status).json({ error: cleanMsg });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    app.use(express.static(distDir));
    app.all('/api/*', (_req, res) => {
      res.status(404).json({ error: 'API endpoint not found' });
    });
    app.get('*', (_req, res) => {
      if (!fs.existsSync(indexHtmlPath)) {
        res.status(503).send('Production build not found. Run npm run build before starting in production mode.');
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`NDEM DMSP Command server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
