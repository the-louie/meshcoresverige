// The config check's shared vectors (tests/data/node-rules-vectors.json, CFG-2): settings in, findings out.
// This file is the source of truth. Its rule set is pinned here to what scripts/node-rules.mjs publishes,
// and the template's judge (assets/js/configcheck/judge.js, in the template version Hugo mounts: go.mod's
// tag, or the checkout beside this repo under scripts/preview.sh's HUGO_MODULE_REPLACEMENTS) must give
// every case's findings. A template older than the judge skips that part and says so.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CHECKS, COMMAND_PRESET, FORMAT, NATIONAL, NEVER_CHECKED } from "../scripts/node-rules.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const V = JSON.parse(readFileSync(join(ROOT, "tests", "data", "node-rules-vectors.json"), "utf8"));

test("the vectors' rule set is the one node-rules.mjs publishes", () => {
  assert.equal(V.rules.format, FORMAT);
  const { radio, observer_presets: presets, ...national } = V.rules.national;
  assert.deepEqual(national, { ...NATIONAL });
  // CONTENT-SV-39: the map's preset (the template's params.observer.preset) and the command plane's.
  assert.deepEqual(presets, ["meshat.se", COMMAND_PRESET]);
  assert.deepEqual(V.rules.checks, CHECKS);
  assert.deepEqual(V.rules.never_checked, NEVER_CHECKED);
  assert.ok(["freq", "bw", "sf", "cr"].every((k) => Number.isFinite(radio[k])));
});

function templateDir() {
  try {
    const text = execFileSync("hugo", ["config", "mounts"], { cwd: ROOT, encoding: "utf8" });
    return [...text.matchAll(/"dir":\s*"([^"]*meshcore-regional-template[^"]*)"/g)].map((m) => m[1])[0] || null;
  } catch { return null; }
}

test("the template's judge gives every case's findings", async (t) => {
  const dir = templateDir();
  const file = dir && join(dir, "assets", "js", "configcheck", "judge.js");
  if (!file || !existsSync(file)) { t.skip(`no judge in the mounted template (${dir || "hugo config mounts failed"})`); return; }
  const { check, parseRules } = await import(pathToFileURL(file).href);
  const rules = parseRules(V.rules);
  for (const c of V.cases) {
    const want = c.findings.map((f) => ({ weight: null, fix: [], restart: false, expected: "", extra: [], ...f }));
    assert.deepEqual(check(rules, c.settings, c.options), want, c.name);
  }
});
