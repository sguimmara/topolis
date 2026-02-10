import { expect, beforeEach, it, describe } from "vitest";

import { createTopology, Topology } from "../src/topo";

let topo: Topology;

beforeEach(() => {
  topo = createTopology("test", 0, 0);
});

describe("node", () => {
  describe("addIsoNode", () => {
    it("should be able to add a single node to an empty topology", () => {
      const node = topo.addIsoNode([0, 0]);
      expect(node).toBeDefined();
    });

    it("should refuse to add overlapping nodes to an empty topology", () => {
      const node = topo.addIsoNode([0, 0]);

      expect(node).toBeDefined();
      expect(() => {
        topo.addIsoNode([0, 0]);
      }).to.throw(/^coincident node$/);
    });
  });
});
