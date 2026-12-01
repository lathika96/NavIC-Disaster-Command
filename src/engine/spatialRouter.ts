import { haversineDistanceM } from './georefEngine.ts';
import type {
  AccessibleRoute,
  EmergencyDepot,
  Facility,
  FloodPolygon,
  PopulationCell,
  RoadNode,
  RoadSegment,
} from './types.ts';

type LonLat = [number, number];

function pointInPolygon(point: LonLat, polygon: LonLat[]): boolean {
  const [px, py] = point;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function ccw(a: LonLat, b: LonLat, c: LonLat): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function onSegment(a: LonLat, b: LonLat, c: LonLat): boolean {
  return (
    b[0] <= Math.max(a[0], c[0]) + 1e-10 &&
    b[0] >= Math.min(a[0], c[0]) - 1e-10 &&
    b[1] <= Math.max(a[1], c[1]) + 1e-10 &&
    b[1] >= Math.min(a[1], c[1]) - 1e-10
  );
}

function segmentsIntersect(a1: LonLat, a2: LonLat, b1: LonLat, b2: LonLat): boolean {
  const d1 = ccw(b1, b2, a1);
  const d2 = ccw(b1, b2, a2);
  const d3 = ccw(a1, a2, b1);
  const d4 = ccw(a1, a2, b2);

  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  if (d1 === 0 && onSegment(b1, a1, b2)) return true;
  if (d2 === 0 && onSegment(b1, a2, b2)) return true;
  if (d3 === 0 && onSegment(a1, b1, a2)) return true;
  if (d4 === 0 && onSegment(a1, b2, a2)) return true;
  return false;
}

/**
 * Checks whether a polyline road segment intersects or lies inside a hazard polygon.
 */
function roadIntersectsPolygon(roadCoords: LonLat[], polyCoords: LonLat[]): boolean {
  for (let i = 0; i < roadCoords.length - 1; i++) {
    const rA = roadCoords[i];
    const rB = roadCoords[i + 1];
    const rMid: LonLat = [(rA[0] + rB[0]) / 2, (rA[1] + rB[1]) / 2];

    if (
      pointInPolygon(rA, polyCoords) ||
      pointInPolygon(rB, polyCoords) ||
      pointInPolygon(rMid, polyCoords)
    ) {
      return true;
    }

    for (let j = 0; j < polyCoords.length - 1; j++) {
      if (segmentsIntersect(rA, rB, polyCoords[j], polyCoords[j + 1])) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Overlays disaster flood/collapse polygons onto the road network and automatically
 * flags intersecting road segments and bridges as impassable.
 */
export function assessRoadPassability(
  roadSegments: RoadSegment[],
  hazards: FloodPolygon[]
): RoadSegment[] {
  return roadSegments.map((seg) => {
    for (const hz of hazards) {
      if (roadIntersectsPolygon(seg.coords, hz.coordinates)) {
        return {
          ...seg,
          status:
            hz.hazard_type === 'structural_collapse' || hz.hazard_type === 'debris_field'
              ? 'collapsed_blocked'
              : 'flooded_blocked',
          blocked_by_hazard_id: hz.id,
        };
      }
    }
    return {
      ...seg,
      status: 'passable',
      blocked_by_hazard_id: undefined,
    };
  });
}

/**
 * Runs weighted Dijkstra shortest-path search between two road nodes over passable edges.
 */
export function computeShortestAccessibleRoute(
  startNodeId: string,
  targetNodeId: string,
  roadNodes: RoadNode[],
  roadSegments: RoadSegment[],
  depot: EmergencyDepot,
  sector: PopulationCell
): AccessibleRoute {
  const nodeMap = new Map(roadNodes.map((n) => [n.id, n]));
  const adj = new Map<string, Array<{ to: string; weight: number; seg: RoadSegment }>>();

  for (const n of roadNodes) {
    adj.set(n.id, []);
  }

  const blockedIds = roadSegments
    .filter((s) => s.status !== 'passable')
    .map((s) => s.id);

  for (const seg of roadSegments) {
    if (seg.status !== 'passable') continue;
    adj.get(seg.from)?.push({ to: seg.to, weight: seg.length_m, seg });
    adj.get(seg.to)?.push({ to: seg.from, weight: seg.length_m, seg });
  }

  const dist = new Map<string, number>();
  const prevNode = new Map<string, string | null>();
  const prevSeg = new Map<string, RoadSegment | null>();
  const visited = new Set<string>();

  for (const n of roadNodes) {
    dist.set(n.id, Infinity);
    prevNode.set(n.id, null);
    prevSeg.set(n.id, null);
  }
  dist.set(startNodeId, 0);

  while (true) {
    let u: string | null = null;
    let bestD = Infinity;
    for (const [id, d] of dist.entries()) {
      if (!visited.has(id) && d < bestD) {
        bestD = d;
        u = id;
      }
    }

    if (u === null || u === targetNodeId || bestD === Infinity) break;
    visited.add(u);

    for (const edge of adj.get(u) ?? []) {
      if (visited.has(edge.to)) continue;
      const alt = bestD + edge.weight;
      if (alt < (dist.get(edge.to) ?? Infinity)) {
        dist.set(edge.to, alt);
        prevNode.set(edge.to, u);
        prevSeg.set(edge.to, edge.seg);
      }
    }
  }

  const totalDist = dist.get(targetNodeId) ?? Infinity;
  if (!Number.isFinite(totalDist)) {
    // Sector is isolated by road network cutoffs: compute nearest reachable staging node
    return {
      route_id: `RTE-${depot.id}-${sector.sector_id}`,
      from_depot_id: depot.id,
      from_depot_name: depot.name,
      to_sector_id: sector.sector_id,
      to_sector_name: sector.sector_name,
      reachable: false,
      total_distance_m: 0,
      eta_minutes: 0,
      road_segment_ids: [],
      path_coords: [],
      avoided_blocked_segments: blockedIds,
    };
  }

  const nodeChain: string[] = [];
  const segIds: string[] = [];
  let curr: string | null = targetNodeId;
  while (curr) {
    nodeChain.unshift(curr);
    const seg = prevSeg.get(curr);
    if (seg) segIds.unshift(seg.id);
    curr = prevNode.get(curr) ?? null;
  }

  const pathCoords: [number, number][] = nodeChain
    .map((nid) => nodeMap.get(nid))
    .filter((n): n is RoadNode => Boolean(n))
    .map((n) => [n.lon, n.lat]);

  // Emergency vehicle convoy average speed in disaster zone: ~24 km/h (400 m/min) + 2 min mobilization
  const etaMinutes = Number((totalDist / 400 + 2.0).toFixed(1));

  return {
    route_id: `RTE-${depot.id}-${sector.sector_id}`,
    from_depot_id: depot.id,
    from_depot_name: depot.name,
    to_sector_id: sector.sector_id,
    to_sector_name: sector.sector_name,
    reachable: true,
    total_distance_m: Math.round(totalDist),
    eta_minutes: etaMinutes,
    road_segment_ids: segIds,
    path_coords: pathCoords,
    avoided_blocked_segments: blockedIds,
  };
}

/**
 * Computes best accessible route to each sector across all available depots,
 * as well as nearest hospital and shelter distances.
 */
export function planAllAccessibleRoutes(
  depots: EmergencyDepot[],
  sectors: PopulationCell[],
  roadNodes: RoadNode[],
  roadSegments: RoadSegment[],
  facilities: Facility[]
): {
  routes: AccessibleRoute[];
  sectorProximity: Map<
    string,
    {
      nearestHospital: Facility;
      hospitalDistM: number;
      nearestShelter: Facility;
      shelterDistM: number;
      floodedLinks: number;
      isolated: boolean;
    }
  >;
} {
  const routes: AccessibleRoute[] = [];
  const sectorProximity = new Map<
    string,
    {
      nearestHospital: Facility;
      hospitalDistM: number;
      nearestShelter: Facility;
      shelterDistM: number;
      floodedLinks: number;
      isolated: boolean;
    }
  >();

  const hospitals = facilities.filter((f) => f.type === 'hospital');
  const shelters = facilities.filter((f) => f.type === 'shelter');

  for (const sector of sectors) {
    let bestRoute: AccessibleRoute | null = null;
    for (const depot of depots) {
      const candidate = computeShortestAccessibleRoute(
        depot.node_id,
        sector.node_id,
        roadNodes,
        roadSegments,
        depot,
        sector
      );
      if (
        candidate.reachable &&
        (!bestRoute || !bestRoute.reachable || candidate.total_distance_m < bestRoute.total_distance_m)
      ) {
        bestRoute = candidate;
      } else if (!bestRoute) {
        bestRoute = candidate;
      }
    }

    if (bestRoute) routes.push(bestRoute);

    // Find nearest hospital & shelter
    let nearestHospital = hospitals[0];
    let hospitalDistM = Infinity;
    for (const h of hospitals) {
      const d = haversineDistanceM(sector.center_lat, sector.center_lon, h.lat, h.lon);
      if (d < hospitalDistM) {
        hospitalDistM = d;
        nearestHospital = h;
      }
    }

    let nearestShelter = shelters[0];
    let shelterDistM = Infinity;
    for (const s of shelters) {
      const d = haversineDistanceM(sector.center_lat, sector.center_lon, s.lat, s.lon);
      if (d < shelterDistM) {
        shelterDistM = d;
        nearestShelter = s;
      }
    }

    const incidentEdges = roadSegments.filter(
      (r) => r.from === sector.node_id || r.to === sector.node_id
    );
    const floodedLinks = incidentEdges.filter((r) => r.status !== 'passable').length;
    const isolated =
      !bestRoute?.reachable ||
      (incidentEdges.length > 0 && floodedLinks >= Math.max(2, incidentEdges.length - 1));

    sectorProximity.set(sector.sector_id, {
      nearestHospital,
      hospitalDistM: Math.round(hospitalDistM),
      nearestShelter,
      shelterDistM: Math.round(shelterDistM),
      floodedLinks,
      isolated,
    });
  }

  return { routes, sectorProximity };
}
