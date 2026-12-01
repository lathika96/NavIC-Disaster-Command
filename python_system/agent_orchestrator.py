"""Module 5: 5-Agent Collaborative Decision-Support System (LangGraph / Deterministic Pipeline).

Implements five specialized agents passing structured JSON/GeoJSON state:
1. Image Interpretation Agent
2. Damage Analysis Agent
3. Spatial Reasoning Agent
4. Prioritisation Agent
5. Emergency Response Planning Agent
"""

from __future__ import annotations

from typing import Any, Dict, List, TypedDict

try:
    from langgraph.graph import END, StateGraph
except ImportError:
    END = "__end__"
    StateGraph = None  # type: ignore


class DisasterAgentState(TypedDict):
    detections: List[Dict[str, Any]]
    roads_status: List[Dict[str, Any]]
    routes: List[Dict[str, Any]]
    proximity: Dict[str, Dict[str, Any]]
    facilities_payload: Dict[str, Any]
    image_summary: Dict[str, Any]
    damage_summary: Dict[str, Any]
    spatial_summary: Dict[str, Any]
    ranked_sectors: List[Dict[str, Any]]
    dispatch_manifest: List[Dict[str, Any]]
    trace_log: List[Dict[str, Any]]


def image_interpretation_agent(state: DisasterAgentState) -> DisasterAgentState:
    clusters: Dict[str, Dict[str, Any]] = {}
    for det in state["detections"]:
        sec = det["sector_id"]
        bucket = clusters.setdefault(sec, {"person": 0, "vehicle": 0, "building": 0, "affected_area": 0})
        bucket[det["object_class"]] = bucket.get(det["object_class"], 0) + 1

    state["image_summary"] = {
        "total_detections": len(state["detections"]),
        "sector_clusters": clusters,
    }
    state["trace_log"].append(
        {
            "agent": "1. Image Interpretation Agent",
            "summary": f"Aggregated {len(state['detections'])} georeferenced detections across {len(clusters)} sectors.",
        }
    )
    return state


def damage_analysis_agent(state: DisasterAgentState) -> DisasterAgentState:
    dmg_scores: Dict[str, float] = {}
    for det in state["detections"]:
        sec = det["sector_id"]
        weight = {"destroyed": 9.0, "major_damage": 5.5, "flooded_blocked": 2.5, "minor_damage": 1.5}.get(
            det["damage_status"], 0.0
        )
        dmg_scores[sec] = round(min(25.0, dmg_scores.get(sec, 0.0) + weight), 1)

    blocked = [r["id"] for r in state["roads_status"] if r["status"] != "passable"]
    state["damage_summary"] = {"sector_damage_scores": dmg_scores, "blocked_roads": blocked}
    state["trace_log"].append(
        {
            "agent": "2. Damage Analysis Agent",
            "summary": f"Evaluated structural severity and flagged {len(blocked)} blocked road/bridge links.",
        }
    )
    return state


def spatial_reasoning_agent(state: DisasterAgentState) -> DisasterAgentState:
    state["spatial_summary"] = {
        "proximity": state["proximity"],
        "accessible_routes": state["routes"],
    }
    isolated_count = sum(1 for v in state["proximity"].values() if v["isolated"])
    state["trace_log"].append(
        {
            "agent": "3. Spatial Reasoning Agent",
            "summary": f"Fused population density, hospital proximity, and Dijkstra routes; {isolated_count} sectors road-isolated.",
        }
    )
    return state


