import { signedArea, pointInPoly, polygonize } from "./utils";
import { insertFace, updateFaceTree, trigger, InternalTopology } from "./topo";
import { sid } from "./edge";
import Coordinate from "./coordinate";
import Bounds from "./bounds";
import { Topology } from "./topo";
import { Edge } from "./edge";

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function debug(_msg: string): void {
  // TODO
}

export interface Face extends Bounds {
  /** Face unique ID */
  id: number;
}

export type Universe = Face & {
  id: 0;
};

/** @private */
export function makeFace(id: number): Face {
  return { id } as Face;
}

function getNodeByFace(topo: Topology, face: Face) {
  // TODO: only within face mbr
  return topo.nodes.filter((n) => n.face === face);
}

export function getFaceByPoint(
  topo: InternalTopology,
  c: Coordinate,
  tolerance: number,
) {
  const result = topo.facesTree.search({
    minX: c[0] - tolerance,
    minY: c[1] - tolerance,
    maxX: c[0] + tolerance,
    maxY: c[1] + tolerance,
  });

  const fs = result.map((f) => ({
    f,
    s: getFaceGeometry(topo, f)[0],
  }));

  const candidates = fs.filter((fs) => pointInPoly(c, fs.s)).map((fs) => fs.f);

  // TODO: throw exception on more than one candidate?

  return candidates;
}

/**
 * Returns the ordered set of signed edge identifiers met by walking on an a given edge side.
 */
export function getRingEdges(
  topo: Topology,
  edge: Edge,
  dir: boolean,
  limit: number,
  foundEdges?: { edge: Edge; dir: boolean }[],
): { edge: Edge; dir: boolean }[] {
  foundEdges = foundEdges || [];
  foundEdges.push({ edge, dir });

  const nextEdge = dir ? edge.nextLeft : edge.nextRight;
  const nextDir = dir ? edge.nextLeftDir : edge.nextRightDir;

  if (!foundEdges.some((fe) => fe.edge === nextEdge && fe.dir === nextDir)) {
    return getRingEdges(topo, nextEdge, nextDir, 0, foundEdges);
  }

  return foundEdges;
}

// TODO last parameter
function getEdgeByFace(topo: Topology, face: Face /*, mbr: boolean */) {
  return topo.edges.filter((e) => e.leftFace === face || e.rightFace === face);
  // TODO: include within mbr
}

/**
 * Returns the polygon in the given topology with the specified face.
 */
export function getFaceGeometry(topo: Topology, face: Face): Coordinate[][] {
  const edges = getEdgeByFace(topo, face);
  if (edges.length === 0) {
    return [];
  } else {
    const css = edges.map((e) => e.coordinates);
    return polygonize(css);
  }
}

function getInteriorEdgePoint(coordinates: Coordinate[]) {
  // TODO: too naive
  return coordinates[1];
}

/**
 * @private
 */
export function addFaceSplit(
  topo: InternalTopology,
  edge: Edge,
  dir: boolean,
  face: Face,
  mbrOnly: boolean,
): 0 | -1 | Face {
  debug(`addFaceSplit called on edge ${sid(edge, dir)} and face ${face.id}`);

  const universe = topo.faces[0];

  const sedges = getRingEdges(topo, edge, dir, 0);

  sedges.forEach((se, i) =>
    debug(
      `Component ${i} in ring of edge ${edge.id} is edge ${sid(se.edge, se.dir)}`,
    ),
  );

  if (sedges.length === 0) throw new Error("no ring edges for edge" + edge.id);

  debug(`getRingEdges returned ${sedges.length} edges`);

  if (sedges.some((se) => se.edge === edge && se.dir === !dir)) {
    debug("not a ring");
    return 0;
  }

  debug(`Edge ${sid(edge, dir)} split face ${face.id} (mbr_only:${mbrOnly})`);

  const newFace = makeFace(topo.facesSeq);

  // const ringEdges = sedges.map(se => se.edge).filter((elem, pos, arr) => arr.indexOf(elem) === pos)

  sedges.forEach((se, i) => {
    debug(
      `Edge ${i} in ring of edge ${sid(edge, dir)} is edge ${sid(se.edge, se.dir)}`,
    );
  });

  const shell = sedges
    .map((e) =>
      e.dir ? e.edge.coordinates : e.edge.coordinates.slice().reverse(),
    )
    .reduce((a, b) => a.concat(b), []);

  const isccw = signedArea(shell) <= 0;
  debug(`Ring of edge ${edge.id} is ${isccw ? "counter" : ""}clockwise`);

  if (face === universe) {
    if (!isccw) {
      debug(
        "The left face of this clockwise ring is the universe, will not create a new face there.",
      );
      return -1;
    }
  }

  if (mbrOnly && face !== universe) {
    if (isccw) {
      // TODO: update mbr for face
    }
    return -1;
  }

  if (face !== universe && !isccw) {
    // TODO: newFace mbr shuld be same as face
  } else {
    // TODO: newFace mbr shuld be shellbox
  }

  const newFaceIsOutside = face !== universe && !isccw;

  if (newFaceIsOutside) {
    debug(
      "New face is on the outside of the ring, updating rings in former shell",
    );
  } else {
    debug(
      "New face is on the inside of the ring, updating forward edges in new ring",
    );
  }

  // TODO check last parameter
  const faceEdges = getEdgeByFace(topo, face /*, newFace */);

  debug(`getEdgeByFace returned ${faceEdges.length} edges`);

  faceEdges.forEach((e) => {
    let found = 0;
    sedges.every((se) => {
      if (e === se.edge) {
        if (se.dir) {
          debug(`Edge ${e.id} is a forward edge of the new ring`);
          e.leftFace = newFace;
        } else {
          debug(`Edge ${e.id} is a backward edge of the new ring`);
          e.rightFace = newFace;
        }
        found++;
        if (found === 2) return false;
      }
      return true;
    });
    if (found > 0) return;

    const ep = getInteriorEdgePoint(edge.coordinates);
    const contains = pointInPoly(ep, shell);

    if (newFaceIsOutside) {
      if (contains) {
        debug(`Edge ${e.id} contained in an hole of the new face`);
        return;
      }
    } else {
      if (!contains) {
        debug(`Edge ${e.id} not contained in the face shell`);
        return;
      }
    }

    if (e.leftFace === face) {
      debug(`Edge ${e.id} has new face on the left side`);
      e.leftFace = newFace;
    }

    if (e.rightFace === face) {
      debug(`Edge ${e.id} has new face on the right side`);
      e.rightFace = newFace;
    }
  });

  const nodes = getNodeByFace(topo, face);

  nodes.forEach((n) => {
    const contains = pointInPoly(n.coordinate, shell);
    debug(
      `Node ${n.id} is ${contains ? "" : "not "}contained in new ring, newface is ${newFaceIsOutside ? "outside" : "inside"}`,
    );
    if (newFaceIsOutside) {
      if (contains) {
        debug(`Node ${n.id} contained in an hole of the new face`);
        return;
      }
    } else {
      if (!contains) {
        debug(`Node ${n.id} contained in the face shell`);
        return;
      }
    }
    n.face = newFace;
  });

  insertFace(topo, newFace);
  updateFaceTree(topo, newFace);

  trigger(topo, "addface", newFace);

  return newFace;
}
