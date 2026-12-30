import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizePgSslMode } from "./pg-url.ts";

describe("normalizePgSslMode", () => {
  it("rewrites the aliased modes to verify-full", () => {
    assert.equal(normalizePgSslMode("postgres://u:p@h/db?sslmode=require"), "postgres://u:p@h/db?sslmode=verify-full");
    assert.equal(
      normalizePgSslMode("postgres://u:p@h/db?sslmode=require&channel_binding=require"),
      "postgres://u:p@h/db?sslmode=verify-full&channel_binding=require",
    );
    assert.equal(normalizePgSslMode("postgres://h/db?a=1&sslmode=prefer"), "postgres://h/db?a=1&sslmode=verify-full");
    assert.equal(normalizePgSslMode("postgres://h/db?sslmode=verify-ca"), "postgres://h/db?sslmode=verify-full");
  });
  it("leaves other URLs alone", () => {
    for (const u of [
      "postgres://h/db",
      "postgres://h/db?sslmode=disable",
      "postgres://h/db?sslmode=verify-full",
      "postgres://h/db?uselibpqcompat=true&sslmode=require",
    ]) assert.equal(normalizePgSslMode(u), u);
  });
});

describe("every pg pool gets the normalised connection string", () => {
  const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
  it("auth pool (Better Auth sessions) normalises DATABASE_URL", () => {
    const src = read("./auth/server.ts");
    assert.match(src, /import \{ normalizePgSslMode \} from "\.\.\/pg-url"/);
    assert.match(src, /new Pool\(\{ connectionString: normalizePgSslMode\(databaseUrl\) \}\)/);
    assert.doesNotMatch(src, /new Pool\(\{ connectionString: databaseUrl \}\)/);
  });
  it("app data pool normalises DATABASE_URL", () => {
    assert.match(read("./db.ts"), /normalizePgSslMode\(databaseUrl\)/);
  });
  it("migrate script spells out verify-full", () => {
    assert.match(read("../../scripts/migrate.mjs"), /sslmode=\)\(prefer\|require\|verify-ca\)/);
    assert.match(read("../../scripts/migrate.mjs"), /verify-full/);
  });
});
