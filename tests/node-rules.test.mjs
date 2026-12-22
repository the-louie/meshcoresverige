// The node rule set (scripts/node-rules.mjs, B-381 (a), W-40): every county, its region and map code,
// the national values and the verdicts. Offline: the region list and the Hugo config are given here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CHECKS, FORMAT, buildRules, namingPrefix, readCounties, readRegioner, scopePrefix } from "../scripts/node-rules.mjs";

const SCB = ["01", "03", "04", "05", "06", "07", "08", "09", "10", "12", "13", "14", "17", "18", "19", "20", "21", "22", "23", "24", "25"];
const REGIONER = `scb_lan,lan,region,beslut
${SCB.map((s) => `${s},Län ${s},${s === "06" ? "se-jkp" : s === "08" ? "se08" : `se-x${s}`},forslag`).join("\n")}
`;
const RADIO = { preset: "EU/UK (Narrow)", freq: 869.618, bw: 62.5, sf: 8, cr: 8 };
const IATAS = Object.fromEntries(SCB.map((s) => [s, s === "06" ? "JKG" : `X${s}`]));
const build = (over = {}) => buildRules({ counties: readCounties(), regioner: readRegioner(REGIONER), radio: RADIO, iatas: IATAS, generated: "2026-11-30T00:00:00Z", ...over });

test("every county is in the rule set with its region, map code and name prefixes", () => {
  const r = build();
  assert.equal(r.format, FORMAT);
  assert.deepEqual(Object.keys(r.counties).sort(), SCB);
  const jkp = r.counties["06"];
  assert.equal(jkp.scope, "se-jkp");
  assert.equal(jkp.iata, "JKG");
  assert.equal(jkp.short, "Jönköping");
  assert.deepEqual(jkp.name_prefixes, ["SE-JKP", "SE06"]);
  assert.deepEqual(jkp.home_regions, ["se-jkp"]);
  assert.equal(jkp.municipality_prefix, "se06");
  assert.deepEqual(r.counties["08"].name_prefixes.slice(0, 2), ["SE08"], "se08 gives SE08 once, not twice");
  assert.equal(r.counties["14"].name_prefixes.includes("SE-GOT"), true, "a county group's own format with a telling head");
});

test("the national values and the verdicts are the guides' and the operator's", () => {
  const r = build();
  assert.deepEqual(r.national.radio, RADIO);
  assert.equal(r.national.path_hash_mode, 2, "3 bytes per hop");
  assert.deepEqual(r.national.regions, ["*", "eu", "europe", "se"]);
  assert.equal(r.national.default_region, "se");
  assert.equal(r.national.flood_max_unscoped, 16);
  assert.equal(r.checks.path_hash_mode["0"], "fault");
  assert.equal(r.checks.path_hash_mode["1"], "advice");
  for (const k of ["radio", "home_region", "observer_iata"]) assert.ok(Object.values(r.checks[k]).every((v) => v === "fault"), k);
  for (const k of ["regions", "default_region", "flood_max_unscoped", "name"]) assert.ok(Object.values(r.checks[k]).every((v) => v === "advice"), k);
  assert.deepEqual(CHECKS, r.checks);
  assert.ok(["passwords", "key", "position", "wifi", "broker"].every((n) => r.never_checked.includes(n)));
});

test("CONTENT-SV-39: the site's own Observer presets, the map's from the config and the command plane's", () => {
  assert.deepEqual(build({ observerPreset: "meshat.se" }).national.observer_presets, ["meshat.se", "mccontrol"]);
  assert.deepEqual(build({ observerPreset: "MCCONTROL" }).national.observer_presets, ["mccontrol"], "once, in lower case");
  assert.deepEqual(build().national.observer_presets, ["mccontrol"], "no map preset in the config: the command plane's only");
  assert.equal(build().checks.mqtt_slots.outside, "advice");
});

