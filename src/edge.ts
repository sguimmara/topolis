import SpatialError from "./SpatialError";
import {
  isSimple,
  relate,
  equals,
  azimuth,
  split,
  distance,
  intersects,
} from "./utils";
import {
  insertNode,
  insertEdge,
  deleteEdge,
  insertFace,
  updateFaceTree,
  deleteFace,
  trigger,
} from "./topo";
import { addFaceSplit, Face, makeFace } from "./face";
import type { Node } from "./node";
import Coordinate from "./coordinate";
import Bounds from "./bounds";
import { InternalTopology } from "./topo";

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function debug(_msg: string): void {
  // TODO
}

export interface Edge extends Bounds {
  /** Edge unique ID */
  id: number;
  start: Node;
  end: Node;
  /** The line string that makes up the edge. Note that the first and last coordinates of the string must match {@link Edge.start} and {@link Edge.end} nodes coordinates. */
  coordinates: Coordinate[];

  nextLeft: Edge;
  nextRight: Edge;
  leftFace: Face;
  rightFace: Face;

  nextLeftDir: boolean;
  nextRightDir: boolean;
}

/**
 * @private
 */
export function makeEdge(id: number): Edge {
  return { id } as Edge;
}

/**
 * @private
 */
export function sid(e: Edge, d: boolean): number {
  return d ? e.id : -e.id;
}

/**
 * @private
 */
export function e2s(e: Edge): string {
  const nl = sid(e.nextLeft, e.nextLeftDir);
  const nr = sid(e.nextRight, e.nextRightDir);
  return `${e.id}|${e.start.id}|${e.end.id}|${nl}|${nr}|${e.leftFace.id}|${e.rightFace.id}`;
}

export function getEdgeByPoint(
  topo: InternalTopology,
  c: Coordinate,
  tol: number,
): Edge[] {
  const result = topo.edgesTree.search({
    minX: c[0] - tol,
    minY: c[1] - tol,
    maxX: c[0] + tol,
    maxY: c[1] + tol,
  });

  const candidates = result.filter((e) => distance(c, e.coordinates) <= tol);

  // TODO: throw exception on more than one candidate?

  return candidates;
}

export function getEdgesByLine(
  topo: InternalTopology,
  cs: Coordinate[],
): Edge[] {
  const xs = cs.map((c) => c[0]);
  const ys = cs.map((c) => c[1]);

  const bounds = {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };

  const edges = topo.edgesTree
    .search(bounds)
    .filter((e) => intersects(cs, e.coordinates));

  return edges;
}

/**
 * Adds an isolated edge defined by a linestring to a topology
 * connecting two existing isolated nodes anode and another node and
 * returns the edge id of the new edge.
 */
export function addIsoEdge(
  topo: InternalTopology,
  start: Node,
  end: Node,
  coordinates: Coordinate[],
): Edge {
  const xs = coordinates.map((c) => c[0]);
  const ys = coordinates.map((c) => c[1]);

  if (start === end) {
    throw new SpatialError(
      "start and end node cannot be the same as it would not construct an isolated edge",
    );
  }

  if (!start.face || !end.face) {
    throw new SpatialError("not isolated node");
  }

  if (start.face !== end.face) {
    throw new SpatialError("nodes in different faces");
  }

  if (!equals(start.coordinate, coordinates[0])) {
    throw new SpatialError("start node not geometry start point");
  }

  if (!equals(end.coordinate, coordinates[coordinates.length - 1])) {
    throw new SpatialError("end node not geometry end point");
  }

  if (!isSimple(coordinates)) {
    throw new SpatialError("curve not simple");
  }

  // @ts-expect-error partial definition
  const edge: Edge = {
    id: topo.edgesSeq,
    start,
    end,
    coordinates,
    nextLeft: makeEdge(0),
    nextRight: makeEdge(0),
    leftFace: makeFace(-1),
    rightFace: makeFace(-1),
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };

  checkEdgeCrossing(topo, edge);

  edge.leftFace = end.face;
  edge.nextLeft = edge;
  edge.nextLeftDir = false;
  edge.nextRight = edge;
  edge.nextRightDir = true;

  delete start.face;
  delete end.face;

  insertEdge(topo, edge);
  trigger(topo, "addedge", edge);

  return edge;
}

