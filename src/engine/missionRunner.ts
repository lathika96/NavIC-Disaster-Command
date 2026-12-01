import { runMultiAgentPipeline } from './agentOrchestrator.ts';
import { generateSyntheticMissionDataset } from './dataPipeline.ts';
import { georeferenceAndEvaluate } from './georefEngine.ts';
import { assessRoadPassability, planAllAccessibleRoutes } from './spatialRouter.ts';
import type { CalibrationConfig, MissionResult } from './types.ts';

export const DEFAULT_CALIBRATION: CalibrationConfig = {
  scenario_id: 'adyar_monsoon_flood',
  pitch_bias_deg: 0.0,
  roll_bias_deg: 0.0,
  dem_bias_m: 0.0,
  navic_jitter_m: 1.8,
  flood_expansion_factor: 1.0,
};

export function executeMissionPipeline(
  partialConfig?: Partial<CalibrationConfig>
): MissionResult {
  const calibration: CalibrationConfig = {
    ...DEFAULT_CALIBRATION,
    ...partialConfig,
  };

  // Module 1: Multimodal Data Ingestion & Synthetic Demo Generator
  const dataset = generateSyntheticMissionDataset(calibration);

  // Module 3: Photogrammetric Georeferencing & <=10m MPE Validator
  const { detections, metrics } = georeferenceAndEvaluate(
    dataset.raw_detections,
    dataset.telemetry_frames,
    calibration
  );

  // Module 4: Spatial Reasoning & Accessible Route Planning
  const evaluatedRoads = assessRoadPassability(
    dataset.road_segments,
    dataset.flood_polygons
  );
  const { routes, sectorProximity } = planAllAccessibleRoutes(
    dataset.depots,
    dataset.population_cells,
    dataset.road_nodes,
    evaluatedRoads,
    dataset.facilities
  );

  // Module 5: 5-Agent Collaborative Decision-Support Pipeline
  const { sectorAssessments, agentTrace, dispatchManifest } = runMultiAgentPipeline({
    summary: dataset.summary,
    calibration,
    accuracyMetrics: metrics,
    detections,
    floodPolygons: dataset.flood_polygons,
    roadSegments: evaluatedRoads,
    facilities: dataset.facilities,
    depots: dataset.depots,
    populationCells: dataset.population_cells,
    routes,
    sectorProximity,
  });

  return {
    summary: dataset.summary,
    calibration,
    telemetry_frames: dataset.telemetry_frames,
    detections,
    accuracy_metrics: metrics,
    edge_benchmarks: dataset.edge_benchmarks,
    flood_polygons: dataset.flood_polygons,
    road_nodes: dataset.road_nodes,
    road_segments: evaluatedRoads,
    facilities: dataset.facilities,
    depots: dataset.depots,
    population_cells: dataset.population_cells,
    routes,
    sector_assessments: sectorAssessments,
    agent_trace: agentTrace,
    dispatch_manifest: dispatchManifest,
  };
}
