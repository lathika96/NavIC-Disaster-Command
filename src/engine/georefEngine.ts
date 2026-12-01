import type {
  AccuracyMetrics,
  CalibrationConfig,
  CameraIntrinsics,
  ClassAccuracyStats,
  GeoreferencedDetection,
  ObjectClass,
  RawDetection,
  TelemetryFrame,
} from './types.ts';

const WGS84_A = 6378137.0;
const WGS84_E2 = 0.00669437999014;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

function radiiOfCurvature(latDeg: number): { rm: number; rn: number } {
  const phi = latDeg * DEG_TO_RAD;
  const sinPhi = Math.sin(phi);
  const denom = Math.sqrt(1.0 - WGS84_E2 * sinPhi * sinPhi);
  const rn = WGS84_A / denom;
  const rm = (WGS84_A * (1.0 - WGS84_E2)) / Math.pow(denom, 3);
  return { rm, rn };
}

/**
 * Converts local East-North-Up (ENU) metric offsets relative to a reference
 * WGS84 point into (lat, lon).
 */
export function enuToWgs84(
  eastM: number,
  northM: number,
  refLat: number,
  refLon: number
): { lat: number; lon: number } {
  const { rm, rn } = radiiOfCurvature(refLat);
  const dLat = (northM / rm) * RAD_TO_DEG;
  const dLon = (eastM / (rn * Math.cos(refLat * DEG_TO_RAD))) * RAD_TO_DEG;
  return {
    lat: refLat + dLat,
    lon: refLon + dLon,
  };
}

/**
 * Converts a target WGS84 (lat, lon) into local East-North metric offsets (metres)
 * relative to a reference coordinate.
 */
export function wgs84ToEnu(
  lat: number,
  lon: number,
  refLat: number,
  refLon: number
): { eastM: number; northM: number } {
  const { rm, rn } = radiiOfCurvature(refLat);
  const northM = (lat - refLat) * DEG_TO_RAD * rm;
  const eastM = (lon - refLon) * DEG_TO_RAD * rn * Math.cos(refLat * DEG_TO_RAD);
  return { eastM, northM };
}

/**
 * Computes exact geodesic surface distance in metres between two WGS84 points.
 */
export function haversineDistanceM(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;
  const dPhi = (lat2 - lat1) * DEG_TO_RAD;
  const dLambda = (lon2 - lon1) * DEG_TO_RAD;
  const a =
    Math.sin(dPhi / 2) ** 2 +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) ** 2;
  return 2 * WGS84_A * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Builds the 3x3 rotation matrix R_cam_to_enu mapping camera optical frame
 * (+X right, +Y down, +Z forward optical axis) into local ENU (+E, +N, +U).
 *
 * Gimbal attitude convention:
 * - yaw = 0 deg -> North (+N), 90 deg -> East (+E)
 * - pitch = -90 deg -> Nadir straight down (-U), -35 deg -> tilted 35 deg below horizon
 * - roll = bank angle around optical forward axis
 */
export function buildCameraToEnuMatrix(
  rollDeg: number,
  pitchDeg: number,
  yawDeg: number
): number[][] {
  const yaw = yawDeg * DEG_TO_RAD;
  const pitch = pitchDeg * DEG_TO_RAD;
  const roll = rollDeg * DEG_TO_RAD;

  // Forward optical axis in ENU given yaw (azimuth CW from North) and pitch (elevation from horizon)
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);

  // Camera Z (optical axis) in ENU
  const zE = cosP * sinY;
  const zN = cosP * cosY;
  const zU = sinP;

  // Unrolled Camera X (right) in horizontal plane perpendicular to yaw
  const x0E = cosY;
  const x0N = -sinY;
  const x0U = 0;

  // Unrolled Camera Y (down in image plane): Z x X0 -> right-handed (X x Y = Z => Y = Z x X)
  const y0E = zN * x0U - zU * x0N;
  const y0N = zU * x0E - zE * x0U;
  const y0U = zE * x0N - zN * x0E;

  // Apply roll around camera optical axis Z
  const cosR = Math.cos(roll);
  const sinR = Math.sin(roll);

  const xE = cosR * x0E + sinR * y0E;
  const xN = cosR * x0N + sinR * y0N;
  const xU = cosR * x0U + sinR * y0U;

  const yE = -sinR * x0E + cosR * y0E;
  const yN = -sinR * x0N + cosR * y0N;
  const yU = -sinR * x0U + cosR * y0U;

  return [
    [xE, yE, zE],
    [xN, yN, zN],
    [xU, yU, zU],
  ];
}

