export type ObjectClass = 'person' | 'vehicle' | 'building' | 'affected_area';

export type DamageStatus =
  | 'intact'
  | 'minor_damage'
  | 'major_damage'
  | 'destroyed'
  | 'flooded_blocked';

export type PriorityTier = 'P1 - Critical' | 'P2 - High' | 'P3 - Medium' | 'P4 - Low';

export type ScenarioId = 'adyar_monsoon_flood' | 'godavari_cyclone_surge' | 'bhuj_seismic_debris';

export interface CameraIntrinsics {
  fx: number;
  fy: number;
  cx: number;
  cy: number;
  width: number;
  height: number;
  k1: number;
  k2: number;
}

export type PositioningSystem = 'NavIC';
export type NavicSignalBands = 'L1/L5/S';
export type TelemetrySourceMode = 'synthetic_benchmark' | 'live_telemetry';

export interface TelemetryFrame {
  frame_index: number;
  timestamp: string;
  positioning_system: PositioningSystem;
  signal_bands: NavicSignalBands;
  service_mode: 'SPS';
  navic_satellites_locked: number;
  navic_hdop: number;
  telemetry_source: TelemetrySourceMode;
  drone_lat: number;
  drone_lon: number;
  drone_alt: number; // MSL metres
  dem_ground_alt: number; // Terrain elevation MSL metres
  roll: number; // degrees
  pitch: number; // degrees (-90 = nadir, -35 = forward oblique)
  yaw: number; // degrees clockwise from North
  intrinsics: CameraIntrinsics;
}

export interface RawDetection {
  detection_id: string;
  frame_index: number;
  timestamp: string;
  object_class: ObjectClass;
  damage_status: DamageStatus;
  bbox_xyxy: [number, number, number, number]; // [x1, y1, x2, y2] in image pixels
  confidence: number;
  sector_id: string;
  gt_lat: number;
  gt_lon: number;
  gt_alt: number;
  source_sensor: 'UAV-EO' | 'SAR-Change' | 'Optical-MultiTemporal';
}

export interface GeoreferencedDetection extends RawDetection {
  positioning_system: PositioningSystem;
  signal_bands: NavicSignalBands;
  telemetry_source: TelemetrySourceMode;
  latitude: number;
  longitude: number;
  altitude: number;
  positional_error_m: number;
  bearing_error_deg: number;
  east_error_m: number;
  north_error_m: number;
  ray_slant_range_m: number;
}

export interface ClassAccuracyStats {
  object_class: ObjectClass;
  count: number;
  mean_error_m: number;
  median_error_m: number;
  max_error_m: number;
}

export interface AccuracyMetrics {
  positioning_system: PositioningSystem;
  signal_bands: NavicSignalBands;
  service_mode: 'SPS';
  telemetry_source: TelemetrySourceMode;
  coverage_context: string;
  sample_count: number;
  mean_positional_error_m: number;
  median_error_m: number;
  p95_error_m: number;
  max_error_m: number;
  rmse_m: number;
  threshold_m: number;
  compliant: boolean;
  per_class: ClassAccuracyStats[];
}

export interface EdgeBenchmark {
  runtime: string;
  precision: 'FP16' | 'INT8' | 'FP32';
  target_device: string;
  inference_latency_ms: number;
  throughput_fps: number;
  memory_footprint_mb: number;
  map50_score: number;
}

export interface FloodPolygon {
  id: string;
  name: string;
  hazard_type: 'inundation' | 'debris_field' | 'structural_collapse';
  severity: 'severe' | 'moderate';
  water_depth_m: number;
  sar_backscatter_db: number;
  ndwi_index: number;
  coordinates: [number, number][]; // [lon, lat]
}

export interface RoadNode {
  id: string;
  lat: number;
  lon: number;
  label?: string;
}

export interface RoadSegment {
  id: string;
  name: string;
  from: string;
  to: string;
  road_type: 'arterial' | 'bridge' | 'local' | 'highway';
  length_m: number;
  coords: [number, number][]; // [[lon, lat], ...]
  status: 'passable' | 'flooded_blocked' | 'collapsed_blocked';
  blocked_by_hazard_id?: string;
}