function checkEdgeCrossing(topo: InternalTopology, edge: Edge) {
  const check = (e1: Edge, e2: Edge) => {
    if (e1 === e2) {
      return;
    }
    const im = relate(e1.coordinates, e2.coordinates);
    if (im.matches("1FFF*FFF2")) {
      throw new SpatialError("coincident edge " + e1.id);
    }
    if (im.matches("1********")) {
      throw new SpatialError("geometry intersects edge " + e1.id);
    }
    if (im.matches("T********")) {
      throw new SpatialError("geometry crosses edge " + e1.id);
    }
  };
  topo.edgesTree.search(edge).forEach((e) => check(e, edge));
}

function getEdgeByNode(topo: InternalTopology, node: Node | Node[]) {
  if ("length" in node) {
    return topo.edges.filter(
      (e) => node.some((n) => n === e.start) || node.some((n) => n === e.end),
    );
  } else {
    return topo.edges.filter((e) => e.start === node || e.end === node);
  }
}

function findAdjacentEdges(
  topo: InternalTopology,
  node: Node,
  data: Span,
  other?: Span,
  edge?: Edge,
) {
  data.nextCW = data.nextCCW = makeEdge(0);
  data.cwFace = data.ccwFace = makeFace(-1);

  let minaz: number;
  let maxaz: number;
  let azdif: number;

  if (other) {
    azdif = other.az - data.az;
    if (azdif < 0) azdif += 2 * Math.PI;
    minaz = maxaz = azdif;
    debug(
      `Other edge end has cwFace=${other.cwFace.id} and ccwFace=${other.ccwFace.id}`,
    );
  } else {
    minaz = maxaz = -1;
  }

  debug(
    `Looking for edges incident to node ${node.id} and adjacent to azimuth ${data.az}`,
  );

  const edges = getEdgeByNode(topo, node);

  debug(
    `getEdgeByNode returned ${edges.length} edges, minaz=${minaz}, maxaz=${maxaz}`,
  );

  edges.forEach((e) => {
    if (e === edge) {
      return;
    }

    if (e.coordinates.length < 2) {
      throw new Error(
        `corrupted topo: edge ${e.id} does not have two distinct points`,
      );
    }

    if (e.start === node) {
      const p1 = e.coordinates[0];
      const p2 = e.coordinates[1];
      debug(
        `edge ${e.id} starts on node ${node.id}, edgeend is ${p1[0]},${p1[1]}-${p2[0]},${p2[1]}`,
      );
      const az = azimuth(p1, p2);
      azdif = az - data.az;
      debug(`azimuth of edge ${e.id}: ${az} (diff: ${azdif})`);
      if (azdif < 0) azdif += 2 * Math.PI;
      if (minaz === -1) {
        minaz = maxaz = azdif;
        data.nextCW = data.nextCCW = e;
        data.nextCWDir = data.nextCCWDir = true;
        data.cwFace = e.leftFace;
        data.ccwFace = e.rightFace;
        debug(
          `new nextCW and nextCCW edge is ${e.id}, outgoing, with face_left ${e.leftFace.id} and face_right ${e.rightFace.id} (face_right is new ccwFace, face_left is new cwFace)`,
        );
      } else {
        if (azdif < minaz) {
          data.nextCW = e;
          data.nextCWDir = true;
          data.cwFace = e.leftFace;
          debug(
            `new nextCW edge is ${e.id}, outgoing, with face_left ${e.leftFace.id} and face_right ${e.rightFace.id} (previous had minaz=${minaz}, face_left is new cwFace)`,
          );
          minaz = azdif;
        } else if (azdif > maxaz) {
          data.nextCCW = e;
          data.nextCCWDir = true;
          data.ccwFace = e.rightFace;
          debug(
            `new nextCCW edge is ${e.id}, outgoing, with face_left ${e.leftFace.id} and face_right ${e.rightFace.id} (previous had maxaz=${maxaz}, face_right is new ccwFace)`,
          );
          maxaz = azdif;
        }
      }
    }

    if (e.end === node) {
      const p1 = e.coordinates[e.coordinates.length - 1];
      const p2 = e.coordinates[e.coordinates.length - 2];
      debug(
        `edge ${e.id} ends on node ${node.id}, edgeend is ${p1[0]},${p1[1]}-${p2[0]},${p2[1]}`,
      );
      const az = azimuth(p1, p2);
      azdif = az - data.az;
      debug(`azimuth of edge ${e.id}: ${az} (diff: ${azdif})`);
      if (azdif < 0) azdif += 2 * Math.PI;
      if (minaz === -1) {
        minaz = maxaz = azdif;
        data.nextCW = data.nextCCW = e;
        data.nextCWDir = data.nextCCWDir = false;
        data.cwFace = e.rightFace;
        data.ccwFace = e.leftFace;
        debug(
          `new nextCW and nextCCW edge is ${e.id}, incoming, with face_left ${e.leftFace.id} and face_right ${e.rightFace.id} (face_right is new cwFace, face_left is new ccwFace)`,
        );
      } else {
        if (azdif < minaz) {
          data.nextCW = e;
          data.nextCWDir = false;
          data.cwFace = e.rightFace;
          debug(
            `new nextCW edge is ${e.id}, incoming, with face_left ${e.leftFace.id} and face_right ${e.rightFace.id} (previous had minaz=${minaz}, face_right is new cwFace)`,
          );
          minaz = azdif;
        } else if (azdif > maxaz) {
          data.nextCCW = e;
          data.nextCCWDir = false;
          data.ccwFace = e.leftFace;
          debug(
            `new nextCCW edge is ${e.id}, outgoing, from start point, with face_left ${e.leftFace.id} and face_right ${e.rightFace.id} (previous had maxaz=${maxaz}, face_left is new ccwFace)`,
          );
          maxaz = azdif;
        }
      }
    }
  });

  debug(
    `edges adjacent to azimuth ${data.az} (incident to node ${node.id}): CW:${sid(data.nextCW, data.nextCWDir)}(${minaz}) CCW:${sid(data.nextCCW, data.nextCCWDir)}(${maxaz})`,
  );

  if (!edge && edges.length > 0 && data.cwFace !== data.ccwFace) {
    if (data.cwFace.id !== -1 && data.ccwFace.id !== -1) {
      throw new Error(
        `Corrupted topo: adjacent edges ${sid(data.nextCW, data.nextCWDir)} and ${sid(data.nextCCW, data.nextCCWDir)} bind different face (${data.cwFace.id} and ${data.ccwFace.id})`,
      );
    }
  }

  return edges;
}