/**
 * Forward-projects a WGS84 ground target into pixel coordinates (u, v) using the
 * exact pinhole camera model and Brown-Conrady radial distortion. Used by the
 * synthetic benchmark generator to create physically authentic ground truth.
 */
export function projectGroundToPixel(
  targetLat: number,
  targetLon: number,
  targetAlt: number,
  frame: TelemetryFrame
): { u: number; v: number; slantRangeM: number; visible: boolean } {
  const { eastM, northM } = wgs84ToEnu(
    targetLat,
    targetLon,
    frame.drone_lat,
    frame.drone_lon
  );
  const upM = targetAlt - frame.drone_alt;

  const R = buildCameraToEnuMatrix(frame.roll, frame.pitch, frame.yaw);
  // R^T * p_enu = p_cam
  const xc = R[0][0] * eastM + R[1][0] * northM + R[2][0] * upM;
  const yc = R[0][1] * eastM + R[1][1] * northM + R[2][1] * upM;
  const zc = R[0][2] * eastM + R[1][2] * northM + R[2][2] * upM;

  if (zc <= 1.0) {
    return { u: -1, v: -1, slantRangeM: 0, visible: false };
  }

  const xn = xc / zc;
  const yn = yc / zc;
  const r2 = xn * xn + yn * yn;
  const { fx, fy, cx, cy, k1, k2, width, height } = frame.intrinsics;
  const radial = 1.0 + k1 * r2 + k2 * r2 * r2;

  const u = fx * (xn * radial) + cx;
  const v = fy * (yn * radial) + cy;
  const slantRangeM = Math.sqrt(eastM * eastM + northM * northM + upM * upM);
  const visible = u >= 24 && u <= width - 24 && v >= 24 && v <= height - 24;

  return { u, v, slantRangeM, visible };
}

/**
 * Iterative Brown-Conrady undistortion transforming distorted pixel (u, v)
 * into normalized camera ray coordinates (xn, yn, 1).
 */
function undistortPixel(
  u: number,
  v: number,
  intrinsics: CameraIntrinsics
): [number, number, number] {
  const { fx, fy, cx, cy, k1, k2 } = intrinsics;
  const xd = (u - cx) / fx;
  const yd = (v - cy) / fy;

  let xn = xd;
  let yn = yd;
  for (let i = 0; i < 5; i++) {
    const r2 = xn * xn + yn * yn;
    const radial = 1.0 + k1 * r2 + k2 * r2 * r2;
    xn = xd / radial;
    yn = yd / radial;
  }

  const norm = Math.sqrt(xn * xn + yn * yn + 1.0);
  return [xn / norm, yn / norm, 1.0 / norm];
}

/**
 * Inverse photogrammetric ray-DEM intersection projecting a 2D detection's
 * bottom-center ground contact pixel (u, v) to real-world (lat, lon, alt).
 */
