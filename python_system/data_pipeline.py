"""Module 1: Multimodal Data Ingestion & Synthetic Disaster Dataset Generator.

Generates and loads synchronized UAV video frames + telemetry, multi-temporal
pre/post-disaster optical and C-band SAR satellite tiles, and NDEM-aligned GIS
GeoJSON layers (roads, population grid, critical facilities, emergency depots).
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Tuple

import cv2
import geopandas as gpd
import numpy as np
import pandas as pd
import rasterio
from rasterio.transform import from_origin
from shapely.geometry import LineString, Point, Polygon

from georef_engine import enu_to_wgs84, project_ground_to_pixel


@dataclass
class CameraIntrinsics:
    fx: float = 920.0
    fy: float = 920.0
    cx: float = 640.0
    cy: float = 360.0
    width: int = 1280
    height: int = 720
    k1: float = -0.042
    k2: float = 0.011


def generate_synthetic_disaster_dataset(
    output_dir: Path | str = Path("data/sample_mission"),
    center_lat: float = 13.0215,
    center_lon: float = 80.2215,
    dem_alt_m: float = 8.5,
    num_frames: int = 36,
    seed: int = 202604,
) -> Dict[str, Path]:
    """Generate a self-contained multimodal flood & structural damage dataset."""
    out = Path(output_dir)
    for sub in ["uav", "satellite", "gis", "ground_truth"]:
        (out / sub).mkdir(parents=True, exist_ok=True)

    rng = np.random.default_rng(seed)
    intrinsics = CameraIntrinsics()

    # 1. Generate UAV Telemetry CSV & Synthetic Aerial Video (raw_uav.mp4)
    base_time = datetime(2026, 11, 30, 6, 15, 0, tzinfo=timezone.utc)
    telemetry_rows: List[Dict[str, Any]] = []
    video_path = out / "uav" / "raw_uav.mp4"
    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
    writer = cv2.VideoWriter(str(video_path), fourcc, 6.0, (intrinsics.width, intrinsics.height))

    for i in range(num_frames):
        row_idx = i // 6
        col_idx = i % 6 if row_idx % 2 == 0 else 5 - (i % 6)
        east_m = -240.0 + col_idx * 110.0
        north_m = -320.0 + row_idx * 125.0
        drone_lat, drone_lon = enu_to_wgs84(east_m, north_m, center_lat, center_lon)

        telemetry_rows.append(
            {
                "frame_index": i,
                "timestamp": (base_time + timedelta(seconds=i * 2)).isoformat(),
                "positioning_system": "NavIC",
                "signal_bands": "L1/L5/S",
                "service_mode": "SPS",
                "telemetry_source": "synthetic_benchmark",
                "drone_lat": round(drone_lat, 7),
                "drone_lon": round(drone_lon, 7),
                "drone_alt": round(158.5 + math.sin(i * 0.4) * 1.4, 3),
                "dem_ground_alt": dem_alt_m,
                "roll": round(math.sin(i * 0.35) * 1.4, 3),
                "pitch": round(-68.0 + math.cos(i * 0.25) * 1.1, 3),
                "yaw": 15.0 if row_idx % 2 == 0 else 345.0,
                "fx": intrinsics.fx,
                "fy": intrinsics.fy,
                "cx": intrinsics.cx,
                "cy": intrinsics.cy,
                "k1": intrinsics.k1,
                "k2": intrinsics.k2,
            }
        )

    telemetry_df = pd.DataFrame(telemetry_rows)
    telemetry_csv = out / "uav" / "telemetry.csv"
    telemetry_df.to_csv(telemetry_csv, index=False)

    # 2. Ground-Truth Objects & Forward-Projected Pixel Detections
    gt_specs = [
        ("DET-001", "SEC-A", 95.0, 15.0, "person", "flooded_blocked", 18, 34),
        ("DET-002", "SEC-A", 110.0, 28.0, "person", "flooded_blocked", 16, 32),
        ("DET-003", "SEC-A", 132.0, 8.0, "person", "major_damage", 19, 35),
        ("DET-004", "SEC-A", 82.0, -18.0, "vehicle", "flooded_blocked", 46, 28),
        ("DET-005", "SEC-A", 105.0, -5.0, "building", "destroyed", 92, 74),
        ("DET-006", "SEC-A", 155.0, 22.0, "building", "major_damage", 84, 68),
        ("DET-007", "SEC-B", -115.0, 210.0, "person", "flooded_blocked", 17, 32),
        ("DET-008", "SEC-B", -140.0, 185.0, "vehicle", "flooded_blocked", 42, 26),
        ("DET-009", "SEC-B", -105.0, 195.0, "building", "major_damage", 88, 70),
        ("DET-010", "SEC-C", 155.0, -225.0, "person", "flooded_blocked", 17, 30),
        ("DET-011", "SEC-C", 182.0, -210.0, "vehicle", "flooded_blocked", 45, 27),
        ("DET-012", "SEC-D", 245.0, 305.0, "building", "minor_damage", 82, 62),
    ]

    gt_records: List[Dict[str, Any]] = []
    frame_detections: Dict[int, List[Dict[str, Any]]] = {i: [] for i in range(num_frames)}

    for det_id, sec_id, e_m, n_m, cls, dmg, w_px, h_px in gt_specs:
        gt_lat, gt_lon = enu_to_wgs84(e_m, n_m, center_lat, center_lon)
        best_idx = 0
        best_dist = float("inf")
        best_uv = (640.0, 360.0)

        for idx, row in telemetry_df.iterrows():
            u, v, visible = project_ground_to_pixel(gt_lat, gt_lon, dem_alt_m, row.to_dict())
            if visible:
                dist = math.hypot(u - intrinsics.cx, v - intrinsics.cy)
                if dist < best_dist:
                    best_dist = dist
                    best_idx = int(idx)
                    best_uv = (u, v)

        u_noisy = float(np.clip(best_uv[0] + rng.normal(0.0, 2.2), 20, intrinsics.width - 20))
        v_noisy = float(np.clip(best_uv[1] + rng.normal(0.0, 2.2), 40, intrinsics.height - 12))
        bbox = [
            round(u_noisy - w_px / 2.0, 1),
            round(v_noisy - h_px, 1),
            round(u_noisy + w_px / 2.0, 1),
            round(v_noisy, 1),
        ]

        rec = {
            "detection_id": det_id,
            "frame_index": best_idx,
            "sector_id": sec_id,
            "object_class": cls,
            "damage_status": dmg,
            "bbox_xyxy": bbox,
            "confidence": round(float(rng.uniform(0.84, 0.97)), 3),
            "gt_lat": round(gt_lat, 7),
            "gt_lon": round(gt_lon, 7),
            "gt_alt": dem_alt_m,
            "timestamp": telemetry_rows[best_idx]["timestamp"],
            "positioning_system": "NavIC",
            "signal_bands": "L1/L5/S",
            "telemetry_source": "synthetic_benchmark",
        }
        gt_records.append(rec)
        frame_detections[best_idx].append(rec)

    # Render synthetic UAV video frames with realistic flooded river corridor & targets
    for i in range(num_frames):
        frame = np.full((intrinsics.height, intrinsics.width, 3), (48, 66, 78), dtype=np.uint8)
        # Muddy floodwater band + dry embankment
        cv2.rectangle(frame, (0, 220), (intrinsics.width, 540), (62, 84, 108), -1)
        cv2.line(frame, (0, 380), (intrinsics.width, 380), (96, 102, 108), 26)
        for det in frame_detections[i]:
            x1, y1, x2, y2 = [int(v) for v in det["bbox_xyxy"]]
            color = (0, 90, 240) if det["object_class"] == "person" else (40, 180, 220)
            cv2.rectangle(frame, (x1, y1), (x2, y2), color, -1)
        writer.write(frame)
    writer.release()

    gt_gdf = gpd.GeoDataFrame(
        gt_records,
        geometry=[Point(r["gt_lon"], r["gt_lat"]) for r in gt_records],
        crs="EPSG:4326",
    )
    gt_geojson = out / "ground_truth" / "ground_truth.geojson"
    gt_gdf.to_file(gt_geojson, driver="GeoJSON")

    # 3. Generate Pre/Post Optical + SAR GeoTIFFs (EPSG:4326)
    res_deg = 0.00005
    transform = from_origin(center_lon - 0.006, center_lat + 0.006, res_deg, res_deg)
    pre_tile = rng.integers(80, 160, (3, 240, 240), dtype=np.uint8)
    post_tile = pre_tile.copy()
    post_tile[:, 80:170, 90:190] = np.array([120, 95, 70], dtype=np.uint8)[:, None, None]
    sar_tile = rng.normal(-8.0, 2.5, (1, 240, 240)).astype(np.float32)
    sar_tile[0, 80:170, 90:190] = -18.6  # Specular water backscatter drop

    for fname, arr, dtype in [
        ("pre_optical.tif", pre_tile, "uint8"),
        ("post_optical.tif", post_tile, "uint8"),
        ("post_sar_vv.tif", sar_tile, "float32"),
    ]:
        with rasterio.open(
            out / "satellite" / fname,
            "w",
            driver="GTiff",
            height=arr.shape[1],
            width=arr.shape[2],
            count=arr.shape[0],
            dtype=dtype,
            crs="EPSG:4326",
            transform=transform,
        ) as dst:
            dst.write(arr)

    # 4. Generate GIS GeoJSON Layers (Flood Polygons, Roads, Facilities, Depots)
    def poly_from_enu(cx: float, cy: float, rx: float, ry: float) -> Polygon:
        pts = [
            enu_to_wgs84(cx + rx * math.cos(a), cy + ry * math.sin(a), center_lat, center_lon)[::-1]
            for a in np.linspace(0, 2 * math.pi, 10, endpoint=False)
        ]
        return Polygon(pts)

    flood_gdf = gpd.GeoDataFrame(
        [
            {"id": "HZ-01", "name": "East Bank River Overflow", "severity": "severe", "water_depth_m": 2.4},
            {"id": "HZ-02", "name": "North Colony Inundation", "severity": "severe", "water_depth_m": 1.8},
            {"id": "HZ-03", "name": "South Causeway Surge", "severity": "moderate", "water_depth_m": 1.15},
        ],
        geometry=[
            poly_from_enu(120, 40, 175, 130),
            poly_from_enu(-110, 190, 145, 95),
            poly_from_enu(200, -210, 135, 105),
        ],
        crs="EPSG:4326",
    )
    flood_path = out / "gis" / "flood_polygons.geojson"
    flood_gdf.to_file(flood_path, driver="GeoJSON")

    # Road Graph Nodes & Edges
    nodes_enu = {
        "N1": (-480, -380),
        "N2": (-220, -360),
        "N3": (80, -350),
        "N4": (440, -360),
        "N5": (-460, -30),
        "N6": (-180, -20),
        "N7": (120, 10),
        "N8": (430, 20),
        "N9": (-430, 340),
        "N10": (-130, 320),
        "N11": (160, 330),
        "N12": (440, 340),
    }
    edges = [
        ("R01", "Outer West Arterial", "N1", "N5", "highway"),
        ("R02", "Highland North Link", "N5", "N9", "highway"),
        ("R03", "South Bypass Highway", "N1", "N2", "arterial"),
        ("R04", "South Causeway Corridor", "N2", "N3", "arterial"),
        ("R05", "SE Relief Feeder", "N3", "N4", "arterial"),
        ("R06", "Medical Link Road", "N5", "N6", "arterial"),
        ("R07", "Central Steel Bridge", "N6", "N7", "bridge"),
        ("R08", "East Basin Trunk Road", "N7", "N8", "arterial"),
        ("R09", "East Perimeter Bypass", "N4", "N8", "highway"),
        ("R10", "NE Elevated Corridor", "N8", "N12", "highway"),
        ("R11", "North Shelter Link", "N9", "N10", "arterial"),
        ("R12", "Upper River Bridge", "N10", "N11", "bridge"),
        ("R13", "NE Ward Avenue", "N11", "N12", "arterial"),
    ]
    road_rows = []
    road_geoms = []
    for rid, rname, u_id, v_id, rtype in edges:
        lat1, lon1 = enu_to_wgs84(*nodes_enu[u_id], center_lat, center_lon)
        lat2, lon2 = enu_to_wgs84(*nodes_enu[v_id], center_lat, center_lon)
        length_m = round(math.hypot(nodes_enu[v_id][0] - nodes_enu[u_id][0], nodes_enu[v_id][1] - nodes_enu[u_id][1]), 1)
        road_rows.append({"id": rid, "name": rname, "from": u_id, "to": v_id, "road_type": rtype, "length_m": length_m})
        road_geoms.append(LineString([(lon1, lat1), (lon2, lat2)]))

    roads_gdf = gpd.GeoDataFrame(road_rows, geometry=road_geoms, crs="EPSG:4326")
    roads_path = out / "gis" / "roads.geojson"
    roads_gdf.to_file(roads_path, driver="GeoJSON")

    # Facilities & Depots JSON
    facilities_path = out / "gis" / "facilities_and_depots.json"
    facilities_payload = {
        "facilities": [
            {"id": "FAC-H1", "name": "District Trauma Hospital", "type": "hospital", "coords": enu_to_wgs84(-455, -20, center_lat, center_lon)},
            {"id": "FAC-S1", "name": "NW Polytechnic Shelter", "type": "shelter", "coords": enu_to_wgs84(-425, 345, center_lat, center_lon)},
            {"id": "FAC-S2", "name": "North High-Ground Shelter", "type": "shelter", "coords": enu_to_wgs84(445, 335, center_lat, center_lon)},
        ],
        "depots": [
            {"id": "DEP-WEST", "name": "NDRF West Base", "node_id": "N1", "coords": enu_to_wgs84(-480, -380, center_lat, center_lon), "rescue_boats": 10, "ambulances": 8, "ndrf_squads": 6, "relief_kits": 1400},
            {"id": "DEP-EAST", "name": "SDRF SE Depot", "node_id": "N4", "coords": enu_to_wgs84(440, -360, center_lat, center_lon), "rescue_boats": 8, "ambulances": 5, "ndrf_squads": 4, "relief_kits": 1100},
        ],
        "sectors": [
            {"sector_id": "SEC-A", "name": "Riverfront Central Ward", "node_id": "N7", "population": 6850, "coords": enu_to_wgs84(115, 20, center_lat, center_lon)},
            {"sector_id": "SEC-B", "name": "North Colony Lowlands", "node_id": "N10", "population": 4920, "coords": enu_to_wgs84(-125, 255, center_lat, center_lon)},
            {"sector_id": "SEC-C", "name": "South Causeway Settlement", "node_id": "N3", "population": 3180, "coords": enu_to_wgs84(140, -290, center_lat, center_lon)},
            {"sector_id": "SEC-D", "name": "NE Ward Residential Block", "node_id": "N11", "population": 2640, "coords": enu_to_wgs84(230, 295, center_lat, center_lon)},
        ],
    }
    facilities_path.write_text(json.dumps(facilities_payload, indent=2))

    return {
        "video": video_path,
        "telemetry": telemetry_csv,
        "ground_truth": gt_geojson,
        "flood_polygons": flood_path,
        "roads": roads_path,
        "facilities": facilities_path,
    }


if __name__ == "__main__":
    artifacts = generate_synthetic_disaster_dataset()
    print("Generated multimodal mission dataset:", {k: str(v) for k, v in artifacts.items()})
