"""Module 3: Photogrammetric Georeferencing & <=10m Accuracy Validator.

Projects 2D bounding-box ground contact points (bottom-center pixel (u, v))
to real-world WGS84 (latitude, longitude, altitude) coordinates using:
- Pinhole camera intrinsics matrix K + Brown-Conrady radial undistortion
- 3D camera-to-ENU rotation matrix R(roll, pitch, yaw)
- UAV NavIC (L1/L5/S SPS) position & DEM elevation ray-plane intersection
Evaluates Mean, Median, and Max positional errors in metres (UTM projection)
and enforces the <= 10.0 metre Mean Positional Error (MPE) requirement.
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any, Dict, List, Tuple

import geopandas as gpd
import numpy as np
import pandas as pd
from pyproj import CRS, Transformer
from shapely.geometry import Point

WGS84_A = 6378137.0
WGS84_E2 = 0.00669437999014


def _radii_of_curvature(lat_deg: float) -> Tuple[float, float]:
    phi = math.radians(lat_deg)
    sin_phi = math.sin(phi)
    denom = math.sqrt(1.0 - WGS84_E2 * sin_phi * sin_phi)
    rn = WGS84_A / denom
    rm = (WGS84_A * (1.0 - WGS84_E2)) / (denom ** 3)
    return rm, rn


def enu_to_wgs84(east_m: float, north_m: float, ref_lat: float, ref_lon: float) -> Tuple[float, float]:
    rm, rn = _radii_of_curvature(ref_lat)
    d_lat = math.degrees(north_m / rm)
    d_lon = math.degrees(east_m / (rn * math.cos(math.radians(ref_lat))))
    return ref_lat + d_lat, ref_lon + d_lon


def wgs84_to_enu(lat: float, lon: float, ref_lat: float, ref_lon: float) -> Tuple[float, float]:
    rm, rn = _radii_of_curvature(ref_lat)
    north_m = math.radians(lat - ref_lat) * rm
    east_m = math.radians(lon - ref_lon) * rn * math.cos(math.radians(ref_lat))
    return east_m, north_m


def build_camera_to_enu_matrix(roll_deg: float, pitch_deg: float, yaw_deg: float) -> np.ndarray:
    """Build 3x3 rotation matrix R mapping Camera (+X right, +Y down, +Z optical) to ENU."""
    yaw = math.radians(yaw_deg)
    pitch = math.radians(pitch_deg)
    roll = math.radians(roll_deg)

    cos_p, sin_p = math.cos(pitch), math.sin(pitch)
    cos_y, sin_y = math.cos(yaw), math.sin(yaw)

    z_enu = np.array([cos_p * sin_y, cos_p * cos_y, sin_p], dtype=np.float64)
    x0_enu = np.array([cos_y, -sin_y, 0.0], dtype=np.float64)
    y0_enu = np.cross(z_enu, x0_enu)

    cos_r, sin_r = math.cos(roll), math.sin(roll)
    x_enu = cos_r * x0_enu + sin_r * y0_enu
    y_enu = -sin_r * x0_enu + cos_r * y0_enu

    return np.column_stack([x_enu, y_enu, z_enu])


def undistort_pixel(u: float, v: float, telemetry: Dict[str, Any]) -> np.ndarray:
    """Iterative Brown-Conrady undistortion returning unit ray vector in camera frame."""
    fx = float(telemetry["fx"])
    fy = float(telemetry["fy"])
    cx = float(telemetry["cx"])
    cy = float(telemetry["cy"])
    k1 = float(telemetry.get("k1", 0.0))
    k2 = float(telemetry.get("k2", 0.0))

    xd = (u - cx) / fx
    yd = (v - cy) / fy
    xn, yn = xd, yd
    for _ in range(5):
        r2 = xn * xn + yn * yn
        radial = 1.0 + k1 * r2 + k2 * r2 * r2
        xn = xd / radial
        yn = yd / radial

    ray = np.array([xn, yn, 1.0], dtype=np.float64)
    return ray / np.linalg.norm(ray)


def project_ground_to_pixel(
    target_lat: float,
    target_lon: float,
    target_alt: float,
    telemetry: Dict[str, Any],
) -> Tuple[float, float, bool]:
    """Forward-project ground WGS84 coordinate into distorted image pixel (u, v)."""
    east_m, north_m = wgs84_to_enu(
        target_lat, target_lon, float(telemetry["drone_lat"]), float(telemetry["drone_lon"])
    )
    up_m = target_alt - float(telemetry["drone_alt"])
    p_enu = np.array([east_m, north_m, up_m], dtype=np.float64)

    R = build_camera_to_enu_matrix(
        float(telemetry["roll"]), float(telemetry["pitch"]), float(telemetry["yaw"])
    )
    p_cam = R.T @ p_enu
    if p_cam[2] <= 1.0:
        return -1.0, -1.0, False

    xn, yn = p_cam[0] / p_cam[2], p_cam[1] / p_cam[2]
    r2 = xn * xn + yn * yn
    k1 = float(telemetry.get("k1", 0.0))
    k2 = float(telemetry.get("k2", 0.0))
    radial = 1.0 + k1 * r2 + k2 * r2 * r2

    u = float(telemetry["fx"]) * (xn * radial) + float(telemetry["cx"])
    v = float(telemetry["fy"]) * (yn * radial) + float(telemetry["cy"])
    visible = 24.0 <= u <= 1256.0 and 24.0 <= v <= 696.0
    return u, v, visible


def georeference_pixel_to_wgs84(
    u: float,
    v: float,
    telemetry: Dict[str, Any],
) -> Tuple[float, float, float]:
    """Back-project pixel (u, v) ray to DEM elevation plane and return (lat, lon, alt)."""
    ray_cam = undistort_pixel(u, v, telemetry)
    R = build_camera_to_enu_matrix(
        float(telemetry["roll"]), float(telemetry["pitch"]), float(telemetry["yaw"])
    )
    ray_enu = R @ ray_cam
    dem_alt = float(telemetry.get("dem_ground_alt", 0.0))
    drone_alt = float(telemetry["drone_alt"])

    dz = min(float(ray_enu[2]), -0.05)
    t = max(5.0, (dem_alt - drone_alt) / dz)
    east_m = t * float(ray_enu[0])
    north_m = t * float(ray_enu[1])
    lat, lon = enu_to_wgs84(east_m, north_m, float(telemetry["drone_lat"]), float(telemetry["drone_lon"]))
    return lat, lon, dem_alt


def export_detections(
    detections: List[Dict[str, Any]],
    output_dir: Path | str = Path("outputs"),
) -> Tuple[gpd.GeoDataFrame, Path, Path]:
    """Export georeferenced detections to detections.geojson and detections.csv."""
    out = Path(output_dir)
    out.mkdir(parents=True, exist_ok=True)

    df = pd.DataFrame(detections)
    if "positioning_system" not in df.columns:
        df["positioning_system"] = "NavIC"
    if "signal_bands" not in df.columns:
        df["signal_bands"] = "L1/L5/S"
    if "telemetry_source" not in df.columns:
        df["telemetry_source"] = "synthetic_benchmark"

    csv_path = out / "detections.csv"
    df[
        [
            "detection_id",
            "object_class",
            "damage_status",
            "bbox_xyxy",
            "latitude",
            "longitude",
            "altitude",
            "confidence",
            "timestamp",
            "positioning_system",
            "signal_bands",
            "telemetry_source",
        ]
    ].to_csv(csv_path, index=False)

    gdf = gpd.GeoDataFrame(
        df,
        geometry=[Point(r["longitude"], r["latitude"]) for r in detections],
        crs="EPSG:4326",
    )
    geojson_path = out / "detections.geojson"
    gdf.to_file(geojson_path, driver="GeoJSON")
    return gdf, geojson_path, csv_path


def evaluate_georeferencing_accuracy(
    predicted_gdf: gpd.GeoDataFrame,
    ground_truth_gdf: gpd.GeoDataFrame,
    threshold_m: float = 10.0,
) -> Dict[str, Any]:
    """Evaluate Mean, Median, and Max positional errors in metres using local UTM projection."""
    merged = predicted_gdf.merge(
        ground_truth_gdf[["detection_id", "geometry"]],
        on="detection_id",
        suffixes=("_pred", "_gt"),
    )

    mean_lat = float(merged["latitude"].mean())
    mean_lon = float(merged["longitude"].mean())
    utm_zone = int((mean_lon + 180.0) // 6.0) + 1
    epsg = 32600 + utm_zone if mean_lat >= 0 else 32700 + utm_zone
    transformer = Transformer.from_crs("EPSG:4326", CRS.from_epsg(epsg), always_xy=True)

    errors_m: List[float] = []
    for _, row in merged.iterrows():
        px, py = transformer.transform(row["geometry_pred"].x, row["geometry_pred"].y)
        gx, gy = transformer.transform(row["geometry_gt"].x, row["geometry_gt"].y)
        errors_m.append(math.hypot(px - gx, py - gy))

    arr = np.array(errors_m, dtype=np.float64)
    mpe = float(np.mean(arr))
    return {
        "positioning_system": "NavIC",
        "signal_bands": "L1/L5/S",
        "service_mode": "SPS",
        "coverage_context": "Indian Landmass (NavIC Primary Service Area)",
        "telemetry_source": "synthetic_benchmark",
        "sample_count": len(arr),
        "utm_epsg": epsg,
        "mean_positional_error_m": round(mpe, 3),
        "median_error_m": round(float(np.median(arr)), 3),
        "max_error_m": round(float(np.max(arr)), 3),
        "rmse_m": round(float(np.sqrt(np.mean(arr ** 2))), 3),
        "threshold_m": threshold_m,
        "compliant": bool(mpe <= threshold_m),
        "per_detection_errors_m": [round(float(x), 3) for x in arr],
    }
