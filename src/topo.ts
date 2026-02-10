import RBush from "rbush";

import * as node from "./node";
import * as edge from "./edge";
import {
  getRingEdges,
  getFaceGeometry,
  Face,
  Universe,
  makeFace,
} from "./face";
import type { Node } from "./node";
import type { Edge } from "./edge";
import Coordinate from "./coordinate";

export interface Events {
  /** Emitted when a node has been added to the topology. */
  addnode: Node;
  /** Emitted when a node has been removed from the topology. */
  removenode: Node;

  /** Emitted when a face has been added to the topology. */
  addface: Face;
  modface: Face;
  /** Emitted when a face has been removed from the topology. */
  removeface: Face;

  /** Emitted when an edge has been added to the topology. */
  addedge: Edge;
  /** Emitted when an edge has been modified. */
  modedge: Edge;
  /** Emitted when an edge has been removed from the topology. */
  removeedge: Edge;
}

export type EventCallback<E extends Extract<keyof Events, string>> = (
  val: Events[E],
) => void;

export interface Topology {
  name: string;
  srid: number;
  tolerance: number;

  nodes: Node[];
  edges: Edge[];
  faces: Face[];

  /**
   * Registers a callback for a named event
   */
  on<E extends Extract<keyof Events, string>>(
    name: E,
    callback: EventCallback<E>,
  ): void;

  /**
   * Unregisters a callback for a named event
   */
  un<E extends Extract<keyof Events, string>>(
    name: E,
    callback: EventCallback<E>,
  ): void;

  /**
   * Find the node at a point location.
   */
  getNodeByPoint(point: Coordinate): Node | null;
  /**
   * Adds an isolated node to a face in a topology and returns the new node. If face is null, the node is still created.
   */
  addIsoNode(point: Coordinate): Node;
  /**
   * Removes an isolated node.
   */
  removeIsoNode(node: Node): void;
  /**
   * Returns an array with a single edge at the specified coordinate.
   */
  getEdgeByPoint(c: Coordinate, tol: number): Edge[];
  getEdgesByLine(cs: Coordinate[]): Edge[];
  addIsoEdge(start: Node, end: Node, coordinates: Coordinate[]): Edge;
  addEdgeNewFaces(start: Node, end: Node, coordinates: Coordinate[]): Edge;
  addEdgeModFace(start: Node, end: Node, coordinates: Coordinate[]): Edge;
  remEdgeNewFace(edge: Edge): Face;
  remEdgeModFace(edge: Edge): Face;
  modEdgeSplit(edge: Edge, coordinate: Coordinate): Node;
  getRingEdges(
    edge: Edge,
    dir: boolean,
    limit: number,
    foundEdges?: { edge: Edge; dir: boolean }[],
  ): { edge: Edge; dir: boolean }[];
  getFaceGeometry(face: Face): Coordinate[][];
}

/**
 * @private
 */
export interface InternalTopology extends Topology {
  nodesSeq: number;
  edgesSeq: number;
  facesSeq: number;

  nodesTree: RBush<Node>;
  edgesTree: RBush<Edge>;
  facesTree: RBush<Face>;

  universe: Universe;

  observers: {
    addface: Array<EventCallback<"addface">>;
    modface: Array<EventCallback<"modface">>;
    removeface: Array<EventCallback<"removeface">>;
    addedge: Array<EventCallback<"addedge">>;
    modedge: Array<EventCallback<"modedge">>;
    removeedge: Array<EventCallback<"removeedge">>;
    addnode: Array<EventCallback<"addnode">>;
    removenode: Array<EventCallback<"removenode">>;
  };
}

