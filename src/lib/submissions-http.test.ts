import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { adminAccessKind } from "./upload-queue.ts";
import {
  clientPayloadInvite,
  parseKindParam,
  parseSubmissionIdParam,
  parseSubmitBody,
} from "./submissions-http.ts";
import { submitAccessDecision } from "./submissions.ts";

const ID = "123e4567-e89b-42d3-a456-426614174000";

describe("submission HTTP helpers", () => {
  it("parses kind, uuid params and the public JSON body", () => {
    assert.equal(parseKindParam("kind=cover"), "cover");
    assert.equal(parseKindParam(new URLSearchParams()), "audio");
    assert.equal(parseSubmissionIdParam(ID), ID);
    assert.equal(parseSubmissionIdParam("warehouse-drive"), null);
    const body = parseSubmitBody({
      id: ID,
      artistName: "Nia",
      title: "Night Bus",
      mood: "chill",
      company: "",
      rightsConfirmed: true,
    });
    assert.equal(body.artistName, "Nia");
    assert.equal(body.honeypot, "");
    assert.equal(clientPayloadInvite(JSON.stringify({ inviteCode: "abc" })), "abc");
    assert.equal(clientPayloadInvite("not-json"), "");
  });

  it("admin media stays admin-only; public submit is not an admin door", () => {
    assert.equal(adminAccessKind(false, null, undefined), "signed_out");
    assert.equal(adminAccessKind(true, "visitor@example.com", undefined), "not_admin");
    assert.equal(adminAccessKind(true, "smlc@me.com", undefined), "admin");
    assert.equal(submitAccessDecision("open", "", null).ok, true);
    assert.equal(submitAccessDecision("closed", "", null).ok, false);
  });

  it("open / invite / closed return the right public statuses", () => {
    const open = submitAccessDecision("open", "", null);
    assert.equal(open.ok, true);
    const closed = submitAccessDecision("closed", "secret", "secret");
    assert.equal(closed.ok, false);
    if (!closed.ok) assert.equal(closed.status, 403);
    const inviteOk = submitAccessDecision("invite", "hall-pass", "hall-pass");
    assert.equal(inviteOk.ok, true);
    const inviteBad = submitAccessDecision("invite", "wrong", "hall-pass");
    assert.equal(inviteBad.ok, false);
    if (!inviteBad.ok) assert.equal(inviteBad.status, 403);
    const inviteEmpty = submitAccessDecision("invite", "hall-pass", "");
    assert.equal(inviteEmpty.ok, false);
    if (!inviteEmpty.ok) assert.equal(inviteEmpty.status, 403);
  });
});