type Span = {
  nextCCW: Edge;
  nextCWDir: boolean;
  nextCCWDir: boolean;
  wasIsolated: boolean;
  nextCW: Edge;
  cwFace: Face;
  ccwFace: Face;
  /** Azimuth. */
  az: number;
};

function addEdge(
  topo: InternalTopology,
  start: Node,
  end: Node,
  coordinates: Coordinate[],
  modFace: boolean,
) {
  debug("addEdge called");

  if (!isSimple(coordinates)) {
    throw new SpatialError("curve not simple");
  }

  const xs = coordinates.map((c) => c[0]);
  const ys = coordinates.map((c) => c[1]);

  // @ts-expect-error partial definition
  const edge: Edge = {
    id: topo.edgesSeq,
    start,
    end,
    coordinates,
    nextLeft: makeEdge(0),
    nextRight: makeEdge(0),
    leftFace: makeFace(-1),
    rightFace: makeFace(-1),
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };

  // TODO: remove repeated points
  // TODO: check that we haave at least two points left

  const nodes = start !== end ? [start, end] : [start];

  nodes.forEach((node) => {
    if (node.face) {
      if (edge.leftFace.id === -1) {
        edge.leftFace = edge.rightFace = node.face;
      } else if (edge.leftFace !== node.face) {
        throw new SpatialError(
          `geometry crosses an edge (endnodes in faces ${edge.leftFace.id} and ${node.face.id})`,
        );
      }
    }
  });

  if (!equals(start.coordinate, coordinates[0])) {
    throw new SpatialError("start node not geometry start point");
  }

  if (!equals(end.coordinate, coordinates[coordinates.length - 1])) {
    throw new SpatialError("end node not geometry end point");
  }

  checkEdgeCrossing(topo, edge);

  // @ts-expect-error partial definition
  const span: Span = {
    cwFace: makeFace(-1),
    ccwFace: makeFace(-1),
    az: azimuth(coordinates[0], coordinates[1]),
  };

  // @ts-expect-error partial definition
  const epan: Span = {
    cwFace: makeFace(-1),
    ccwFace: makeFace(-1),
    az: azimuth(
      coordinates[coordinates.length - 1],
      coordinates[coordinates.length - 2],
    ),
  };

  const isClosed = start === end;
  const foundStart = findAdjacentEdges(
    topo,
    start,
    span,
    isClosed ? epan : undefined,
  );

  let prevLeft;
  let prevLeftDir;

  if (foundStart.length > 0) {
    span.wasIsolated = false;
    if (span.nextCW.id) {
      edge.nextRight = span.nextCW;
      edge.nextRightDir = span.nextCWDir;
    } else {
      edge.nextRight = edge;
      edge.nextRightDir = false;
    }
    if (span.nextCCW.id) {
      prevLeft = span.nextCCW;
      prevLeftDir = !span.nextCCWDir;
    } else {
      prevLeft = edge;
      prevLeftDir = true;
    }
    debug(
      `New edge ${edge.id} is connected on start node, next_right is ${sid(edge.nextRight, edge.nextRightDir)}, prev_left is ${sid(prevLeft, prevLeftDir)}`,
    );
    if (edge.rightFace.id === -1) {
      edge.rightFace = span.cwFace;
    }
    if (edge.leftFace.id === -1) {
      edge.leftFace = span.ccwFace;
    }
  } else {
    span.wasIsolated = true;
    edge.nextRight = edge;
    edge.nextRightDir = !isClosed;
    prevLeft = edge;
    prevLeftDir = isClosed;
    debug(
      `New edge ${edge.id} is isolated on start node, next_right is ${sid(edge.nextRight, edge.nextRightDir)}, prev_left is ${sid(prevLeft, prevLeftDir)}`,
    );
  }

  const foundEnd = findAdjacentEdges(
    topo,
    end,
    epan,
    isClosed ? span : undefined,
  );

  let prevRight: Edge;
  let prevRightDir: boolean;

  if (foundEnd.length > 0) {
    epan.wasIsolated = false;
    if (epan.nextCW.id) {
      edge.nextLeft = epan.nextCW;
      edge.nextLeftDir = epan.nextCWDir;
    } else {
      edge.nextLeft = edge;
      edge.nextLeftDir = true;
    }
    if (epan.nextCCW.id) {
      prevRight = epan.nextCCW;
      prevRightDir = !epan.nextCCWDir;
    } else {
      prevRight = edge;
      prevRightDir = false;
    }
    debug(
      `New edge ${edge.id} is connected on end node, next_left is ${sid(edge.nextLeft, edge.nextLeftDir)}, prev_right is ${sid(prevRight, prevRightDir)}`,
    );
    if (edge.rightFace.id === -1) {
      edge.rightFace = span.ccwFace;
    } else if (edge.rightFace !== epan.ccwFace) {
      throw new Error(
        `Side-location conflict: new edge starts in face ${edge.rightFace.id} and ends in face ${epan.ccwFace.id}`,
      );
    }
    if (edge.leftFace.id === -1) {
      edge.leftFace = span.cwFace;
    } else if (edge.leftFace !== epan.cwFace) {
      throw new Error(
        `Side-location conflict: new edge starts in face ${edge.leftFace.id} and ends in face ${epan.cwFace.id}`,
      );
    }
  } else {
    epan.wasIsolated = true;
    edge.nextLeft = edge;
    edge.nextLeftDir = isClosed;
    prevRight = edge;
    prevRightDir = !isClosed;
    debug(
      `New edge ${edge.id} is isolated on end node, next_left is ${sid(edge.nextLeft, edge.nextLeftDir)}, prev_right is ${sid(prevRight, prevRightDir)}`,
    );
  }

  if (edge.leftFace !== edge.rightFace) {
    throw new Error(
      `Left(${edge.leftFace.id})/right(${edge.rightFace.id}) faces mismatch: invalid topology ?`,
    );
  } else if (edge.leftFace.id === -1) {
    throw new Error(
      "Could not derive edge face from linked primitives: invalid topo ?",
    );
  }

  insertEdge(topo, edge);

  if (prevLeft !== edge) {
    if (prevLeftDir) {
      prevLeft.nextLeft = edge;
      prevLeft.nextLeftDir = true;
    } else {
      prevLeft.nextRight = edge;
      prevLeft.nextRightDir = true;
    }
  }

  if (prevRight !== edge) {
    if (prevRightDir) {
      prevRight.nextLeft = edge;
      prevRight.nextLeftDir = false;
    } else {
      prevRight.nextRight = edge;
      prevRight.nextRightDir = false;
    }
  }

  if (span.wasIsolated) {
    delete start.face;
  }
  if (epan.wasIsolated) {
    delete end.face;
  }

  if (!isClosed && (epan.wasIsolated || span.wasIsolated)) {
    trigger(topo, "addedge", edge);
    return edge;
  }

  const oldFace = edge.leftFace;

  let newface1;

  if (!modFace) {
    newface1 = addFaceSplit(topo, edge, false, edge.leftFace, false);
    if (newface1 === 0) {
      debug("New edge does not split any face");
      trigger(topo, "addedge", edge);
      return edge;
    }
  }

  let newface = addFaceSplit(topo, edge, true, edge.leftFace, false);

  if (modFace) {
    if (typeof newface === "number" && newface === 0) {
      debug("New edge does not split any face");
      trigger(topo, "addedge", edge);
      return edge;
    }

    if (typeof newface === "number" && newface < 0) {
      newface = addFaceSplit(topo, edge, false, edge.leftFace, false);
      if (typeof newface === "number" && newface < 0) {
        trigger(topo, "addedge", edge);
        return edge;
      }
    } else {
      addFaceSplit(topo, edge, false, edge.leftFace, true);
    }
  }

  trigger(topo, "addedge", edge);

  if (oldFace !== topo.universe && !modFace) {
    deleteFace(topo, oldFace);
    trigger(topo, "removeface", oldFace);
  }

  return edge;
}