export function createTopology(
  name: string,
  srid: number,
  tolerance: number,
): Topology {
  const nodes: Node[] = [];
  const nodesTree = new RBush<Node>(16);
  const edges: Edge[] = [];
  const edgesTree = new RBush<Edge>(16);
  const universe: Universe = makeFace(0) as Universe;
  const faces: Face[] = [universe];
  const facesTree = new RBush<Face>(16);
  const topo: InternalTopology = {
    name,
    srid,
    tolerance,
    nodes,
    nodesSeq: 1,
    nodesTree,
    edges,
    edgesSeq: 1,
    edgesTree,
    faces,
    facesSeq: 1,
    facesTree,
    universe,
    getNodeByPoint: (...args) => node.getNodeByPoint(topo, ...args),
    addIsoNode: (...args) => node.addIsoNode(topo, ...args),
    removeIsoNode: (...args) => node.removeIsoNode(topo, ...args),
    getEdgeByPoint: (...args) => edge.getEdgeByPoint(topo, ...args),
    getEdgesByLine: (...args) => edge.getEdgesByLine(topo, ...args),
    addIsoEdge: (...args) => edge.addIsoEdge(topo, ...args),
    addEdgeNewFaces: (...args) => edge.addEdgeNewFaces(topo, ...args),
    addEdgeModFace: (...args) => edge.addEdgeModFace(topo, ...args),
    remEdgeNewFace: (...args) => edge.remEdgeNewFace(topo, ...args),
    remEdgeModFace: (...args) => edge.remEdgeModFace(topo, ...args),
    modEdgeSplit: (...args) => edge.modEdgeSplit(topo, ...args),
    getRingEdges: (...args) => getRingEdges(topo, ...args),
    getFaceGeometry: (...args) => getFaceGeometry(topo, ...args),
    observers: {
      addface: [],
      modface: [],
      removeface: [],
      addedge: [],
      modedge: [],
      removeedge: [],
      addnode: [],
      removenode: [],
    },
    on: (...args) => on(topo, ...args),
    un: (...args) => un(topo, ...args),
  };
  return topo;
}

/**
 * Registers a callback for a named event
 */
export function on<E extends Extract<keyof Events, string>>(
  topo: InternalTopology,
  name: E,
  callback: EventCallback<E>,
) {
  const observers = topo.observers[name] as EventCallback<E>[];
  observers.push(callback);
}

/**
 * Unregisters a callback for a named event
 */
export function un<E extends Extract<keyof Events, string>>(
  topo: InternalTopology,
  name: E,
  callback: EventCallback<E>,
) {
  const observers = topo.observers[name] as EventCallback<E>[];
  const i = observers.indexOf(callback);
  topo.observers[name].splice(i, 1);
}

/**
 * Triggers a callback for a named event.
 */
export function trigger<E extends Extract<keyof Events, string>>(
  topo: InternalTopology,
  name: E,
  event: Events[E],
) {
  const observers = topo.observers[name] as EventCallback<E>[];
  observers.forEach((o) => o(event));
}

export function insertFace(topo: InternalTopology, face: Face) {
  const { faces } = topo;
  face.id = topo.facesSeq++;
  faces.push(face);
}

export function updateFaceTree(topo: InternalTopology, face: Face) {
  const { facesTree } = topo;
  const coordinates = getFaceGeometry(topo, face);
  const xs = coordinates[0].map((c) => c[0]);
  const ys = coordinates[0].map((c) => c[1]);
  face.minX = Math.min(...xs);
  face.minY = Math.min(...ys);
  face.maxX = Math.max(...xs);
  face.maxY = Math.max(...ys);
  facesTree.insert(face);
}

export function deleteFace(topo: InternalTopology, face: Face) {
  const { faces, facesTree } = topo;
  facesTree.remove(face);
  faces.splice(faces.indexOf(face), 1);
}

export function insertEdge(topo: InternalTopology, edge: Edge) {
  const { edges, edgesTree } = topo;
  const xs = edge.coordinates.map((c) => c[0]);
  const ys = edge.coordinates.map((c) => c[1]);
  edge.id = topo.edgesSeq++;
  edge.minX = Math.min(...xs);
  edge.minY = Math.min(...ys);
  edge.maxX = Math.max(...xs);
  edge.maxY = Math.max(...ys);
  edgesTree.insert(edge);
  edges.push(edge);
}

export function deleteEdge(topo: InternalTopology, edge: Edge) {
  const { edges, edgesTree } = topo;
  edgesTree.remove(edge);
  // delete edges[edges.indexOf(edge)]
  edges.splice(edges.indexOf(edge), 1);
}

export function insertNode(topo: InternalTopology, node: Node) {
  const { nodes, nodesTree } = topo;

  const coordinate = node.coordinate;

  node.id = topo.nodesSeq++;
  node.minX = coordinate[0];
  node.minY = coordinate[1];
  node.maxX = coordinate[0];
  node.maxY = coordinate[1];

  nodesTree.insert(node);
  nodes.push(node);
}

export function deleteNode(topo: InternalTopology, node: Node) {
  const { nodes, nodesTree } = topo;
  nodesTree.remove(node);
  // delete nodes[nodes.indexOf(node)]
  nodes.splice(nodes.indexOf(node), 1);
}
