import { enuToWgs84, projectGroundToPixel } from './georefEngine.ts';
import type {
  CalibrationConfig,
  CameraIntrinsics,
  DamageStatus,
  EdgeBenchmark,
  EmergencyDepot,
  Facility,
  FloodPolygon,
  MissionDatasetSummary,
  ObjectClass,
  PopulationCell,
  RawDetection,
  RoadNode,
  RoadSegment,
  ScenarioId,
  TelemetryFrame,
} from './types.ts';

// Deterministic PRNG (Mulberry32) so benchmarks and datasets are 100% reproducible
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussianNoise(rng: () => number): number {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

interface ScenarioBlueprint {
  title: string;
  region: string;
  centerLat: number;
  centerLon: number;
  demAlt: number;
  droneAlt: number;
  pitchDeg: number;
  hazardType: 'inundation' | 'debris_field' | 'structural_collapse';
  secondaryHazardType: 'inundation' | 'debris_field' | 'structural_collapse';
  sarBackscatter: number;
  ndwi: number;
  seed: number;
  hazardNames: [string, string, string];
  hazardWaterDepths: [number, number, number];
  nodeLabels: Record<string, string>;
  roadNames: Record<string, string>;
  sectors: Array<{
    sector_id: string;
    sector_name: string;
    e: number;
    n: number;
    node_id: string;
    population: number;
    density: number;
  }>;
  facilities: Array<{
    id: string;
    name: string;
    type: Facility['type'];
    e: number;
    n: number;
    capacity: number;
    operational_status: Facility['operational_status'];
  }>;
  depots: Array<{
    id: string;
    name: string;
    e: number;
    n: number;
    node_id: string;
    resources: EmergencyDepot['resources'];
  }>;
  polyLayout: Array<{ cx: number; cy: number; rx: number; ry: number; pts: number }>;
  targetDamageMode: 'flood' | 'cyclone' | 'seismic';
  satelliteSources: string[];
}

const SCENARIOS: Record<ScenarioId, ScenarioBlueprint> = {
  adyar_monsoon_flood: {
    title: 'Severe Urban Riverine Flood — Adyar Sector',
    region: 'Chennai Peri-Urban River Basin (NDEM Sector 04)',
    centerLat: 13.0215,
    centerLon: 80.2215,
    demAlt: 8.5,
    droneAlt: 158.5,
    pitchDeg: -68,
    hazardType: 'inundation',
    secondaryHazardType: 'inundation',
    sarBackscatter: -18.4,
    ndwi: 0.64,
    seed: 202604,
    hazardNames: [
      'Adyar East Bank River Overflow Zone',
      'Saidapet Low-Lying Colony Inundation',
      'Jafferkhanpet Causeway Backwater Surge',
    ],
    hazardWaterDepths: [2.4, 1.8, 1.15],
    nodeLabels: {
      N1: 'West NDRF Depot Junction',
      N2: 'South Bypass West',
      N3: 'Jafferkhanpet Causeway',
      N4: 'SE SDRF Logistics Gate',
      N5: 'Medical Campus Gate',
      N6: 'West Bridge Approach',
      N7: 'Kotturpuram Riverfront Hub',
      N8: 'East Basin Ring',
      N9: 'Guindy NW Shelter Campus',
      N10: 'Saidapet Colony Crossing',
      N11: 'Guindy South Junction',
      N12: 'North Highway Exit',
    },
    roadNames: {
      R01: 'Outer West Arterial',
      R02: 'Highland North Link',
      R03: 'South Bypass Highway',
      R04: 'Jafferkhanpet Causeway Corridor',
      R05: 'SE Relief Feeder',
      R06: 'Medical Link Road',
      R07: 'Kotturpuram Steel Bridge',
      R08: 'Adyar East Trunk Road',
      R09: 'East Perimeter Bypass',
      R10: 'NE Elevated Corridor',
      R11: 'North Shelter Link',
      R12: 'Saidapet River Bridge',
      R13: 'Guindy South Avenue',
      R14: 'West Canal Embankment Rd',
      R15: 'Colony Cross Street',
      R16: 'Adyar Embankment Rd',
      R17: 'East Ward Spine',
    },
    sectors: [
      {
        sector_id: 'SEC-A',
        sector_name: 'Kotturpuram Riverfront Ward',
        e: 115,
        n: 20,
        node_id: 'N7',
        population: 6850,
        density: 18400,
      },
      {
        sector_id: 'SEC-B',
        sector_name: 'Saidapet Lowlands Colony',
        e: -125,
        n: 255,
        node_id: 'N10',
        population: 4920,
        density: 14100,
      },
      {
        sector_id: 'SEC-C',
        sector_name: 'Jafferkhanpet Causeway Settlement',
        e: 140,
        n: -290,
        node_id: 'N3',
        population: 3180,
        density: 9200,
      },
      {
        sector_id: 'SEC-D',
        sector_name: 'Guindy South Residential Block',
        e: 230,
        n: 295,
        node_id: 'N11',
        population: 2640,
        density: 7400,
      },
    ],
    facilities: [
      {
        id: 'FAC-H1',
        name: 'Adyar District & Trauma Hospital',
        type: 'hospital',
        e: -455,
        n: -20,
        capacity: 420,
        operational_status: 'operational',
      },
      {
        id: 'FAC-H2',
        name: 'East Basin Field Clinic',
        type: 'hospital',
        e: 435,
        n: 35,
        capacity: 110,
        operational_status: 'strained',
      },
      {
        id: 'FAC-S1',
        name: 'Guindy Polytechnic Relief Shelter',
        type: 'shelter',
        e: -425,
        n: 345,
        capacity: 1500,
        operational_status: 'operational',
      },
      {
        id: 'FAC-S2',
        name: 'North Highway High-Ground Shelter',
        type: 'shelter',
        e: 445,
        n: 335,
        capacity: 950,
        operational_status: 'operational',
      },
      {
        id: 'FAC-P1',
        name: '132kV Adyar Substation Alpha',
        type: 'substation',
        e: 155,
        n: -180,
        capacity: 1,
        operational_status: 'at_risk',
      },
    ],
    depots: [
      {
        id: 'DEP-WEST',
        name: 'NDRF 4th Bn West Staging Base',
        e: -480,
        n: -380,
        node_id: 'N1',
        resources: { rescue_boats: 10, ambulances: 8, ndrf_squads: 6, relief_kits: 1400 },
      },
      {
        id: 'DEP-EAST',
        name: 'TN SDRF SE Boat & Relief Depot',
        e: 440,
        n: -360,
        node_id: 'N4',
        resources: { rescue_boats: 8, ambulances: 5, ndrf_squads: 4, relief_kits: 1100 },
      },
    ],
    polyLayout: [
      { cx: 120, cy: 40, rx: 175, ry: 130, pts: 10 },
      { cx: -110, cy: 190, rx: 145, ry: 95, pts: 8 },
      { cx: 200, cy: -210, rx: 135, ry: 105, pts: 8 },
    ],
    targetDamageMode: 'flood',
    satelliteSources: [
      'Cartosat-3 Optical (0.28m PAN-sharpened)',
      'EOS-04 / RISAT-1A C-Band SAR Flood Mask (VV/VH)',
      'Hyperspectral MNDWI Water-Stress Layer',
      'UAV Electro-Optical Gimbal + NavIC L1/L5/S SPS Telemetry (1280x720)',
    ],
  },
  godavari_cyclone_surge: {
    title: 'Cyclonic Storm Surge & Bridge Cut-off — Godavari Delta',
    region: 'Kakinada–Yanam Coastal Corridor (DMSP Zone 11)',
    centerLat: 16.734,
    centerLon: 82.215,
    demAlt: 4.2,
    droneAlt: 164.2,
    pitchDeg: -66,
    hazardType: 'inundation',
    secondaryHazardType: 'debris_field',
    sarBackscatter: -19.7,
    ndwi: 0.71,
    seed: 202609,
    hazardNames: [
      'Yanam Estuarine Storm Surge Front',
      'Tallarevu Tidal Breach & Windfall Zone',
      'Port Causeway Saline Inundation Pocket',
    ],
    hazardWaterDepths: [3.1, 2.15, 1.45],
    nodeLabels: {
      N1: 'Inland NDRF Staging Gate',
      N2: 'Coringa South Bypass',
      N3: 'Kakinada Port Causeway',
      N4: 'East Coastal Depot Gate',
      N5: 'Kakinada Medical Hub',
      N6: 'West Creek Approach',
      N7: 'Yanam Estuarine Hub',
      N8: 'Harbor Outer Ring',
      N9: 'Inland Cyclone Shelter Gate',
      N10: 'Tallarevu Canal Crossing',
      N11: 'Coringa Ward Junction',
      N12: 'North Coastal Highway',
    },
    roadNames: {
      R01: 'Inland Evacuation Highway',
      R02: 'Highland Cyclone Link',
      R03: 'Coringa South Arterial',
      R04: 'Port Causeway Corridor',
      R05: 'Coastal Relief Feeder',
      R06: 'Medical Access Road',
      R07: 'Yanam Estuarine Bridge',
      R08: 'Harbor Trunk Road',
      R09: 'Sea-Wall Perimeter Bypass',
      R10: 'NE Elevated Bypass',
      R11: 'Cyclone Shelter Link',
      R12: 'Tallarevu Creek Bridge',
      R13: 'Coringa Ward Avenue',
      R14: 'Estuary Feeder Rd',
      R15: 'Fisheries Wharf Street',
      R16: 'Coastal Embankment Rd',
      R17: 'Harbor Spine Corridor',
    },
    sectors: [
      {
        sector_id: 'SEC-A',
        sector_name: 'Yanam Estuarine Surge Ward',
        e: 115,
        n: 20,
        node_id: 'N7',
        population: 7420,
        density: 16800,
      },
      {
        sector_id: 'SEC-B',
        sector_name: 'Tallarevu Coastal Colony',
        e: -125,
        n: 255,
        node_id: 'N10',
        population: 5340,
        density: 12900,
      },
      {
        sector_id: 'SEC-C',
        sector_name: 'Kakinada Port Causeway',
        e: 140,
        n: -290,
        node_id: 'N3',
        population: 3890,
        density: 10400,
      },
      {
        sector_id: 'SEC-D',
        sector_name: 'Coringa Inland Shelter Block',
        e: 230,
        n: 295,
        node_id: 'N11',
        population: 2910,
        density: 6800,
      },
    ],
    facilities: [
      {
        id: 'FAC-H1',
        name: 'Kakinada Coastal General Hospital',
        type: 'hospital',
        e: -455,
        n: -20,
        capacity: 460,
        operational_status: 'operational',
      },
      {
        id: 'FAC-H2',
        name: 'Yanam Port Field Triage Center',
        type: 'hospital',
        e: 435,
        n: 35,
        capacity: 120,
        operational_status: 'at_risk',
      },
      {
        id: 'FAC-S1',
        name: 'Inland Cyclone Shelter Alpha',
        type: 'shelter',
        e: -425,
        n: 345,
        capacity: 2100,
        operational_status: 'operational',
      },
      {
        id: 'FAC-S2',
        name: 'Coringa High-Elevation Shelter',
        type: 'shelter',
        e: 445,
        n: 335,
        capacity: 1250,
        operational_status: 'operational',
      },
      {
        id: 'FAC-P1',
        name: 'Coastal 220kV Grid Substation',
        type: 'substation',
        e: 155,
        n: -180,
        capacity: 1,
        operational_status: 'at_risk',
      },
    ],
    depots: [
      {
        id: 'DEP-WEST',
        name: 'NDRF 10th Bn Inland Staging Base',
        e: -480,
        n: -380,
        node_id: 'N1',
        resources: { rescue_boats: 12, ambulances: 7, ndrf_squads: 6, relief_kits: 1600 },
      },
      {
        id: 'DEP-EAST',
        name: 'AP SDRF Amphibious & Coastal Depot',
        e: 440,
        n: -360,
        node_id: 'N4',
        resources: { rescue_boats: 10, ambulances: 5, ndrf_squads: 4, relief_kits: 1200 },
      },
    ],
    polyLayout: [
      { cx: 145, cy: 30, rx: 195, ry: 145, pts: 10 },
      { cx: -95, cy: 205, rx: 155, ry: 105, pts: 8 },
      { cx: 190, cy: -220, rx: 145, ry: 115, pts: 8 },
    ],
    targetDamageMode: 'cyclone',
    satelliteSources: [
      'INCOIS Storm Surge & Tide Forecast Grid',
      'EOS-04 / RISAT-1A C-Band SAR Surge Extent (VV/VH)',
      'Hyperspectral Coastal Saline NDWI Overlay',
      'UAV Electro-Optical Gimbal + NavIC L1/L5/S SPS Telemetry (1280x720)',
    ],
  },
  bhuj_seismic_debris: {
    title: 'Urban Seismic Collapse & Road Blockage — Kutch Sector',
    region: 'Bhuj Old Town Arterial Grid (NDEM Seismic Grid 02)',
    centerLat: 23.241,
    centerLon: 69.668,
    demAlt: 110.0,
    droneAlt: 265.0,
    pitchDeg: -70,
    hazardType: 'structural_collapse',
    secondaryHazardType: 'debris_field',
    sarBackscatter: -6.2,
    ndwi: 0.09,
    seed: 202612,
    hazardNames: [
      'Old Walled City Masonry Collapse Zone',
      'Bhid Bazaar Rubble Blockade',
      'Substation Shear & Liquefaction Pocket',
    ],
    hazardWaterDepths: [0.0, 0.0, 0.0],
    nodeLabels: {
      N1: 'West USAR Staging Junction',
      N2: 'Station Bypass West',
      N3: 'Station Road Arterial Gate',
      N4: 'SE GSDMA Logistics Gate',
      N5: 'GK General Trauma Gate',
      N6: 'Hamirsar West Approach',
      N7: 'Walled City Central Square',
      N8: 'East Industrial Ring',
      N9: 'Jubilee Ground Tent City',
      N10: 'Bhid Bazaar Crossing',
      N11: 'College Road Ward Junction',
      N12: 'North Ring Highway Exit',
    },
    roadNames: {
      R01: 'Outer Ring Arterial',
      R02: 'Highland Relief Link',
      R03: 'Station Bypass Highway',
      R04: 'Station Road Corridor',
      R05: 'SE Medical Feeder',
      R06: 'Hospital Link Road',
      R07: 'Hamirsar Overpass',
      R08: 'East Bazaar Trunk Road',
      R09: 'East Perimeter Ring',
      R10: 'NE Elevated Corridor',
      R11: 'Tent City Access Link',
      R12: 'Bhuj Railway Flyover',
      R13: 'College Road Avenue',
      R14: 'West Heritage Lane',
      R15: 'Bhid Bazaar Cross Street',
      R16: 'Walled City Spine Rd',
      R17: 'East Commercial Spine',
    },
    sectors: [
      {
        sector_id: 'SEC-A',
        sector_name: 'Bhuj Old Walled City Core',
        e: 115,
        n: 20,
        node_id: 'N7',
        population: 8120,
        density: 21500,
      },
      {
        sector_id: 'SEC-B',
        sector_name: 'Bhid Bazaar Masonry Grid',
        e: -125,
        n: 255,
        node_id: 'N10',
        population: 5640,
        density: 16200,
      },
      {
        sector_id: 'SEC-C',
        sector_name: 'Station Road Arterial Ward',
        e: 140,
        n: -290,
        node_id: 'N3',
        population: 3450,
        density: 10100,
      },
      {
        sector_id: 'SEC-D',
        sector_name: 'Jubilee Ground Relief Block',
        e: 230,
        n: 295,
        node_id: 'N11',
        population: 2880,
        density: 7900,
      },
    ],
    facilities: [
      {
        id: 'FAC-H1',
        name: 'GK General Trauma & Ortho Hospital',
        type: 'hospital',
        e: -455,
        n: -20,
        capacity: 520,
        operational_status: 'operational',
      },
      {
        id: 'FAC-H2',
        name: 'East Bhuj Surgical Triage Unit',
        type: 'hospital',
        e: 435,
        n: 35,
        capacity: 140,
        operational_status: 'strained',
      },
      {
        id: 'FAC-S1',
        name: 'Jubilee Ground Open Tent Shelter',
        type: 'shelter',
        e: -425,
        n: 345,
        capacity: 2400,
        operational_status: 'operational',
      },
      {
        id: 'FAC-S2',
        name: 'North Ring Open Ground Camp',
        type: 'shelter',
        e: 445,
        n: 335,
        capacity: 1300,
        operational_status: 'operational',
      },
      {
        id: 'FAC-P1',
        name: '132kV Kutch Grid Substation',
        type: 'substation',
        e: 155,
        n: -180,
        capacity: 1,
        operational_status: 'at_risk',
      },
    ],
    depots: [
      {
        id: 'DEP-WEST',
        name: 'NDRF USAR Heavy Rescue Base',
        e: -480,
        n: -380,
        node_id: 'N1',
        resources: { rescue_boats: 0, ambulances: 10, ndrf_squads: 8, relief_kits: 1800 },
      },
      {
        id: 'DEP-EAST',
        name: 'GSDMA Kutch Medical & Shoring Depot',
        e: 440,
        n: -360,
        node_id: 'N4',
        resources: { rescue_boats: 0, ambulances: 7, ndrf_squads: 5, relief_kits: 1350 },
      },
    ],
    polyLayout: [
      { cx: 110, cy: 30, rx: 165, ry: 120, pts: 9 },
      { cx: -120, cy: 215, rx: 135, ry: 90, pts: 8 },
      { cx: 185, cy: -225, rx: 120, ry: 90, pts: 8 },
    ],
    targetDamageMode: 'seismic',
    satelliteSources: [
      'Cartosat-3 Pre/Post Building Footprint Delta (0.28m)',
      'EOS-04 / RISAT-1A SAR Coherence Loss Proxy',
      'Thermal/Dust & Structural Shear Index Layer',
      'UAV Electro-Optical Gimbal + NavIC L1/L5/S SPS Telemetry (1280x720)',
    ],
  },
};

export interface SyntheticDataset {
  summary: MissionDatasetSummary;
  telemetry_frames: TelemetryFrame[];
  raw_detections: RawDetection[];
  edge_benchmarks: EdgeBenchmark[];
  flood_polygons: FloodPolygon[];
  road_nodes: RoadNode[];
  road_segments: RoadSegment[];
  facilities: Facility[];
  depots: EmergencyDepot[];
  population_cells: PopulationCell[];
}

export function generateSyntheticMissionDataset(
  calibration: CalibrationConfig
): SyntheticDataset {
  const bp = SCENARIOS[calibration.scenario_id] ?? SCENARIOS.adyar_monsoon_flood;
  const rng = createRng(bp.seed);

  const cLat = bp.centerLat;
  const cLon = bp.centerLon;
  const pt = (eastM: number, northM: number): [number, number] => {
    const p = enuToWgs84(eastM, northM, cLat, cLon);
    return [Number(p.lon.toFixed(6)), Number(p.lat.toFixed(6))];
  };
  const ptLatLon = (eastM: number, northM: number): { lat: number; lon: number } => {
    const p = enuToWgs84(eastM, northM, cLat, cLon);
    return { lat: Number(p.lat.toFixed(6)), lon: Number(p.lon.toFixed(6)) };
  };

  // Bounding box: ~1.2km x 1.2km area (-600m to +600m)
  const sw = ptLatLon(-620, -620);
  const ne = ptLatLon(620, 620);

  const intrinsics: CameraIntrinsics = {
    fx: 920.0,
    fy: 920.0,
    cx: 640.0,
    cy: 360.0,
    width: 1280,
    height: 720,
    k1: -0.042,
    k2: 0.011,
  };

  // Build 36 UAV telemetry frames in a 6x6 lawnmower survey sweep over the 4 disaster sectors
  const frameCount = 36;
  const telemetry_frames: TelemetryFrame[] = [];
  const baseTime = Date.parse('2026-11-30T06:15:00Z');

  for (let i = 0; i < frameCount; i++) {
    const row = Math.floor(i / 6);
    const col = row % 2 === 0 ? i % 6 : 5 - (i % 6);
    const eastM = -240 + col * 110;
    const northM = -320 + row * 125;
    const pos = ptLatLon(eastM, northM);

    telemetry_frames.push({
      frame_index: i,
      timestamp: new Date(baseTime + i * 2000).toISOString(),
      positioning_system: 'NavIC',
      signal_bands: 'L1/L5/S',
      service_mode: 'SPS',
      navic_satellites_locked: i % 3 === 0 ? 8 : 7,
      navic_hdop: Number((0.88 + Math.abs(Math.sin(i * 0.3)) * 0.24).toFixed(2)),
      telemetry_source: 'synthetic_benchmark',
      drone_lat: pos.lat,
      drone_lon: pos.lon,
      drone_alt: Number((bp.droneAlt + Math.sin(i * 0.4) * 1.4).toFixed(2)),
      dem_ground_alt: bp.demAlt,
      roll: Number((Math.sin(i * 0.35) * 1.4).toFixed(2)),
      pitch: Number((bp.pitchDeg + Math.cos(i * 0.25) * 1.1).toFixed(2)),
      yaw: row % 2 === 0 ? 15 : 345,
      intrinsics,
    });
  }

  // Hazard polygons scaled by user's flood_expansion_factor (default 1.0)
  const fScale = calibration.flood_expansion_factor;
  const polyFromCenter = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    points = 8
  ): [number, number][] => {
    const coords: [number, number][] = [];
    for (let k = 0; k < points; k++) {
      const ang = (k / points) * Math.PI * 2;
      const jitter = 0.88 + 0.24 * Math.abs(Math.sin(k * 1.7 + cx * 0.01));
      coords.push(
        pt(cx + Math.cos(ang) * rx * fScale * jitter, cy + Math.sin(ang) * ry * fScale * jitter)
      );
    }
    coords.push(coords[0]);
    return coords;
  };

  const flood_polygons: FloodPolygon[] = [
    {
      id: 'HZ-01',
      name: bp.hazardNames[0],
      hazard_type: bp.hazardType,
      severity: 'severe',
      water_depth_m: bp.hazardWaterDepths[0],
      sar_backscatter_db: bp.sarBackscatter,
      ndwi_index: bp.ndwi,
      coordinates: polyFromCenter(
        bp.polyLayout[0].cx,
        bp.polyLayout[0].cy,
        bp.polyLayout[0].rx,
        bp.polyLayout[0].ry,
        bp.polyLayout[0].pts
      ),
    },
    {
      id: 'HZ-02',
      name: bp.hazardNames[1],
      hazard_type: bp.secondaryHazardType,
      severity: 'severe',
      water_depth_m: bp.hazardWaterDepths[1],
      sar_backscatter_db: Number((bp.sarBackscatter + 1.2).toFixed(1)),
      ndwi_index: Number(Math.max(0.02, bp.ndwi - 0.05).toFixed(2)),
      coordinates: polyFromCenter(
        bp.polyLayout[1].cx,
        bp.polyLayout[1].cy,
        bp.polyLayout[1].rx,
        bp.polyLayout[1].ry,
        bp.polyLayout[1].pts
      ),
    },
    {
      id: 'HZ-03',
      name: bp.hazardNames[2],
      hazard_type: bp.secondaryHazardType,
      severity: 'moderate',
      water_depth_m: bp.hazardWaterDepths[2],
      sar_backscatter_db: Number((bp.sarBackscatter + 2.4).toFixed(1)),
      ndwi_index: Number(Math.max(0.02, bp.ndwi - 0.08).toFixed(2)),
      coordinates: polyFromCenter(
        bp.polyLayout[2].cx,
        bp.polyLayout[2].cy,
        bp.polyLayout[2].rx,
        bp.polyLayout[2].ry,
        bp.polyLayout[2].pts
      ),
    },
  ];

  // Road network grid (12 nodes, 17 edges with bridges/overpasses & arterials)
  const nodeSpecs: Array<{ id: string; e: number; n: number; label: string }> = [
    { id: 'N1', e: -480, n: -380, label: bp.nodeLabels.N1 },
    { id: 'N2', e: -220, n: -360, label: bp.nodeLabels.N2 },
    { id: 'N3', e: 80, n: -350, label: bp.nodeLabels.N3 },
    { id: 'N4', e: 440, n: -360, label: bp.nodeLabels.N4 },
    { id: 'N5', e: -460, n: -30, label: bp.nodeLabels.N5 },
    { id: 'N6', e: -180, n: -20, label: bp.nodeLabels.N6 },
    { id: 'N7', e: 120, n: 10, label: bp.nodeLabels.N7 },
    { id: 'N8', e: 430, n: 20, label: bp.nodeLabels.N8 },
    { id: 'N9', e: -430, n: 340, label: bp.nodeLabels.N9 },
    { id: 'N10', e: -130, n: 320, label: bp.nodeLabels.N10 },
    { id: 'N11', e: 160, n: 330, label: bp.nodeLabels.N11 },
    { id: 'N12', e: 440, n: 340, label: bp.nodeLabels.N12 },
  ];

  const road_nodes: RoadNode[] = nodeSpecs.map((ns) => {
    const p = ptLatLon(ns.e, ns.n);
    return { id: ns.id, lat: p.lat, lon: p.lon, label: ns.label };
  });

  const nodeById = new Map(nodeSpecs.map((n) => [n.id, n]));
  const edgeSpecs: Array<{
    id: string;
    name: string;
    from: string;
    to: string;
    type: RoadSegment['road_type'];
  }> = [
    { id: 'R01', name: bp.roadNames.R01, from: 'N1', to: 'N5', type: 'highway' },
    { id: 'R02', name: bp.roadNames.R02, from: 'N5', to: 'N9', type: 'highway' },
    { id: 'R03', name: bp.roadNames.R03, from: 'N1', to: 'N2', type: 'arterial' },
    { id: 'R04', name: bp.roadNames.R04, from: 'N2', to: 'N3', type: 'arterial' },
    { id: 'R05', name: bp.roadNames.R05, from: 'N3', to: 'N4', type: 'arterial' },
    { id: 'R06', name: bp.roadNames.R06, from: 'N5', to: 'N6', type: 'arterial' },
    { id: 'R07', name: bp.roadNames.R07, from: 'N6', to: 'N7', type: 'bridge' },
    { id: 'R08', name: bp.roadNames.R08, from: 'N7', to: 'N8', type: 'arterial' },
    { id: 'R09', name: bp.roadNames.R09, from: 'N4', to: 'N8', type: 'highway' },
    { id: 'R10', name: bp.roadNames.R10, from: 'N8', to: 'N12', type: 'highway' },
    { id: 'R11', name: bp.roadNames.R11, from: 'N9', to: 'N10', type: 'arterial' },
    { id: 'R12', name: bp.roadNames.R12, from: 'N10', to: 'N11', type: 'bridge' },
    { id: 'R13', name: bp.roadNames.R13, from: 'N11', to: 'N12', type: 'arterial' },
    { id: 'R14', name: bp.roadNames.R14, from: 'N2', to: 'N6', type: 'local' },
    { id: 'R15', name: bp.roadNames.R15, from: 'N6', to: 'N10', type: 'local' },
    { id: 'R16', name: bp.roadNames.R16, from: 'N3', to: 'N7', type: 'local' },
    { id: 'R17', name: bp.roadNames.R17, from: 'N7', to: 'N11', type: 'local' },
  ];

  const road_segments: RoadSegment[] = edgeSpecs.map((e) => {
    const a = nodeById.get(e.from)!;
    const b = nodeById.get(e.to)!;
    const length_m = Math.round(Math.hypot(b.e - a.e, b.n - a.n));
    return {
      id: e.id,
      name: e.name,
      from: e.from,
      to: e.to,
      road_type: e.type,
      length_m,
      coords: [pt(a.e, a.n), pt(b.e, b.n)],
      status: 'passable',
    };
  });

  // Population cells (4 Priority Sectors aligned with road nodes)
  const population_cells: PopulationCell[] = bp.sectors.map((s) => {
    const center = ptLatLon(s.e, s.n);
    return {
      sector_id: s.sector_id,
      sector_name: s.sector_name,
      center_lat: center.lat,
      center_lon: center.lon,
      node_id: s.node_id,
      population: s.population,
      vulnerable_density_per_km2: s.density,
      bounds: [
        pt(s.e - 120, s.n - 90),
        pt(s.e + 120, s.n - 90),
        pt(s.e + 120, s.n + 90),
        pt(s.e - 120, s.n + 90),
        pt(s.e - 120, s.n - 90),
      ],
    };
  });

  // Critical Facilities
  const facilities: Facility[] = bp.facilities.map((f) => ({
    id: f.id,
    name: f.name,
    type: f.type,
    ...ptLatLon(f.e, f.n),
    capacity: f.capacity,
    operational_status: f.operational_status,
  }));

  // Emergency Resource Depots
  const depots: EmergencyDepot[] = bp.depots.map((d) => ({
    id: d.id,
    name: d.name,
    ...ptLatLon(d.e, d.n),
    node_id: d.node_id,
    resources: { ...d.resources },
  }));

  // Ground-truth targets tailored to each disaster mode
  const targetTemplates: Array<{
    sector_id: string;
    e: number;
    n: number;
    cls: ObjectClass;
    dmg: DamageStatus;
    wPx: number;
    hPx: number;
    sensor: RawDetection['source_sensor'];
  }> =
    bp.targetDamageMode === 'seismic'
      ? [
          // SEC-A (Bhuj Old Walled City Core - heavy masonry collapse & trapped civilians)
          { sector_id: 'SEC-A', e: 88, n: 12, cls: 'person', dmg: 'major_damage', wPx: 18, hPx: 34, sensor: 'UAV-EO' },
          { sector_id: 'SEC-A', e: 112, n: 32, cls: 'person', dmg: 'major_damage', wPx: 17, hPx: 32, sensor: 'UAV-EO' },
          { sector_id: 'SEC-A', e: 136, n: 18, cls: 'person', dmg: 'destroyed', wPx: 19, hPx: 35, sensor: 'UAV-EO' },
          { sector_id: 'SEC-A', e: 148, n: 46, cls: 'person', dmg: 'major_damage', wPx: 17, hPx: 31, sensor: 'UAV-EO' },
          { sector_id: 'SEC-A', e: 78, n: -14, cls: 'vehicle', dmg: 'destroyed', wPx: 46, hPx: 28, sensor: 'UAV-EO' },
          { sector_id: 'SEC-A', e: 102, n: -8, cls: 'building', dmg: 'destroyed', wPx: 94, hPx: 74, sensor: 'Optical-MultiTemporal' },
          { sector_id: 'SEC-A', e: 152, n: 24, cls: 'building', dmg: 'destroyed', wPx: 88, hPx: 70, sensor: 'Optical-MultiTemporal' },
          { sector_id: 'SEC-A', e: 72, n: 50, cls: 'building', dmg: 'major_damage', wPx: 80, hPx: 64, sensor: 'UAV-EO' },
          { sector_id: 'SEC-A', e: 118, n: 38, cls: 'affected_area', dmg: 'destroyed', wPx: 160, hPx: 105, sensor: 'SAR-Change' },

          // SEC-B (Bhid Bazaar Masonry Grid)
          { sector_id: 'SEC-B', e: -112, n: 215, cls: 'person', dmg: 'major_damage', wPx: 17, hPx: 32, sensor: 'UAV-EO' },
          { sector_id: 'SEC-B', e: -92, n: 232, cls: 'person', dmg: 'major_damage', wPx: 18, hPx: 34, sensor: 'UAV-EO' },
          { sector_id: 'SEC-B', e: -138, n: 192, cls: 'vehicle', dmg: 'major_damage', wPx: 42, hPx: 26, sensor: 'UAV-EO' },
          { sector_id: 'SEC-B', e: -108, n: 198, cls: 'building', dmg: 'destroyed', wPx: 90, hPx: 72, sensor: 'Optical-MultiTemporal' },
          { sector_id: 'SEC-B', e: -158, n: 248, cls: 'building', dmg: 'major_damage', wPx: 82, hPx: 62, sensor: 'UAV-EO' },
          { sector_id: 'SEC-B', e: -120, n: 210, cls: 'affected_area', dmg: 'major_damage', wPx: 145, hPx: 95, sensor: 'SAR-Change' },

          // SEC-C (Station Road Arterial Ward)
          { sector_id: 'SEC-C', e: 160, n: -222, cls: 'person', dmg: 'minor_damage', wPx: 17, hPx: 30, sensor: 'UAV-EO' },
          { sector_id: 'SEC-C', e: 186, n: -206, cls: 'vehicle', dmg: 'major_damage', wPx: 45, hPx: 27, sensor: 'UAV-EO' },
          { sector_id: 'SEC-C', e: 120, n: -246, cls: 'building', dmg: 'major_damage', wPx: 78, hPx: 64, sensor: 'Optical-MultiTemporal' },
          { sector_id: 'SEC-C', e: 175, n: -215, cls: 'affected_area', dmg: 'major_damage', wPx: 132, hPx: 88, sensor: 'SAR-Change' },

          // SEC-D (Jubilee Ground Relief Block)
          { sector_id: 'SEC-D', e: 218, n: 282, cls: 'vehicle', dmg: 'minor_damage', wPx: 42, hPx: 24, sensor: 'UAV-EO' },
          { sector_id: 'SEC-D', e: 248, n: 308, cls: 'building', dmg: 'minor_damage', wPx: 82, hPx: 62, sensor: 'Optical-MultiTemporal' },
          { sector_id: 'SEC-D', e: 198, n: 268, cls: 'building', dmg: 'intact', wPx: 74, hPx: 58, sensor: 'UAV-EO' },
        ]
      : bp.targetDamageMode === 'cyclone'
      ? [
          // SEC-A (Yanam Estuarine Surge Ward)
          { sector_id: 'SEC-A', e: 92, n: 18, cls: 'person', dmg: 'flooded_blocked', wPx: 18, hPx: 34, sensor: 'UAV-EO' },
          { sector_id: 'SEC-A', e: 114, n: 34, cls: 'person', dmg: 'flooded_blocked', wPx: 17, hPx: 32, sensor: 'UAV-EO' },
          { sector_id: 'SEC-A', e: 138, n: 14, cls: 'person', dmg: 'major_damage', wPx: 19, hPx: 35, sensor: 'UAV-EO' },
          { sector_id: 'SEC-A', e: 152, n: 48, cls: 'person', dmg: 'flooded_blocked', wPx: 17, hPx: 31, sensor: 'UAV-EO' },
          { sector_id: 'SEC-A', e: 86, n: -16, cls: 'vehicle', dmg: 'flooded_blocked', wPx: 46, hPx: 28, sensor: 'UAV-EO' },
          { sector_id: 'SEC-A', e: 128, n: 56, cls: 'vehicle', dmg: 'flooded_blocked', wPx: 44, hPx: 26, sensor: 'UAV-EO' },
          { sector_id: 'SEC-A', e: 108, n: -4, cls: 'building', dmg: 'destroyed', wPx: 92, hPx: 74, sensor: 'Optical-MultiTemporal' },
          { sector_id: 'SEC-A', e: 162, n: 26, cls: 'building', dmg: 'major_damage', wPx: 84, hPx: 68, sensor: 'Optical-MultiTemporal' },
          { sector_id: 'SEC-A', e: 124, n: 38, cls: 'affected_area', dmg: 'flooded_blocked', wPx: 170, hPx: 112, sensor: 'SAR-Change' },

          // SEC-B (Tallarevu Coastal Colony)
          { sector_id: 'SEC-B', e: -110, n: 214, cls: 'person', dmg: 'flooded_blocked', wPx: 17, hPx: 32, sensor: 'UAV-EO' },
          { sector_id: 'SEC-B', e: -90, n: 230, cls: 'person', dmg: 'flooded_blocked', wPx: 18, hPx: 34, sensor: 'UAV-EO' },
          { sector_id: 'SEC-B', e: -136, n: 188, cls: 'vehicle', dmg: 'flooded_blocked', wPx: 42, hPx: 26, sensor: 'UAV-EO' },
          { sector_id: 'SEC-B', e: -102, n: 196, cls: 'building', dmg: 'major_damage', wPx: 88, hPx: 70, sensor: 'Optical-MultiTemporal' },
          { sector_id: 'SEC-B', e: -152, n: 244, cls: 'building', dmg: 'major_damage', wPx: 80, hPx: 60, sensor: 'UAV-EO' },
          { sector_id: 'SEC-B', e: -115, n: 208, cls: 'affected_area', dmg: 'flooded_blocked', wPx: 152, hPx: 98, sensor: 'SAR-Change' },

          // SEC-C (Kakinada Port Causeway)
          { sector_id: 'SEC-C', e: 152, n: -220, cls: 'person', dmg: 'flooded_blocked', wPx: 17, hPx: 30, sensor: 'UAV-EO' },
          { sector_id: 'SEC-C', e: 178, n: -205, cls: 'vehicle', dmg: 'flooded_blocked', wPx: 45, hPx: 27, sensor: 'UAV-EO' },
          { sector_id: 'SEC-C', e: 116, n: -248, cls: 'building', dmg: 'minor_damage', wPx: 76, hPx: 64, sensor: 'Optical-MultiTemporal' },
          { sector_id: 'SEC-C', e: 172, n: -214, cls: 'affected_area', dmg: 'flooded_blocked', wPx: 142, hPx: 94, sensor: 'SAR-Change' },

          // SEC-D (Coringa Inland Shelter Block)
          { sector_id: 'SEC-D', e: 215, n: 280, cls: 'vehicle', dmg: 'minor_damage', wPx: 42, hPx: 24, sensor: 'UAV-EO' },
          { sector_id: 'SEC-D', e: 245, n: 305, cls: 'building', dmg: 'minor_damage', wPx: 82, hPx: 62, sensor: 'Optical-MultiTemporal' },
          { sector_id: 'SEC-D', e: 195, n: 265, cls: 'building', dmg: 'intact', wPx: 74, hPx: 58, sensor: 'UAV-EO' },
          { sector_id: 'SEC-D', e: 265, n: 250, cls: 'person', dmg: 'minor_damage', wPx: 16, hPx: 30, sensor: 'UAV-EO' },
        ]
      : [
          // SEC-A (Kotturpuram Riverfront Ward - most critical)
          { sector_id: 'SEC-A', e: 95, n: 15, cls: 'person', dmg: 'flooded_blocked', wPx: 18, hPx: 34, sensor: 'UAV-EO' },
          { sector_id: 'SEC-A', e: 110, n: 28, cls: 'person', dmg: 'flooded_blocked', wPx: 16, hPx: 32, sensor: 'UAV-EO' },
          { sector_id: 'SEC-A', e: 132, n: 8, cls: 'person', dmg: 'major_damage', wPx: 19, hPx: 35, sensor: 'UAV-EO' },
          { sector_id: 'SEC-A', e: 148, n: 45, cls: 'person', dmg: 'flooded_blocked', wPx: 17, hPx: 31, sensor: 'UAV-EO' },
          { sector_id: 'SEC-A', e: 82, n: -18, cls: 'vehicle', dmg: 'flooded_blocked', wPx: 46, hPx: 28, sensor: 'UAV-EO' },
          { sector_id: 'SEC-A', e: 125, n: 55, cls: 'vehicle', dmg: 'flooded_blocked', wPx: 44, hPx: 26, sensor: 'UAV-EO' },
          { sector_id: 'SEC-A', e: 105, n: -5, cls: 'building', dmg: 'destroyed', wPx: 92, hPx: 74, sensor: 'Optical-MultiTemporal' },
          { sector_id: 'SEC-A', e: 155, n: 22, cls: 'building', dmg: 'major_damage', wPx: 84, hPx: 68, sensor: 'Optical-MultiTemporal' },
          { sector_id: 'SEC-A', e: 70, n: 48, cls: 'building', dmg: 'major_damage', wPx: 78, hPx: 62, sensor: 'UAV-EO' },
          { sector_id: 'SEC-A', e: 120, n: 35, cls: 'affected_area', dmg: 'flooded_blocked', wPx: 165, hPx: 110, sensor: 'SAR-Change' },

          // SEC-B (Saidapet Lowlands Colony)
          { sector_id: 'SEC-B', e: -115, n: 210, cls: 'person', dmg: 'flooded_blocked', wPx: 17, hPx: 32, sensor: 'UAV-EO' },
          { sector_id: 'SEC-B', e: -95, n: 228, cls: 'person', dmg: 'flooded_blocked', wPx: 18, hPx: 34, sensor: 'UAV-EO' },
          { sector_id: 'SEC-B', e: -140, n: 185, cls: 'vehicle', dmg: 'flooded_blocked', wPx: 42, hPx: 26, sensor: 'UAV-EO' },
          { sector_id: 'SEC-B', e: -105, n: 195, cls: 'building', dmg: 'major_damage', wPx: 88, hPx: 70, sensor: 'Optical-MultiTemporal' },
          { sector_id: 'SEC-B', e: -155, n: 245, cls: 'building', dmg: 'minor_damage', wPx: 80, hPx: 60, sensor: 'UAV-EO' },
          { sector_id: 'SEC-B', e: -118, n: 205, cls: 'affected_area', dmg: 'flooded_blocked', wPx: 148, hPx: 96, sensor: 'SAR-Change' },

          // SEC-C (Jafferkhanpet Causeway Settlement)
          { sector_id: 'SEC-C', e: 155, n: -225, cls: 'person', dmg: 'flooded_blocked', wPx: 17, hPx: 30, sensor: 'UAV-EO' },
          { sector_id: 'SEC-C', e: 182, n: -210, cls: 'vehicle', dmg: 'flooded_blocked', wPx: 45, hPx: 27, sensor: 'UAV-EO' },
          { sector_id: 'SEC-C', e: 118, n: -250, cls: 'building', dmg: 'minor_damage', wPx: 76, hPx: 64, sensor: 'Optical-MultiTemporal' },
          { sector_id: 'SEC-C', e: 175, n: -215, cls: 'affected_area', dmg: 'flooded_blocked', wPx: 138, hPx: 92, sensor: 'SAR-Change' },

          // SEC-D (Guindy South Residential Block)
          { sector_id: 'SEC-D', e: 215, n: 280, cls: 'vehicle', dmg: 'minor_damage', wPx: 42, hPx: 24, sensor: 'UAV-EO' },
          { sector_id: 'SEC-D', e: 245, n: 305, cls: 'building', dmg: 'minor_damage', wPx: 82, hPx: 62, sensor: 'Optical-MultiTemporal' },
          { sector_id: 'SEC-D', e: 195, n: 265, cls: 'building', dmg: 'intact', wPx: 74, hPx: 58, sensor: 'UAV-EO' },
          { sector_id: 'SEC-D', e: 265, n: 250, cls: 'person', dmg: 'minor_damage', wPx: 16, hPx: 30, sensor: 'UAV-EO' },
        ];

  const raw_detections: RawDetection[] = targetTemplates.map((tgt, idx) => {
    const gt = ptLatLon(tgt.e, tgt.n);

    // Find best frame among the 36 trajectory frames where target is closest to optical center
    let bestFrameIdx = 0;
    let bestScore = Infinity;
    let bestProj = { u: 640, v: 360, slantRangeM: 150, visible: false };

    for (const frame of telemetry_frames) {
      const proj = projectGroundToPixel(gt.lat, gt.lon, bp.demAlt, frame);
      if (proj.visible) {
        const centerDist = Math.hypot(proj.u - intrinsics.cx, proj.v - intrinsics.cy);
        if (centerDist < bestScore) {
          bestScore = centerDist;
          bestFrameIdx = frame.frame_index;
          bestProj = proj;
        }
      }
    }

    // Simulate realistic NavIC SPS + edge detector bbox localization jitter scaled by navic_jitter_m
    const pxPerMeter = intrinsics.fx / Math.max(80, bestProj.slantRangeM);
    const sigmaPx = (calibration.navic_jitter_m * pxPerMeter) / Math.SQRT2;
    const du = gaussianNoise(rng) * sigmaPx;
    const dv = gaussianNoise(rng) * sigmaPx;

    const uCenter = Math.max(20, Math.min(intrinsics.width - 20, bestProj.u + du));
    const vBottom = Math.max(40, Math.min(intrinsics.height - 12, bestProj.v + dv));

    const x1 = Number(Math.max(4, uCenter - tgt.wPx / 2).toFixed(1));
    const y1 = Number(Math.max(4, vBottom - tgt.hPx).toFixed(1));
    const x2 = Number(Math.min(intrinsics.width - 4, uCenter + tgt.wPx / 2).toFixed(1));
    const y2 = Number(vBottom.toFixed(1));

    const confBase =
      tgt.cls === 'person' ? 0.86 : tgt.cls === 'vehicle' ? 0.91 : tgt.cls === 'building' ? 0.93 : 0.89;
    const confidence = Number(Math.min(0.99, Math.max(0.74, confBase + (rng() - 0.5) * 0.08)).toFixed(3));

    return {
      detection_id: `DET-${String(idx + 1).padStart(3, '0')}`,
      frame_index: bestFrameIdx,
      timestamp: telemetry_frames[bestFrameIdx].timestamp,
      object_class: tgt.cls,
      damage_status: tgt.dmg,
      bbox_xyxy: [x1, y1, x2, y2],
      confidence,
      sector_id: tgt.sector_id,
      gt_lat: gt.lat,
      gt_lon: gt.lon,
      gt_alt: bp.demAlt,
      source_sensor: tgt.sensor,
    };
  });

  const edge_benchmarks: EdgeBenchmark[] = [
    {
      runtime: 'TensorRT 10.2 (YOLOv11n-Disaster)',
      precision: 'FP16',
      target_device: 'Jetson Orin NX 16GB (25W)',
      inference_latency_ms: 8.4,
      throughput_fps: 119.0,
      memory_footprint_mb: 142,
      map50_score: 0.894,
    },
    {
      runtime: 'TensorRT 10.2 (YOLOv11n-Disaster)',
      precision: 'INT8',
      target_device: 'Jetson Orin Nano 8GB (15W)',
      inference_latency_ms: 6.1,
      throughput_fps: 163.9,
      memory_footprint_mb: 88,
      map50_score: 0.876,
    },
    {
      runtime: 'ONNX Runtime 1.19 (CUDA EP)',
      precision: 'FP16',
      target_device: 'Embedded Edge GPU',
      inference_latency_ms: 14.2,
      throughput_fps: 70.4,
      memory_footprint_mb: 216,
      map50_score: 0.895,
    },
    {
      runtime: 'PyTorch 2.4 Baseline (Unquantized)',
      precision: 'FP32',
      target_device: 'Field Workstation GPU',
      inference_latency_ms: 31.8,
      throughput_fps: 31.4,
      memory_footprint_mb: 612,
      map50_score: 0.897,
    },
  ];

  const summary: MissionDatasetSummary = {
    scenario_id: calibration.scenario_id,
    scenario_title: bp.title,
    region_name: bp.region,
    mission_timestamp: '2026-11-30T06:16:12Z',
    positioning_system: 'NavIC',
    signal_bands: 'L1/L5/S',
    service_mode: 'SPS',
    telemetry_source: 'synthetic_benchmark',
    telemetry_source_note:
      'Synthetic Benchmark Run (Deterministic Photogrammetric & NavIC L1/L5/S Simulation)',
    coverage_context: 'Indian Landmass (NavIC Primary Service Area)',
    center_lat: cLat,
    center_lon: cLon,
    bbox: {
      min_lat: sw.lat,
      max_lat: ne.lat,
      min_lon: sw.lon,
      max_lon: ne.lon,
    },
    frame_count: frameCount,
    satellite_sources: bp.satelliteSources,
  };

  return {
    summary,
    telemetry_frames,
    raw_detections,
    edge_benchmarks,
    flood_polygons,
    road_nodes,
    road_segments,
    facilities,
    depots,
    population_cells,
  };
}
