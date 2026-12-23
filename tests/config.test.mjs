import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("the site runs the template in national mode", () => {
  const cfg = readFileSync(new URL("../hugo.toml", import.meta.url), "utf8");
  assert.match(cfg, /^\s*national\s*=\s*true\b/m);
});

test("the headers let the site's own pages use Web Serial and Web Bluetooth (CFG-34)", () => {
  const policy = readFileSync(new URL("../static/_headers", import.meta.url), "utf8").match(/^\s+Permissions-Policy: (.*)$/m)[1];
  for (const f of ["serial", "bluetooth"]) assert.ok(policy.split(", ").includes(`${f}=(self)`), `${f}: ${policy}`);
});
