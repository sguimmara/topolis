import { insertNode, deleteNode, trigger } from "./topo";
import { getFaceByPoint } from "./face";
import SpatialError from "./SpatialError";
import Coordinate from "./coordinate";
import Bounds from "./bounds";
import { Face } from "./face";
import { InternalTopology } from "./topo";

export interface Node extends Bounds {
  /** Node unique ID */
  id: number;
  /** Containing face */
  face?: Face;
  /** Coordinate */
  coordinate: Coordinate;
}

/**
 * Find the node at a point location.
 */
export function getNodeByPoint(
  topo: InternalTopology,
  coordinate: Coordinate,
): Node | null {
  const result = topo.nodesTree.search({
    minX: coordinate[0],
    minY: coordinate[1],
    maxX: coordinate[0],
    maxY: coordinate[1],
  });
  if (result.length === 0) return null;
  if (result.length === 1) return result[0];
  throw Error("getNodeByPoint: unexpected search result");
}

/**
 * Adds an isolated node to a face in a topology and returns the new node. If face is null, the node is still created.
 */
export function addIsoNode(
  topo: InternalTopology,
  coordinate: Coordinate,
): Node {
  const { nodesTree: tree, faces } = topo;

  const containingFaces = getFaceByPoint(topo, coordinate, 0);

  const node = {
    id: topo.nodesSeq,
    face: containingFaces.length === 0 ? faces[0] : containingFaces[0],
    coordinate,
    minX: coordinate[0],
    minY: coordinate[1],
    maxX: coordinate[0],
    maxY: coordinate[1],
  };

  if (!tree.collides(node)) {
    insertNode(topo, node);
    trigger(topo, "addnode", node);
    return node;
  } else {
    throw new SpatialError("coincident node");
  }
}

/**
 * Removes an isolated node.
 */
export function removeIsoNode(topo: InternalTopology, node: Node) {
  if (!node.face) throw new SpatialError("not isolated node");
  deleteNode(topo, node);
  trigger(topo, "removenode", node);
}