/**
 * Add a new edge and, if in doing so it splits a face, delete the
 * original face and replace it with two new faces.
 */
export function addEdgeNewFaces(
  topo: InternalTopology,
  start: Node,
  end: Node,
  coordinates: Coordinate[],
): Edge {
  return addEdge(topo, start, end, coordinates, false);
}

/**
 * Add a new edge and, if in doing so it splits a face, modify the
 * original face and add a new face.
 */
export function addEdgeModFace(
  topo: InternalTopology,
  start: Node,
  end: Node,
  coordinates: Coordinate[],
): Edge {
  return addEdge(topo, start, end, coordinates, true);
}

type UpdEdgeLeft = {
  edge: Edge;
  nextLeft: Edge;
  nextLeftDir: boolean;
};

type UpdEdgeRight = {
  edge: Edge;
  nextRight: Edge;
  nextRightDir: boolean;
};

function remEdge(topo: InternalTopology, edge: Edge, modFace: boolean) {
  debug("Updating next_{right,left}_face of ring edges...");

  const { universe, edges, nodes, facesTree } = topo;

  const oldLeftFace = edge.leftFace;
  const oldRightFace = edge.rightFace;

  const edgeNodes = [];
  edgeNodes.push(edge.start);
  if (edge.end !== edge.start) {
    edgeNodes.push(edge.end);
  }
  const updEdge = getEdgeByNode(topo, edgeNodes);
  const updEdgeLeft: UpdEdgeLeft[] = [];
  const updEdgeRight: UpdEdgeRight[] = [];
  let fnodeEdges = 0;
  let lnodeEdges = 0;

  updEdge.forEach((e) => {
    if (e === edge) return;
    if (e.start === edge.start || e.end === edge.start) fnodeEdges++;
    if (e.start === edge.end || e.end === edge.end) lnodeEdges++;
    if (e.nextLeft === edge && !e.nextLeftDir) {
      updEdgeLeft.push({
        edge: e,
        nextLeft:
          edge.nextLeft !== edge || !edge.nextLeftDir
            ? edge.nextLeft
            : edge.nextRight,
        nextLeftDir:
          edge.nextLeft !== edge || !edge.nextLeftDir
            ? edge.nextLeftDir
            : edge.nextRightDir,
      });
    } else if (e.nextLeft === edge && e.nextLeftDir) {
      updEdgeLeft.push({
        edge: e,
        nextLeft:
          edge.nextRight !== edge || edge.nextRightDir
            ? edge.nextRight
            : edge.nextLeft,
        nextLeftDir:
          edge.nextRight !== edge || edge.nextRightDir
            ? edge.nextRightDir
            : edge.nextLeftDir,
      });
    }

    if (e.nextRight === edge && !e.nextRightDir) {
      updEdgeRight.push({
        edge: e,
        nextRight:
          edge.nextLeft !== edge || !edge.nextLeftDir
            ? edge.nextLeft
            : edge.nextRight,
        nextRightDir:
          edge.nextLeft !== edge || !edge.nextLeftDir
            ? edge.nextLeftDir
            : edge.nextRightDir,
      });
    } else if (e.nextRight === edge && e.nextRightDir) {
      updEdgeRight.push({
        edge: e,
        nextRight:
          edge.nextRight !== edge || edge.nextRightDir
            ? edge.nextRight
            : edge.nextLeft,
        nextRightDir:
          edge.nextRight !== edge || edge.nextRightDir
            ? edge.nextRightDir
            : edge.nextLeftDir,
      });
    }
  });

  updEdgeLeft.forEach((ue) => {
    ue.edge.nextLeft = ue.nextLeft;
    ue.edge.nextLeftDir = ue.nextLeftDir;
  });

  updEdgeRight.forEach((ue) => {
    ue.edge.nextRight = ue.nextRight;
    ue.edge.nextRightDir = ue.nextRightDir;
  });

  let floodface: Face;
  let newface: Face = makeFace(-1);

  if (oldLeftFace === oldRightFace) {
    floodface = oldRightFace;
  } else {
    if (oldLeftFace === universe || oldRightFace === universe) {
      floodface = universe;
      debug("floodface is universe");
    } else {
      floodface = oldRightFace;
      debug("floodface is " + floodface.id);
      // TODO: merge bboxes
      if (modFace) {
        newface = floodface;
      } else {
        insertFace(topo, newface);
        floodface = newface;
      }
    }

    if (oldLeftFace !== floodface) {
      debug(
        `Updating edges leftFace to ${floodface.id} where it was ${oldLeftFace.id}`,
      );
      edges
        .filter((e) => e.leftFace === oldLeftFace)
        .forEach((e) => (e.leftFace = floodface));
      edges
        .filter((e) => e.rightFace === oldLeftFace)
        .forEach((e) => (e.rightFace = floodface));
      nodes
        .filter((n) => n.face === oldLeftFace)
        .forEach((n) => (n.face = floodface));
    }

    if (oldRightFace !== floodface) {
      debug(
        `Updating edges rightFace to ${floodface.id} where it was ${oldRightFace.id}`,
      );
      edges
        .filter((e) => e.leftFace === oldRightFace)
        .forEach((e) => (e.leftFace = floodface));
      edges
        .filter((e) => e.rightFace === oldRightFace)
        .forEach((e) => (e.rightFace = floodface));
      nodes
        .filter((n) => n.face === oldRightFace)
        .forEach((n) => (n.face = floodface));
    }
  }

  deleteEdge(topo, edge);

  if (!fnodeEdges) edge.start.face = floodface;

  if (edge.end !== edge.start && !lnodeEdges) edge.end.face = floodface;

  const deletedFaces = [];
  if (oldLeftFace !== oldRightFace) {
    if (oldRightFace !== floodface) deletedFaces.push(oldRightFace);
    if (oldLeftFace !== floodface) deletedFaces.push(oldLeftFace);
  }

  newface = modFace ? floodface : newface;

  deletedFaces.forEach((f) => {
    deleteFace(topo, f);
    trigger(topo, "removeface", f);
  });

  trigger(topo, "removeedge", edge);
  if (newface.id !== -1) {
    facesTree.remove(newface);
    updateFaceTree(topo, newface);
  }
  trigger(topo, "addface", newface);

  return modFace ? floodface : newface;
}

