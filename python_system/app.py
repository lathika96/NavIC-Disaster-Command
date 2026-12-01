"""Module 6: Interactive Post-Mission Command Dashboard (Streamlit).

Launch with:
    streamlit run app.py
"""

from __future__ import annotations

import json
from pathlib import Path

import folium
import geopandas as gpd
import pandas as pd
import plotly.express as px
import streamlit as st
from streamlit_folium import st_folium

from agent_orchestrator import DisasterAgentState, run_agent_orchestration
from data_pipeline import generate_synthetic_disaster_dataset
from georef_engine import evaluate_georeferencing_accuracy, export_detections
from spatial_router import plan_emergency_routes
from vision_edge import EdgeDisasterDetector

st.set_page_config(
    page_title="NavIC Disaster Command",
    layout="wide",
)
st.title("NavIC Disaster Command")
st.caption(
    "Agentic AI Disaster Assessment & Emergency Response System (ISRO DMSP · NavIC L1/L5/S · NDEM)"
)

if st.sidebar.button("Generate & Execute Full Mission Pipeline", type="primary") or not Path("outputs/detections.geojson").exists():
    paths = generate_synthetic_disaster_dataset()
    telemetry_df = pd.read_csv(paths["telemetry"])
    gt_gdf = gpd.read_file(paths["ground_truth"])
    gt_records = gt_gdf.drop(columns=["geometry"]).to_dict(orient="records")

    detector = EdgeDisasterDetector(use_fp16=True)
    enriched, edge_report = detector.infer_and_annotate_video(
        paths["video"], telemetry_df, gt_records, Path("outputs/annotated_uav.mp4")
    )
    pred_gdf, geojson_path, csv_path = export_detections(enriched)
    accuracy = evaluate_georeferencing_accuracy(pred_gdf, gt_gdf)

    roads_gdf = gpd.read_file(paths["roads"])
    hazards_gdf = gpd.read_file(paths["flood_polygons"])
    facilities_payload = json.loads(paths["facilities"].read_text())
    evaluated_roads, routes, proximity = plan_emergency_routes(roads_gdf, hazards_gdf, facilities_payload)

    agent_state: DisasterAgentState = {
        "detections": enriched,
        "roads_status": evaluated_roads.drop(columns=["geometry"]).to_dict(orient="records"),
        "routes": routes,
        "proximity": proximity,
        "facilities_payload": facilities_payload,
        "image_summary": {},
        "damage_summary": {},
        "spatial_summary": {},
        "ranked_sectors": [],
        "dispatch_manifest": [],
        "trace_log": [],
    }
    final_state = run_agent_orchestration(agent_state)
    st.session_state["mission"] = {
        "paths": {k: str(v) for k, v in paths.items()},
        "edge_report": edge_report,
        "accuracy": accuracy,
        "pred_gdf": pred_gdf,
        "gt_gdf": gt_gdf,
        "roads_gdf": evaluated_roads,
        "hazards_gdf": hazards_gdf,
        "facilities": facilities_payload,
        "agent_state": final_state,
        "geojson_path": str(geojson_path),
        "csv_path": str(csv_path),
    }

mission = st.session_state.get("mission")
if mission:
    tab1, tab2, tab3, tab4 = st.tabs([
        "1. Edge Video & Telemetry",
        "2. Geospatial Map",
        "3. Georeferencing <=10m Report",
        "4. Agentic Dispatch Center",
    ])

    with tab1:
        c1, c2 = st.columns(2)
        c1.subheader("Raw UAV Stream")
        c1.video(mission["paths"]["video"])
        c2.subheader("Annotated Edge Detection Stream")
        c2.video("outputs/annotated_uav.mp4")
        rep = mission["edge_report"]
        st.metric("Throughput (FP16)", f"{rep.throughput_fps} FPS", f"{rep.mean_latency_ms} ms/frame")
        d1, d2 = st.columns(2)
        d1.download_button("Download detections.geojson", Path(mission["geojson_path"]).read_text(), "detections.geojson")
        d2.download_button("Download detections.csv", Path(mission["csv_path"]).read_text(), "detections.csv")

    with tab2:
        m = folium.Map(location=[13.0215, 80.2215], zoom_start=15, tiles="CartoDB dark_matter")
        folium.GeoJson(mission["hazards_gdf"], style_function=lambda _: {"color": "#ef4444", "fillOpacity": 0.35}).add_to(m)
        for _, r in mission["roads_gdf"].iterrows():
            pts = [(lat, lon) for lon, lat in r.geometry.coords]
            color = "#10b981" if r["status"] == "passable" else "#ef4444"
            folium.PolyLine(pts, color=color, weight=4, tooltip=f"{r['name']} ({r['status']})").add_to(m)
        for _, d in mission["pred_gdf"].iterrows():
            folium.CircleMarker([d["latitude"], d["longitude"]], radius=6, color="#06b6d4", tooltip=d["detection_id"]).add_to(m)
        st_folium(m, width=1200, height=520)

    with tab3:
        acc = mission["accuracy"]
        k1, k2, k3, k4 = st.columns(4)
        k1.metric("Mean Positional Error", f"{acc['mean_positional_error_m']} m", "PASS <= 10.0m" if acc["compliant"] else "FAIL")
        k2.metric("Median Error", f"{acc['median_error_m']} m")
        k3.metric("Max Error", f"{acc['max_error_m']} m")
        k4.metric("RMSE", f"{acc['rmse_m']} m")
        fig = px.bar(x=mission["pred_gdf"]["detection_id"], y=acc["per_detection_errors_m"], labels={"x": "Detection", "y": "Error (m)"})
        st.plotly_chart(fig, use_container_width=True)

    with tab4:
        st.subheader("5-Agent Reasoning Trace")
        for step in mission["agent_state"]["trace_log"]:
            st.info(f"**{step['agent']}**: {step['summary']}")
        st.subheader("Priority Ranking & Dispatch Manifest")
        st.dataframe(pd.DataFrame(mission["agent_state"]["dispatch_manifest"]), use_container_width=True)
