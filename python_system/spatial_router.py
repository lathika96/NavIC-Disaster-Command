"""Module 4: Spatial Reasoning & Accessible Emergency Route Planning.

Overlays flood/debris hazard polygons onto the GIS road network using GeoPandas + Shapely,
marks intersecting road corridors and bridges as impassable, and solves shortest accessible
emergency routes using NetworkX Dijkstra search.
"""

from __future__ import annotations

import math
from typing import Any, Dict, List, Tuple

import geopandas as gpd
import networkx as nx
from shapely.geometry import Point


def _haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6378137.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def assess_road_passability(
    roads_gdf: gpd.GeoDataFrame,
    hazards_gdf: gpd.GeoDataFrame,
) -> gpd.GeoDataFrame:
    """Flag road segments and bridges intersecting disaster flood/collapse zones as impassable."""
    union_hazard = hazards_gdf.geometry.unary_union
    statuses: List[str] = []
    for _, row in roads_gdf.iterrows():
        if row.geometry.intersects(union_hazard):
            statuses.append("flooded_blocked")
        else:
            statuses.append("passable")
    out = roads_gdf.copy()
    out["status"] = statuses
    return out


def build_accessible_graph(roads_gdf: gpd.GeoDataFrame) -> nx.Graph:
    """Build weighted NetworkX graph containing strictly passable road segments."""
    graph = nx.Graph()
    for _, row in roads_gdf.iterrows():
        if row["status"] != "passable":
            continue
        graph.add_edge(
            row["from"],
            row["to"],
            id=row["id"],
            name=row["name"],
            length_m=float(row["length_m"]),
        )
    return graph


def plan_emergency_routes(
    roads_gdf: gpd.GeoDataFrame,
    hazards_gdf: gpd.GeoDataFrame,
    facilities_payload: Dict[str, Any],
) -> Tuple[gpd.GeoDataFrame, List[Dict[str, Any]], Dict[str, Dict[str, Any]]]:
    """Compute shortest accessible depot-to-sector routes and facility proximity."""
    evaluated_roads = assess_road_passability(roads_gdf, hazards_gdf)
    graph = build_accessible_graph(evaluated_roads)
    blocked_ids = evaluated_roads[evaluated_roads["status"] != "passable"]["id"].tolist()

    depots = facilities_payload["depots"]
    sectors = facilities_payload["sectors"]
    hospitals = [f for f in facilities_payload["facilities"] if f["type"] == "hospital"]
    shelters = [f for f in facilities_payload["facilities"] if f["type"] == "shelter"]

    routes: List[Dict[str, Any]] = []
    proximity: Dict[str, Dict[str, Any]] = {}

    for sec in sectors:
        best_route: Dict[str, Any] | None = None
        for depot in depots:
            try:
                node_path = nx.shortest_path(
                    graph, source=depot["node_id"], target=sec["node_id"], weight="length_m"
                )
                dist_m = nx.shortest_path_length(
                    graph, source=depot["node_id"], target=sec["node_id"], weight="length_m"
                )
                edge_ids = [graph[node_path[k]][node_path[k + 1]]["id"] for k in range(len(node_path) - 1)]
                candidate = {
                    "from_depot_id": depot["id"],
                    "from_depot_name": depot["name"],
                    "to_sector_id": sec["sector_id"],
                    "reachable": True,
                    "total_distance_m": round(float(dist_m), 1),
                    "eta_minutes": round(float(dist_m) / 400.0 + 2.0, 1),
                    "road_segment_ids": edge_ids,
                    "node_path": node_path,
                    "avoided_blocked_segments": blocked_ids,
                }
                if best_route is None or candidate["total_distance_m"] < best_route["total_distance_m"]:
                    best_route = candidate
            except (nx.NetworkXNoPath, nx.NodeNotFound):
                continue

        if best_route is None:
            best_route = {
                "from_depot_id": depots[0]["id"],
                "from_depot_name": depots[0]["name"],
                "to_sector_id": sec["sector_id"],
                "reachable": False,
                "total_distance_m": None,
                "eta_minutes": None,
                "road_segment_ids": [],
                "node_path": [],
                "avoided_blocked_segments": blocked_ids,
            }
        routes.append(best_route)

        s_lat, s_lon = sec["coords"]
        nearest_hosp = min(
            hospitals, key=lambda h: _haversine_m(s_lat, s_lon, h["coords"][0], h["coords"][1])
        )
        nearest_shel = min(
            shelters, key=lambda s: _haversine_m(s_lat, s_lon, s["coords"][0], s["coords"][1])
        )
        incident = evaluated_roads[
            (evaluated_roads["from"] == sec["node_id"]) | (evaluated_roads["to"] == sec["node_id"])
        ]
        flooded_links = int((incident["status"] != "passable").sum())
        proximity[sec["sector_id"]] = {
            "nearest_hospital": nearest_hosp["name"],
            "hospital_dist_m": round(_haversine_m(s_lat, s_lon, *nearest_hosp["coords"]), 1),
            "nearest_shelter": nearest_shel["name"],
            "shelter_dist_m": round(_haversine_m(s_lat, s_lon, *nearest_shel["coords"]), 1),
            "flooded_links": flooded_links,
            "isolated": not best_route["reachable"] or flooded_links >= 2,
        }

    return evaluated_roads, routes, proximity