export interface Facility {
  id: string;
  name: string;
  type: 'hospital' | 'shelter' | 'substation' | 'bridge_checkpoint';
  lat: number;
  lon: number;
  capacity: number;
  operational_status: 'operational' | 'strained' | 'at_risk';
}

export interface EmergencyDepot {
  id: string;
  name: string;
  lat: number;
  lon: number;
  node_id: string;
  resources: {
    rescue_boats: number;
    ambulances: number;
    ndrf_squads: number;
    relief_kits: number;
  };
}

export interface PopulationCell {
  sector_id: string;
  sector_name: string;
  center_lat: number;
  center_lon: number;
  node_id: string;
  population: number;
  vulnerable_density_per_km2: number;
  bounds: [number, number][]; // [lon, lat]
}

export interface AccessibleRoute {
  route_id: string;
  from_depot_id: string;
  from_depot_name: string;
  to_sector_id: string;
  to_sector_name: string;
  reachable: boolean;
  total_distance_m: number;
  eta_minutes: number;
  road_segment_ids: string[];
  path_coords: [number, number][]; // [lon, lat]
  avoided_blocked_segments: string[];
}

export interface SectorAssessment {
  sector_id: string;
  sector_name: string;
  center_lat: number;
  center_lon: number;
  population: number;
  person_count: number;
  vehicle_count: number;
  damaged_buildings: number;
  destroyed_buildings: number;
  flooded_road_links: number;
  isolated: boolean;
  nearest_hospital_name: string;
  nearest_hospital_dist_m: number;
  nearest_shelter_name: string;
  nearest_shelter_dist_m: number;
  criticality_score: number;
  priority_tier: PriorityTier;
  score_breakdown: {
    life_risk: number;
    isolation_penalty: number;
    damage_index: number;
    facility_vulnerability: number;
  };
  rationale: string;
}

export interface AgentTraceStep {
  agent_number: 1 | 2 | 3 | 4 | 5;
  agent_name: string;
  role_summary: string;
  status_badge: string;
  status_tone: 'nominal' | 'warning' | 'critical';
  execution_ms: number;
  input_keys: string[];
  output_summary: string;
  key_findings: string[];
  structured_payload: Record<string, unknown>;
}

export interface DispatchOrder {
  dispatch_id: string;
  priority_tier: PriorityTier;
  sector_id: string;
  sector_name: string;
  target_coords: [number, number]; // [lat, lon]
  assigned_depot_id: string;
  assigned_depot_name: string;
  allocated_assets: {
    rescue_boats: number;
    ambulances: number;
    ndrf_squads: number;
    relief_kits: number;
  };
  route: AccessibleRoute | null;
  mission_objective: string;
  explainable_justification: string;
}

export interface CalibrationConfig {
  scenario_id: ScenarioId;
  pitch_bias_deg: number;
  roll_bias_deg: number;
  dem_bias_m: number;
  navic_jitter_m: number;
  flood_expansion_factor: number;
}

export interface MissionDatasetSummary {
  scenario_id: ScenarioId;
  scenario_title: string;
  region_name: string;
  mission_timestamp: string;
  positioning_system: PositioningSystem;
  signal_bands: NavicSignalBands;
  service_mode: 'SPS';
  telemetry_source: TelemetrySourceMode;
  telemetry_source_note: string;
  coverage_context: string;
  center_lat: number;
  center_lon: number;
  bbox: {
    min_lat: number;
    max_lat: number;
    min_lon: number;
    max_lon: number;
  };
  frame_count: number;
  satellite_sources: string[];
}

export interface MissionResult {
  summary: MissionDatasetSummary;
  calibration: CalibrationConfig;
  telemetry_frames: TelemetryFrame[];
  detections: GeoreferencedDetection[];
  accuracy_metrics: AccuracyMetrics;
  edge_benchmarks: EdgeBenchmark[];
  flood_polygons: FloodPolygon[];
  road_nodes: RoadNode[];
  road_segments: RoadSegment[];
  facilities: Facility[];
  depots: EmergencyDepot[];
  population_cells: PopulationCell[];
  routes: AccessibleRoute[];
  sector_assessments: SectorAssessment[];
  agent_trace: AgentTraceStep[];
  dispatch_manifest: DispatchOrder[];
}
