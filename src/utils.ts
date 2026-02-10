import type Coordinate from "./coordinate";

import JtsCoordinate from "jsts/org/locationtech/jts/geom/Coordinate";
import GeometryFactory from "jsts/org/locationtech/jts/geom/GeometryFactory";
import IsSimpleOp from "jsts/org/locationtech/jts/operation/IsSimpleOp";
import RelateOp from "jsts/org/locationtech/jts/operation/relate/RelateOp";
import DistanceOp from "jsts/org/locationtech/jts/operation/distance/DistanceOp";
import Polygon from "jsts/org/locationtech/jts/geom/Polygon";
import LineString from "jsts/org/locationtech/jts/geom/LineString";
import Polygonizer from "jsts/org/locationtech/jts/operation/polygonize/Polygonizer";
import BoundaryNodeRule from "jsts/org/locationtech/jts/algorithm/BoundaryNodeRule";
import LengthIndexedLine from "jsts/org/locationtech/jts/linearref/LengthIndexedLine";

const factory = new GeometryFactory();
const isSimpleOp = new IsSimpleOp();

function toLineString(coordinates: Coordinate[]) {
  return factory.createLineString(
    coordinates.map((c) => new JtsCoordinate(c[0], c[1])),
  );
}

function toCoordinate(c: Coordinate) {
  return new JtsCoordinate(c[0], c[1]);
}

function toPoint(c: Coordinate) {
  return factory.createPoint(new JtsCoordinate(c[0], c[1]));
}

function polyToCoordss(poly: Polygon) {
  const cs = lineStringToCoords(poly.getExteriorRing());
  return [cs];
}

function lineStringToCoords(ls: LineString) {
  const coords = ls.getCoordinates() as JtsCoordinate[];
  return coords.map((c) => [c.x, c.y]);
}

export function isSimple(coordinates: Coordinate[]) {
  const lineString = toLineString(coordinates);
  return isSimpleOp.isSimpleLinearGeometry(lineString);
}

export function relate(cs1: Coordinate[], cs2: Coordinate[]) {
  const ls1 = toLineString(cs1);
  const ls2 = toLineString(cs2);
  return RelateOp.relate(ls1, ls2, BoundaryNodeRule.ENDPOINT_BOUNDARY_RULE);
}

export function intersects(cs1: Coordinate[], cs2: Coordinate[]) {
  const ls1 = toLineString(cs1);
  const ls2 = toLineString(cs2);
  return RelateOp.intersects(ls1, ls2);
}

export function equals(c1: Coordinate, c2: Coordinate) {
  return c1[0] === c2[0] && c1[1] === c2[1];
}

export function signedArea(shell: Coordinate[]) {
  if (shell.length < 3) {
    return 0;
  }
  let sum = 0;
  let x;
  let y1;
  let y2;
  let p1 = shell[0];
  let p2 = shell[1];
  const x0 = p1[0];
  for (let i = 2; i < shell.length; i++) {
    const p3 = shell[i];
    x = p2[0] - x0;
    y1 = p3[1];
    y2 = p1[1];
    sum += x * (y2 - y1);
    p1 = p2;
    p2 = p3;
  }
  return sum / 2;
}

export function azimuth(a: Coordinate, b: Coordinate) {
  let d;

  if (a[0] === b[0]) {
    if (a[1] < b[1]) d = 0.0;
    else if (a[1] > b[1]) d = Math.PI;
    else throw new Error("same coordinate");
    return d;
  }

  if (a[1] === b[1]) {
    if (a[0] < b[0]) d = Math.PI / 2;
    else if (a[0] > b[0]) d = Math.PI + Math.PI / 2;
    else throw new Error("same coordinate");
    return d;
  }

  if (a[0] < b[0]) {
    if (a[1] < b[1]) {
      d = Math.atan(Math.abs(a[0] - b[0]) / Math.abs(a[1] - b[1]));
    } else {
      d =
        Math.atan(Math.abs(a[1] - b[1]) / Math.abs(a[0] - b[0])) + Math.PI / 2;
    }
  } else {
    if (a[1] > b[1]) {
      d = Math.atan(Math.abs(a[0] - b[0]) / Math.abs(a[1] - b[1])) + Math.PI;
    } else {
      d =
        Math.atan(Math.abs(a[1] - b[1]) / Math.abs(a[0] - b[0])) +
        (Math.PI + Math.PI / 2);
    }
  }

  return d;
}

export function polygonize(css: Coordinate[][]) {
  const lss = css.map(toLineString);
  const polygonizer = new Polygonizer();
  lss.forEach((ls) => polygonizer.add(ls));
  const polys = polygonizer.getPolygons();
  if (polys.size() === 0) {
    throw new Error("Could not polygonize edges - invalid topology?");
  }
  return polyToCoordss(polys.get(0));
}

export function split(coordinates: Coordinate[], coordinate: Coordinate) {
  const ls = toLineString(coordinates);
  const c = toCoordinate(coordinate);
  const lil = new LengthIndexedLine(ls);
  const splitIndex = lil.project(c);
  const ls1 = lil.extractLine(lil.getStartIndex(), splitIndex);
  const ls2 = lil.extractLine(splitIndex, lil.getEndIndex());
  const cs1 = lineStringToCoords(ls1);
  const cs2 = lineStringToCoords(ls2);
  return [cs1, cs2];
}

function isLeft(c0: Coordinate, c1: Coordinate, c2: Coordinate) {
  return (c1[0] - c0[0]) * (c2[1] - c0[1]) - (c2[0] - c0[0]) * (c1[1] - c0[1]);
}

export function distance(c: Coordinate, cs: Coordinate[]) {
  const point = toPoint(c);
  const lineString = toLineString(cs);
  return DistanceOp.distance(point, lineString);
}

export function pointInPoly(c: Coordinate, shell: Coordinate[]) {
  return calcWindingNumber(c, shell) !== 0;
}

export function calcWindingNumber(c: Coordinate, shell: Coordinate[]) {
  let wn = 0;
  for (let i = 0; i < shell.length - 1; i++) {
    const va = shell[i];
    const vb = shell[i + 1];
    if (va[1] <= c[1]) {
      if (vb[1] > c[1]) {
        const l = isLeft(va, vb, c);
        if (l > 0) wn++;
        else if (l === 0) return 0;
      }
    } else {
      if (vb[1] <= c[1]) {
        const l = isLeft(va, vb, c);
        if (l < 0) wn--;
        else if (l === 0) return 0;
      }
    }
  }
  return wn;
}