export function remEdgeNewFace(topo: InternalTopology, edge: Edge): Face {
  return remEdge(topo, edge, false);
}

export function remEdgeModFace(topo: InternalTopology, edge: Edge): Face {
  return remEdge(topo, edge, true);
}

export function modEdgeSplit(
  topo: InternalTopology,
  edge: Edge,
  coordinate: Coordinate,
): Node {
  const { edges, edgesTree } = topo;

  const parts = split(edge.coordinates, coordinate);

  const splitCoordinate = parts[0][parts[0].length - 1];

  // @ts-expect-error partial definition
  const node: Node = {
    coordinate: splitCoordinate,
  };

  insertNode(topo, node);

  // @ts-expect-error partial definition
  const newedge1: Edge = {
    start: node,
    end: edge.end,
    leftFace: edge.leftFace,
    rightFace: edge.rightFace,
    minX: 0,
    maxX: 0,
    minY: 0,
    maxY: 0,
    coordinates: [],
  };
  newedge1.nextLeft =
    edge.nextLeft === edge && !edge.nextLeftDir ? newedge1 : edge.nextLeft;
  newedge1.nextLeftDir =
    edge.nextLeft === edge && !edge.nextLeftDir ? false : edge.nextLeftDir;
  newedge1.nextRight = edge;
  newedge1.nextRightDir = false;
  newedge1.coordinates = parts[1];

  insertEdge(topo, newedge1);

  const oldEnd = edge.end;

  edge.coordinates = parts[0];
  edge.nextLeft = newedge1;
  edge.nextLeftDir = true;
  edge.end = node;
  edgesTree.remove(edge);
  const xs = edge.coordinates.map((c) => c[0]);
  const ys = edge.coordinates.map((c) => c[1]);
  edge.minX = Math.min(...xs);
  edge.minY = Math.min(...ys);
  edge.maxX = Math.max(...xs);
  edge.maxY = Math.max(...ys);
  edgesTree.insert(edge);

  edges
    .filter(
      (e) =>
        e.nextRight === edge &&
        !e.nextRightDir &&
        e.start === oldEnd &&
        e !== newedge1,
    )
    .forEach((e) => {
      e.nextRight = newedge1;
      e.nextRightDir = false;
    });

  edges
    .filter(
      (e) =>
        e.nextLeft === edge &&
        !e.nextLeftDir &&
        e.end === oldEnd &&
        e !== newedge1,
    )
    .forEach((e) => {
      e.nextLeft = newedge1;
      e.nextLeftDir = false;
    });

  trigger(topo, "addnode", node);
  trigger(topo, "addedge", newedge1);
  trigger(topo, "modedge", edge);

  return node;
}