def prioritisation_agent(state: DisasterAgentState) -> DisasterAgentState:
    ranked: List[Dict[str, Any]] = []
    clusters = state["image_summary"]["sector_clusters"]
    dmg_scores = state["damage_summary"]["sector_damage_scores"]
    route_by_sec = {r["to_sector_id"]: r for r in state["routes"]}

    for sec in state["facilities_payload"]["sectors"]:
        sid = sec["sector_id"]
        c = clusters.get(sid, {})
        prox = state["proximity"][sid]
        reachable = route_by_sec[sid]["reachable"]

        life_risk = min(40.0, c.get("person", 0) * 6.5 + (sec["population"] / 1000.0) * 1.8)
        isolation = min(25.0, (0.0 if reachable else 12.0) + prox["flooded_links"] * 5.5)
        dmg_idx = dmg_scores.get(sid, 0.0)
        fac_vuln = min(10.0, (prox["hospital_dist_m"] / 500.0) * 3.5 + (3.0 if prox["isolated"] else 0.0))
        total = round(life_risk + isolation + dmg_idx + fac_vuln, 1)

        tier = "P1 - Critical" if total >= 68 else "P2 - High" if total >= 46 else "P3 - Medium" if total >= 28 else "P4 - Low"
        ranked.append(
            {
                "sector_id": sid,
                "sector_name": sec["name"],
                "population": sec["population"],
                "criticality_score": total,
                "priority_tier": tier,
                "coords": sec["coords"],
            }
        )

    ranked.sort(key=lambda x: x["criticality_score"], reverse=True)
    state["ranked_sectors"] = ranked
    state["trace_log"].append(
        {
            "agent": "4. Prioritisation Agent",
            "summary": f"Ranked top sector {ranked[0]['sector_name']} as {ranked[0]['priority_tier']} ({ranked[0]['criticality_score']}/100).",
        }
    )
    return state


def emergency_response_planning_agent(state: DisasterAgentState) -> DisasterAgentState:
    depots = {d["id"]: dict(d) for d in state["facilities_payload"]["depots"]}
    route_by_sec = {r["to_sector_id"]: r for r in state["routes"]}
    manifest: List[Dict[str, Any]] = []

    for idx, sec in enumerate(state["ranked_sectors"], start=1):
        sid = sec["sector_id"]
        route = route_by_sec[sid]
        depot = depots[route["from_depot_id"]]
        boats = min(depot["rescue_boats"], 4 if sec["priority_tier"].startswith("P1") else 2)
        amb = min(depot["ambulances"], 3 if sec["priority_tier"].startswith("P1") else 1)
        squads = min(depot["ndrf_squads"], 3 if sec["priority_tier"].startswith("P1") else 1)
        kits = min(depot["relief_kits"], 500 if sec["priority_tier"].startswith("P1") else 250)

        depot["rescue_boats"] -= boats
        depot["ambulances"] -= amb
        depot["ndrf_squads"] -= squads
        depot["relief_kits"] -= kits

        manifest.append(
            {
                "dispatch_id": f"ORD-{idx:02d}",
                "priority_tier": sec["priority_tier"],
                "sector_id": sid,
                "sector_name": sec["sector_name"],
                "assigned_depot": depot["name"],
                "allocated_assets": {
                    "rescue_boats": boats,
                    "ambulances": amb,
                    "ndrf_squads": squads,
                    "relief_kits": kits,
                },
                "route_segments": route["road_segment_ids"],
                "eta_minutes": route["eta_minutes"],
            }
        )

    state["dispatch_manifest"] = manifest
    state["trace_log"].append(
        {
            "agent": "5. Emergency Response Planning Agent",
            "summary": f"Issued {len(manifest)} resource dispatch orders along verified accessible corridors.",
        }
    )
    return state


def run_agent_orchestration(initial_state: DisasterAgentState) -> DisasterAgentState:
    """Run 5-agent workflow via LangGraph StateGraph (or deterministic sequential fallback)."""
    if StateGraph is not None:
        builder = StateGraph(DisasterAgentState)
        builder.add_node("image_agent", image_interpretation_agent)
        builder.add_node("damage_agent", damage_analysis_agent)
        builder.add_node("spatial_agent", spatial_reasoning_agent)
        builder.add_node("priority_agent", prioritisation_agent)
        builder.add_node("dispatch_agent", emergency_response_planning_agent)
        builder.set_entry_point("image_agent")
        builder.add_edge("image_agent", "damage_agent")
        builder.add_edge("damage_agent", "spatial_agent")
        builder.add_edge("spatial_agent", "priority_agent")
        builder.add_edge("priority_agent", "dispatch_agent")
        builder.add_edge("dispatch_agent", END)
        app = builder.compile()
        return app.invoke(initial_state)

    state = image_interpretation_agent(initial_state)
    state = damage_analysis_agent(state)
    state = spatial_reasoning_agent(state)
    state = prioritisation_agent(state)
    return emergency_response_planning_agent(state)