test("a county's own map code and local regions win", () => {
  const counties = readCounties().map((c) => (c.scb === "06" ? { ...c, iata: "abc", regions_extra: [{ scope: "SE0680", note: "Jönköpings kommun" }] } : c));
  const jkp = build({ counties }).counties["06"];
  assert.equal(jkp.iata, "ABC");
  assert.deepEqual(jkp.home_regions, ["se-jkp", "se0680"]);
  assert.deepEqual(jkp.regions_extra, [{ scope: "se0680", note: "Jönköpings kommun" }]);
});

test("what is missing is refused, not guessed", () => {
  assert.throws(() => build({ radio: { freq: 869.618 } }), /params.radio/);
  assert.throws(() => build({ regioner: readRegioner("scb_lan,lan,region,beslut\n06,Jönköpings län,se-jkp,lokalt\n") }), /not in regioner/);
  assert.throws(() => build({ iatas: {} }), /map code/);
  assert.throws(() => readRegioner("a,b\n1,2\n"), /column/);
});

test("the prefixes", () => {
  assert.equal(scopePrefix("se-kal"), "SE-KAL");
  assert.equal(namingPrefix("SE-GOT-<Beskrivning>"), "SE-GOT");
  assert.equal(namingPrefix("SE-{kommunförkortning}-{beskrivning}"), null);
  assert.equal(namingPrefix("SE[kommunkod]-[Plats]"), null);
});

test("the script writes the file the site publishes", () => {
  const dir = mkdtempSync(join(tmpdir(), "node-rules-"));
  try {
    writeFileSync(join(dir, "regioner.csv"), REGIONER);
    writeFileSync(join(dir, "config.json"), JSON.stringify({ params: { radio: RADIO, observer: { iatas: IATAS } } }));
    const script = fileURLToPath(new URL("../scripts/node-rules.mjs", import.meta.url));
    execFileSync(process.execPath, [script, "--config", join(dir, "config.json"), "--regioner", join(dir, "regioner.csv"), "--out", join(dir, "out", "node-rules.json")]);
    const r = JSON.parse(readFileSync(join(dir, "out", "node-rules.json"), "utf8"));
    assert.equal(Object.keys(r.counties).length, 21);
    assert.equal(r.source, "https://meshcoresverige.se/data/node-rules.json");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});


test("loop detection: moderate, other modes advice (CONTENT-SV-36)", () => {
  const r = build();
  assert.equal(r.national.loop_detect, "moderate");
  assert.deepEqual(r.checks.loop_detect, { differs: "advice" });
});

test("receive gain: on, off on the Station G2 and G3, the other value advice (CONTENT-SV-38)", () => {
  const r = build();
  assert.equal(r.national.rx_gain, "on");
  assert.deepEqual(r.national.rx_gain_off_boards, ["Station G2", "Station G3"]);
  assert.deepEqual(r.checks.rx_gain, { differs: "advice" });
});

test("owner contact text: empty is advice, no national value (CONTENT-SV-37)", () => {
  const r = build();
  assert.deepEqual(r.checks.owner_info, { empty: "advice" });
  assert.equal(r.national.owner_info, undefined);
});

test("the config check's additions: TX power, the advert interval and remote control (CFG-1)", () => {
  const r = build();
  assert.equal(r.national.tx_power_max, 22);
  assert.deepEqual(r.national.amplified_boards, { "Heltec V4": 16 });
  assert.equal(r.national.flood_advert_interval, 47);
  assert.deepEqual(r.national.flood_advert_interval_range, [3, 168]);
  assert.deepEqual(r.checks.tx_power, { above: "fault", amplified: "advice" });
  assert.deepEqual(r.checks.flood_advert_interval, { differs: "advice", outside: "fault" });
  assert.deepEqual(r.checks.remote_control, { no_key: "advice" });
  // What the tools already read stays as it was (Stafett and mccontrol parse format 1).
  assert.equal(r.format, 1);
  assert.equal(r.checks.radio.differs, "fault");
  assert.equal(r.national.flood_max_unscoped, 16);
});
