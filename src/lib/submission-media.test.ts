import { describe, it } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {
  contentTypeForPathname,
  resolveLocalMediaPath,
  submissionFilePaths,
} from "./submission-media.ts";

const ID = "123e4567-e89b-42d3-a456-426614174000";

describe("local submission media paths", () => {
  it("resolves submissions/<uuid> under .data and rejects traversal / masters", () => {
    const ok = resolveLocalMediaPath(`submissions/${ID}.mp3`, "/tmp/atman-data");
    assert.equal(ok, path.resolve("/tmp/atman-data", `submissions/${ID}.mp3`));
    assert.equal(resolveLocalMediaPath("masters/the-sleepers-waking.mp3", "/tmp/atman-data"), null);
    assert.equal(resolveLocalMediaPath("streams/x.mp3", "/tmp/atman-data"), null);
    assert.equal(resolveLocalMediaPath("submissions/../masters/x.mp3", "/tmp/atman-data"), null);
    assert.equal(resolveLocalMediaPath("/etc/passwd", "/tmp/atman-data"), null);
  });

  it("collects audio + cover paths for reject cleanup", () => {
    assert.deepEqual(
      submissionFilePaths({
        audioPathname: `submissions/${ID}.wav`,
        coverPathname: `submissions/${ID}-cover.png`,
      }),
      [`submissions/${ID}.wav`, `submissions/${ID}-cover.png`],
    );
    assert.deepEqual(
      submissionFilePaths({ audioPathname: `submissions/${ID}.mp3`, coverPathname: null }),
      [`submissions/${ID}.mp3`],
    );
    assert.equal(contentTypeForPathname(`submissions/${ID}.wav`), "audio/wav");
    assert.equal(contentTypeForPathname(`submissions/${ID}-cover.webp`), "image/webp");
  });
});
