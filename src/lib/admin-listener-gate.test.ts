import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_ADMIN_EMAILS,
  adminAccessKind,
  isAdminEmail,
} from "./upload-queue.ts";

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, rel), "utf8");

/**
 * A regular signed-in listener must never get /admin or /api/admin/*.
 * Admin is email-allowlist only (smlc@me.com by default) — not "any session".
 */
describe("regular signed-in listener is blocked from admin", () => {
  const listener = "listener@example.com";

  it("treats a signed-in non-allowlisted email as not_admin, never admin", () => {
    assert.equal(adminAccessKind(true, listener, undefined), "not_admin");
    assert.equal(isAdminEmail(listener, undefined), false);
    assert.equal(isAdminEmail("atman.fan@gmail.com", undefined), false);
    assert.equal(isAdminEmail("dev@example.com", undefined), false);
    assert.deepEqual([...DEFAULT_ADMIN_EMAILS], ["smlc@me.com"]);
    assert.equal(adminAccessKind(true, "smlc@me.com", undefined), "admin");
  });

  it("keeps /admin a 404 for not_admin (signed-in listener) and a login redirect only when signed out", () => {
    const adminRoute = read("../routes/admin.tsx");
    assert.match(adminRoute, /if \(kind !== "admin"\) throw notFound\(\)/);
    assert.match(adminRoute, /kind === "signed_out"/);
    assert.match(adminRoute, /next: "\/admin"/);
    assert.equal(adminRoute.includes('kind === "not_admin"') || /notFound/.test(adminRoute), true);
  });

  it("keeps every /api/admin handler 404 unless getAdminUser returns an allowlisted session", () => {
    const queueApi = read("../routes/api/admin/queue.ts");
    const blobApi = read("../routes/api/admin/blob-upload.ts");
    const mediaApi = read("../routes/api/admin/submission-media/$id.ts");
    for (const src of [queueApi, blobApi, mediaApi]) {
      assert.match(src, /getAdminUser/);
      assert.match(src, /status:\s*404/);
      assert.equal(src.includes("if (!admin)"), true);
    }
  });

  it("server requireAdmin fails closed for anyone not on the allowlist", () => {
    const server = read("./upload-queue.server.ts");
    assert.match(server, /getAdminUser/);
    assert.match(server, /AdminNotFoundError/);
    assert.match(server, /if \(!admin\) throw new AdminNotFoundError/);
    assert.match(server, /smlc@me.com/);
  });

  it("keeps the Admin header link out of HTML unless the session is admin", () => {
    const header = read("../components/site-header.tsx");
    const home = read("../routes/index.tsx");
    const navFn = read("./admin-nav.ts");
    const linksStart = header.indexOf("const LINKS");
    const linksBlock = header.slice(linksStart, header.indexOf("];", linksStart) + 2);
    assert.doesNotMatch(linksBlock, /\/admin/);
    assert.match(header, /showAdmin \? \[\.\.\.LINKS, \{ href: "\/admin", label: "Admin" \}\]/);
    assert.match(header, /aria-label="Primary"/);
    assert.match(header, /aria-label="Mobile"/);
    assert.match(home, /getShowAdminNav/);
    assert.match(home, /<SiteHeader showAdmin=\{showAdmin\} \/>/);
    assert.doesNotMatch(home, /smlc@me\.com/);
    assert.doesNotMatch(header, /smlc@me\.com/);
    assert.match(navFn, /resolveAdminAccess/);
    assert.match(navFn, /showAdminNav\(access\.kind\)/);
    assert.match(navFn, /return \{ showAdmin:/);
    assert.doesNotMatch(navFn, /access\.user|user\.email/);
  });
});
