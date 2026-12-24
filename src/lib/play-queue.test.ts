import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  nextInQueue,
  parsePlayQueue,
  previousInQueue,
  queueContains,
} from "./play-queue.ts";

const IDS = ["fragile-god", "djinn", "awake"];
const KNOWN = new Set(IDS);

describe("playlist playback sequence", () => {
  it("advances straight through and does not wrap", () => {
    assert.equal(nextInQueue(IDS, "fragile-god"), "djinn");
    assert.equal(nextInQueue(IDS, "djinn"), "awake");
    assert.equal(nextInQueue(IDS, "awake"), undefined);
    assert.equal(nextInQueue(IDS, "missing"), "fragile-god");
    assert.equal(previousInQueue(IDS, "awake"), "djinn");
    assert.equal(previousInQueue(IDS, "fragile-god"), undefined);
    assert.equal(queueContains(IDS, "djinn"), true);
    assert.equal(queueContains(IDS, "nope"), false);
  });

  it("drops unknown ids from a stored queue", () => {
    const queue = parsePlayQueue(
      { title: "Late Night Drive", ids: ["fragile-god", "nope", "awake"], source: "abc" },
      KNOWN,
    );
    assert.deepEqual(queue, {
      title: "Late Night Drive",
      ids: ["fragile-god", "awake"],
      source: "abc",
    });
    assert.equal(parsePlayQueue({ ids: [] }, KNOWN), null);
  });
});