export function georeferencePixelToWgs84(
  u: number,
  v: number,
  frame: TelemetryFrame,
  calibration?: Partial<CalibrationConfig>
): { lat: number; lon: number; alt: number; slantRangeM: number } {
  const roll = frame.roll + (calibration?.roll_bias_deg ?? 0);
  const pitch = frame.pitch + (calibration?.pitch_bias_deg ?? 0);
  const demAlt = frame.dem_ground_alt + (calibration?.dem_bias_m ?? 0);

  const rayCam = undistortPixel(u, v, frame.intrinsics);
  const R = buildCameraToEnuMatrix(roll, pitch, frame.yaw);

  const dE = R[0][0] * rayCam[0] + R[0][1] * rayCam[1] + R[0][2] * rayCam[2];
  const dN = R[1][0] * rayCam[0] + R[1][1] * rayCam[1] + R[1][2] * rayCam[2];
  const dU = R[2][0] * rayCam[0] + R[2][1] * rayCam[1] + R[2][2] * rayCam[2];

  // Solve P_z + t * dU = demAlt -> t = (demAlt - drone_alt) / dU
  const safeDU = Math.min(dU, -0.05); // clamp shallow horizon rays
  const t = Math.max(5.0, (demAlt - frame.drone_alt) / safeDU);

  const eastM = t * dE;
  const northM = t * dN;
  const { lat, lon } = enuToWgs84(eastM, northM, frame.drone_lat, frame.drone_lon);

  return {
    lat,
    lon,
    alt: demAlt,
    slantRangeM: t,
  };
}

/**
 * Runs photogrammetric georeferencing across all raw detections and evaluates
 * positional error against ground truth, verifying <= 10.0m MPE compliance.
 */
