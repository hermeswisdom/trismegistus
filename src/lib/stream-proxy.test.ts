import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  blobHostFromToken,
  sameOriginStreamPath,
  sameOriginSubmissionPath,
  streamVia,
} from "./stream-proxy.ts";

const HOST = "abcdef123.private.blob.vercel-storage.com";

describe("same-origin streams", () => {
  it("derives only the store host from a token", () => {
    assert.equal(blobHostFromToken("vercel_blob_rw_AbCdEf123_secretpart"), HOST);
    assert.equal(blobHostFromToken("nope"), null);
    assert.equal(blobHostFromToken(undefined), null);
    assert.doesNotMatch(blobHostFromToken("vercel_blob_rw_AbCdEf123_secretpart") ?? "", /secret/);
  });

  it("maps a presigned streams/ URL to our /media/streams/ path, keeping the signature", () => {
    assert.equal(
      sameOriginStreamPath(`https://${HOST}/streams/awake.mp3?vercel-blob-signature=x&exp=1`, HOST),
      "/media/streams/awake.mp3?vercel-blob-signature=x&exp=1",
    );
  });

  it("maps a presigned streams-hq/ URL to /media/streams-hq/, keeping the signature", () => {
    assert.equal(
      sameOriginStreamPath(`https://${HOST}/streams-hq/awake.mp3?vercel-blob-signature=x&exp=1`, HOST),
      "/media/streams-hq/awake.mp3?vercel-blob-signature=x&exp=1",
    );
  });

  it("never maps masters/, other hosts or odd paths", () => {
    assert.equal(sameOriginStreamPath(`https://${HOST}/masters/awake.mp3?s=1`, HOST), null);
    assert.equal(sameOriginStreamPath(`https://${HOST}/streams/../masters/a.mp3`, HOST), null);
    assert.equal(sameOriginStreamPath(`https://${HOST}/streams-hq/../masters/a.mp3`, HOST), null);
    assert.equal(sameOriginStreamPath(`https://evil.example/streams/awake.mp3`, HOST), null);
    assert.equal(sameOriginStreamPath(`http://${HOST}/streams/awake.mp3`, HOST), null);
    assert.equal(sameOriginStreamPath(`https://${HOST}/streams/awake.mp3`, null), null);
    assert.equal(sameOriginStreamPath("not a url", HOST), null);
  });

  it("the CDN rewrite covers both stream prefixes, never masters/", () => {
    const vite = readFileSync(new URL("../../vite.config.ts", import.meta.url), "utf8");
    assert.match(vite, /SAME_ORIGIN_STREAM_HQ_PREFIX/);
    assert.match(vite, /streams-hq\/\*\*/);
    assert.doesNotMatch(vite, /\/masters\/\*\*/);
  });

  it("maps a presigned submissions/ URL to /media/submissions/, never masters/", () => {
    const id = "123e4567-e89b-42d3-a456-426614174000";
    assert.equal(
      sameOriginSubmissionPath(`https://${HOST}/submissions/${id}.mp3?vercel-blob-signature=x`, HOST),
      `/media/submissions/${id}.mp3?vercel-blob-signature=x`,
    );
    assert.equal(
      sameOriginSubmissionPath(`https://${HOST}/submissions/${id}-cover.jpg?s=1`, HOST),
      `/media/submissions/${id}-cover.jpg?s=1`,
    );
    assert.equal(sameOriginSubmissionPath(`https://${HOST}/masters/awake.mp3?s=1`, HOST), null);
    assert.equal(sameOriginSubmissionPath(`https://${HOST}/streams/awake.mp3?s=1`, HOST), null);
    assert.equal(sameOriginSubmissionPath(`https://evil.example/submissions/${id}.mp3`, HOST), null);
  });

  it("the CDN rewrite covers submissions/, never masters/", () => {
    const vite = readFileSync(new URL("../../vite.config.ts", import.meta.url), "utf8");
    assert.match(vite, /SAME_ORIGIN_SUBMISSIONS_PREFIX/);
    assert.match(vite, /submissions\/\*\*/);
    assert.doesNotMatch(vite, /\/masters\/\*\*/);
  });

  it("?stream=direct opts back into the cross-origin redirect", () => {
    assert.equal(streamVia("?stream=direct"), "direct");
    assert.equal(streamVia("?qc=1"), "same-origin");
    assert.equal(streamVia(null), "same-origin");
  });
});