export function georeferenceAndEvaluate(
  rawDetections: RawDetection[],
  frames: TelemetryFrame[],
  calibration: CalibrationConfig
): { detections: GeoreferencedDetection[]; metrics: AccuracyMetrics } {
  const frameByIndex = new Map<number, TelemetryFrame>();
  for (const f of frames) {
    frameByIndex.set(f.frame_index, f);
  }

  const detections: GeoreferencedDetection[] = rawDetections.map((det) => {
    const frame = frameByIndex.get(det.frame_index) ?? frames[0];
    // Ground contact point = bottom-center pixel of bounding box
    const u = (det.bbox_xyxy[0] + det.bbox_xyxy[2]) / 2;
    const v = det.bbox_xyxy[3];

    const proj = georeferencePixelToWgs84(u, v, frame, calibration);

    // Compute positional error in local ENU metres (UTM equivalent)
    const { eastM, northM } = wgs84ToEnu(proj.lat, proj.lon, det.gt_lat, det.gt_lon);
    const errorM = Math.sqrt(eastM * eastM + northM * northM);
    const bearingDeg = ((Math.atan2(eastM, northM) * RAD_TO_DEG) + 360) % 360;

    return {
      ...det,
      positioning_system: frame.positioning_system,
      signal_bands: frame.signal_bands,
      telemetry_source: frame.telemetry_source,
      latitude: Number(proj.lat.toFixed(6)),
      longitude: Number(proj.lon.toFixed(6)),
      altitude: Number(proj.alt.toFixed(2)),
      positional_error_m: Number(errorM.toFixed(3)),
      bearing_error_deg: Number(bearingDeg.toFixed(1)),
      east_error_m: Number(eastM.toFixed(3)),
      north_error_m: Number(northM.toFixed(3)),
      ray_slant_range_m: Number(proj.slantRangeM.toFixed(2)),
    };
  });

  const metrics = evaluateGeoreferencingAccuracy(detections);
  return { detections, metrics };
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

export function evaluateGeoreferencingAccuracy(
  detections: GeoreferencedDetection[],
  thresholdM = 10.0
): AccuracyMetrics {
  const errors = detections.map((d) => d.positional_error_m);
  const n = errors.length || 1;
  const mean = errors.reduce((a, b) => a + b, 0) / n;
  const rmse = Math.sqrt(errors.reduce((a, b) => a + b * b, 0) / n);
  const maxErr = errors.length ? Math.max(...errors) : 0;

  const classes: ObjectClass[] = ['person', 'vehicle', 'building', 'affected_area'];
  const perClass: ClassAccuracyStats[] = classes
    .map((cls) => {
      const clsErrors = detections
        .filter((d) => d.object_class === cls)
        .map((d) => d.positional_error_m);
      if (clsErrors.length === 0) return null;
      return {
        object_class: cls,
        count: clsErrors.length,
        mean_error_m: Number(
          (clsErrors.reduce((a, b) => a + b, 0) / clsErrors.length).toFixed(2)
        ),
        median_error_m: Number(median(clsErrors).toFixed(2)),
        max_error_m: Number(Math.max(...clsErrors).toFixed(2)),
      };
    })
    .filter((item): item is ClassAccuracyStats => item !== null);

  const firstDet = detections[0];
  return {
    positioning_system: firstDet?.positioning_system ?? 'NavIC',
    signal_bands: firstDet?.signal_bands ?? 'L1/L5/S',
    service_mode: 'SPS',
    telemetry_source: firstDet?.telemetry_source ?? 'synthetic_benchmark',
    coverage_context: 'Indian Landmass (NavIC Primary Service Area)',
    sample_count: detections.length,
    mean_positional_error_m: Number(mean.toFixed(2)),
    median_error_m: Number(median(errors).toFixed(2)),
    p95_error_m: Number(percentile(errors, 95).toFixed(2)),
    max_error_m: Number(maxErr.toFixed(2)),
    rmse_m: Number(rmse.toFixed(2)),
    threshold_m: thresholdM,
    compliant: mean <= thresholdM,
    per_class: perClass,
  };
}

export function detectionsToGeoJSON(detections: GeoreferencedDetection[]): string {
  const firstDet = detections[0];
  const fc = {
    type: 'FeatureCollection',
    name: 'ndem_dmsp_georeferenced_detections',
    positioning_system: firstDet?.positioning_system ?? 'NavIC',
    signal_bands: firstDet?.signal_bands ?? 'L1/L5/S',
    service_mode: 'SPS',
    telemetry_source: firstDet?.telemetry_source ?? 'synthetic_benchmark',
    coverage_context: 'Indian Landmass (NavIC Primary Service Area)',
    crs: {
      type: 'name',
      properties: { name: 'urn:ogc:def:crs:OGC:1.3:CRS84' },
    },
    features: detections.map((d) => ({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [d.longitude, d.latitude, d.altitude],
      },
      properties: {
        detection_id: d.detection_id,
        object_class: d.object_class,
        damage_status: d.damage_status,
        bbox_xyxy: d.bbox_xyxy,
        latitude: d.latitude,
        longitude: d.longitude,
        altitude: d.altitude,
        confidence: d.confidence,
        timestamp: d.timestamp,
        sector_id: d.sector_id,
        positional_error_m: d.positional_error_m,
        source_sensor: d.source_sensor,
        positioning_system: d.positioning_system,
        signal_bands: d.signal_bands,
        telemetry_source: d.telemetry_source,
      },
    })),
  };
  return JSON.stringify(fc, null, 2);
}

export function detectionsToCSV(detections: GeoreferencedDetection[]): string {
  const header = [
    'detection_id',
    'object_class',
    'damage_status',
    'bbox_xyxy',
    'latitude',
    'longitude',
    'altitude',
    'confidence',
    'timestamp',
    'positional_error_m',
    'positioning_system',
    'signal_bands',
    'telemetry_source',
  ].join(',');

  const rows = detections.map((d) =>
    [
      d.detection_id,
      d.object_class,
      d.damage_status,
      `"${JSON.stringify(d.bbox_xyxy)}"`,
      d.latitude.toFixed(6),
      d.longitude.toFixed(6),
      d.altitude.toFixed(2),
      d.confidence.toFixed(3),
      d.timestamp,
      d.positional_error_m.toFixed(3),
      d.positioning_system,
      d.signal_bands,
      d.telemetry_source,
    ].join(',')
  );

  return [header, ...rows].join('\n');
}
