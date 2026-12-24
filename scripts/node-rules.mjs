// The node rule set (B-381 (a), W-40): what a repeater in each county is expected to be set to, and which
// differences are faults and which only advice, published as /data/node-rules.json for the tools that
// check a node (mccontrol's "Verify settings"; later the site's own validator). One rule set, kept where
// the site keeps the counties: the county files (data/lan/*.toml), the county's region from
// meshcore-se-regioner (as the template's region.html reads it), and the radio and the Observer map codes
// from the site's Hugo config (params.radio, params.observer.iatas). Build output, never committed.
//
//   node scripts/node-rules.mjs [--config <hugo config as JSON>] [--regioner <regioner.csv>] [--out <file>]
//
// Without --config it runs `hugo config --format json`; without --regioner it fetches the list from
// GitHub and falls back to the template's copy (assets/meshcore-se-regioner/). --out defaults to
// static/data/node-rules.json, which Hugo copies to the site.
//
// The format (`format: 1`), for anyone reading it:
//   national     what every county shares: radio { preset, freq, bw, sf, cr }, path_hash_mode (2 = 3 bytes
//                per hop), regions (the allowed regions besides the county's own; "*" is traffic with no
//                region), default_region, flood_max_unscoped, tx_power_max (dBm set with `set tx`; most boards
//                give at most 22 and stay inside 500 mW ERP with a common antenna), amplified_boards (boards
//                whose amplifier sends more than `set tx` says, with the `set tx` that stays inside the limit
//                with a 3 dBi antenna), flood_advert_interval (hours, the firmware default and the guides'
//                recommendation) and flood_advert_interval_range (what the firmware accepts), loop_detect (`set loop.detect`: off, minimal,
//                moderate or strict), rx_gain (`set radio.rxgain`: on or off) and rx_gain_off_boards (boards, as `board`
//                names them or their variants, where off is the guideline), observer_presets (the Observer MQTT presets
//                that are this site's own: the map's, params.observer.preset, and the command plane's `mccontrol`; a
//                slot on any other preset but none and custom reports to an outside service)
//   counties     by SCB code: name, short, scope (the county's region, also its home region), scope_status
//                (lokalt | uppmatt | forslag), iata (the Observer's map code), home_regions (the county's
//                scope and its local regions: a home region outside them is a fault), municipality_prefix
//                (se + the SCB code: a municipality region like se0680 is inside the county), regions_extra,
//                name_prefixes (a name SE-JKP-<place> or SE06-<place>), naming (a county group's own format)
//   checks       per setting, which finding is a fault (red, offered for mending) and which advice (amber,
//                not ticked); operator 2026-11-30, B-381 (b)
//   never_checked  what a tool must not read or write as part of this check
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "./lan-toml.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const FORMAT = 1;
export const SOURCE = "https://meshcoresverige.se/data/node-rules.json";
const REGIONER_URL = "https://raw.githubusercontent.com/zombiefredrik/meshcore-se-regioner/main/data/regioner.csv";

// What the site's guides tell every repeater to set (content/guider/repeater.md and regioner.md in the
// template): the regions eu, europe and se besides the county's, flood allowed with no region (`region
// allowf *`), `se` as the default region, at most 16 hops for traffic with no region, path hash mode 2.
export const NATIONAL = Object.freeze({
  path_hash_mode: 2,
  regions: ["*", "eu", "europe", "se"],
  default_region: "se",
  flood_max_unscoped: 16,
  // content/guider/radioinstallningar.md, bygg-en-repeater.md: 22 dBm at most; a Heltec V4 at `set tx 22` measured
  // about 28 dBm, so 16 there (config check, CFG-1, 2026-12-20).
  tx_power_max: 22,
  amplified_boards: { "Heltec V4": 16 },
  // content/guider/etikett.md and repeater.md: every 47 hours is the default and the recommendation; 3-168 accepted.
  flood_advert_interval: 47,
  flood_advert_interval_range: [3, 168],
  // content/guider/repeater.md (CFG-42): the local zero-hop advert off, `set advert.interval 0`, the firmware's documented
  // default (a new install starts at 2 minutes, which the first saved setting turns off).
  advert_interval: 0,
  // content/guider/repeater.md (CONTENT-SV-36): `set loop.detect moderate`, a judgement between strict (drops real
  // 1-byte paths that share an id) and minimal (lets a 1-byte loop run four times). Firmware 1.14 and later.
  loop_detect: "moderate",
  // content/guider/repeater.md (CONTENT-SV-38): `set radio.rxgain on`, the firmware default on SX126x from 1.14.1, which
  // 1.14.1 left off after an upgrade without erase. Off on the Station G2 and G3: their build sets SX126X_RX_BOOSTED_GAIN=0.
  rx_gain: "on",
  rx_gain_off_boards: ["Station G2", "Station G3"],
  // CFG-51 (operator 2026-12-24): a repeater's clock may be this many minutes wrong before the check says so.
  clock_slack_minutes: 10,
});

// CONTENT-SV-39: the command plane's preset in lou builds (MqttControlLogic.h MQTTCTRL_PLANE_PRESET); the map's comes
// from the config. A new Observer install points slot 1 at analyzer-us and slot 2 at analyzer-eu (MQTTDefaults.h).
export const COMMAND_PRESET = "mccontrol";

export const CHECKS = Object.freeze({
  radio: { differs: "fault" },
  path_hash_mode: { "0": "fault", "1": "advice" },
  home_region: { missing: "fault", outside: "fault" },
  observer_iata: { differs: "fault" },
  regions: { missing: "advice", extra: "advice" },
  default_region: { differs: "advice" },
  flood_max_unscoped: { differs: "advice" },
  name: { pattern: "advice" },
  // Config check, CFG-1 (2026-12-20): above the national maximum is a fault, as the limit is the law's; a board
  // with an amplifier above its own value is advice, because the antenna decides and the check cannot see it.
  tx_power: { above: "fault", amplified: "advice" },
  flood_advert_interval: { differs: "advice", outside: "fault" },
  advert_interval: { differs: "advice" },
  loop_detect: { differs: "advice" },
  rx_gain: { differs: "advice" },
  // CONTENT-SV-39: an Observer slot on an outside service is the owner's choice, so advice, never mended.
  mqtt_slots: { outside: "advice" },
  // A lou build with remote control on and no owner key: nobody can use it.
  remote_control: { no_key: "advice" },
  // CONTENT-SV-37 (operator 2026-12-22, "as a warning if empty in konfigkollen"): no `set owner.info` text is advice.
  // Free text the owner chooses, so the check shows it and never writes one.
  owner_info: { empty: "advice" },
  // CFG-51: the adverts carry the repeater's own clock; 11 % of the repeaters seen stood 28 hours or more ahead.
  clock: { behind: "fault", ahead: "fault" },
});

export const NEVER_CHECKED = Object.freeze(["passwords", "key", "position", "wifi", "broker"]);

// regioner.csv: scb_lan,lan,region,beslut -> { "06": { name, scope, status } }
export function readRegioner(csv) {
  const rows = String(csv).trim().split(/\r?\n/).map((l) => l.split(","));
  const head = rows.shift().map((h) => h.trim());
  const at = (name) => head.indexOf(name);
  if (at("scb_lan") < 0 || at("region") < 0) throw new Error("regioner.csv: no scb_lan or region column");
  const out = {};
  for (const r of rows) {
    const scb = r[at("scb_lan")]?.trim().padStart(2, "0");
    const scope = r[at("region")]?.trim().toLowerCase();
    if (/^\d\d$/.test(scb) && /^se[0-9a-z-]*$/.test(scope || "")) out[scb] = { name: r[at("lan")]?.trim() || "", scope, status: r[at("beslut")]?.trim() || "" };
  }
  return out;
}

// The name prefix the site derives from a region: se-kal -> SE-KAL, se08 -> SE08 (CONTRIBUTING.md).
export const scopePrefix = (scope) => String(scope).toUpperCase();

// A county group's own naming format, as a prefix when its fixed head says enough ("SE-GOT-<…>" -> SE-GOT);
// a head like "SE-" or "SE" says nothing about the county and is not used.
export function namingPrefix(format) {
  const head = String(format || "").split(/[{<[]/)[0].replace(/-+$/, "");
  return head.length >= 4 ? head.toUpperCase() : null;
}

export function buildRules({ counties, regioner, radio, iatas, observerPreset, generated = new Date().toISOString() }) {
  if (!radio || !["freq", "bw", "sf", "cr"].every((k) => Number.isFinite(radio[k]))) throw new Error("no params.radio (freq, bw, sf, cr) in the config");
  const out = {};
  for (const c of [...counties].sort((a, b) => a.scb.localeCompare(b.scb))) {
    const reg = regioner[c.scb];
    if (!reg) throw new Error(`county ${c.scb}: not in regioner.csv`);
    const iata = c.iata || iatas?.[c.scb] || null;
    if (!iata) throw new Error(`county ${c.scb}: no Observer map code (params.observer.iatas or iata in the county file)`);
    const extra = (c.regions_extra || []).map((r) => ({ scope: r.scope.toLowerCase(), note: r.note || "", ...(r.note_en ? { note_en: r.note_en } : {}) }));
    const prefixes = [...new Set([scopePrefix(reg.scope), `SE${c.scb}`, namingPrefix(c.naming?.format)].filter(Boolean))];
    out[c.scb] = {
      name: reg.name,
      short: c.short,
      scope: reg.scope,
      scope_status: reg.status,
      iata: String(iata).toUpperCase(),
      home_regions: [reg.scope, ...extra.map((r) => r.scope)],
      municipality_prefix: `se${c.scb}`,
      regions_extra: extra,
      name_prefixes: prefixes,
      naming: c.naming ? { format: c.naming.format, ...(c.naming.format_en ? { format_en: c.naming.format_en } : {}),
        ...(c.naming.example ? { example: c.naming.example } : {}), ...(c.naming.group ? { group: c.naming.group } : {}) } : null,
    };
  }
  return {
    format: FORMAT,
    generated,
    source: SOURCE,
    national: { radio: { preset: radio.preset || "", freq: radio.freq, bw: radio.bw, sf: radio.sf, cr: radio.cr }, ...NATIONAL,
      observer_presets: [...new Set([observerPreset, COMMAND_PRESET].filter(Boolean).map((p) => String(p).toLowerCase()))] },
    checks: CHECKS,
    never_checked: NEVER_CHECKED,
    counties: out,
  };
}

export function readCounties(dir = join(ROOT, "data", "lan")) {
  return readdirSync(dir).filter((f) => f.endsWith(".toml")).sort().map((f) => parse(readFileSync(join(dir, f), "utf8")));
}

function hugoJson(args) {
  return execFileSync("hugo", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

// The template module's own copy of regioner.csv, found through `hugo config mounts`.
export function templateRegioner() {
  const text = hugoJson(["config", "mounts"]);
  const dir = [...text.matchAll(/"dir":\s*"([^"]*meshcore-regional-template[^"]*)"/g)].map((m) => m[1])[0];
  if (!dir) throw new Error("the template module was not found in hugo config mounts");
  return readFileSync(join(dir, "assets", "meshcore-se-regioner", "regioner.csv"), "utf8");
}

async function regionerCsv(file) {
  if (file) return readFileSync(file, "utf8");
  try {
    const r = await fetch(REGIONER_URL, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.text();
  } catch (e) {
    console.warn(`node-rules: regioner.csv from GitHub failed (${e.message}); the template's copy instead`);
    return templateRegioner();
  }
}

async function main(argv) {
  const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
  const config = JSON.parse(opt("--config") ? readFileSync(opt("--config"), "utf8") : hugoJson(["config", "--format", "json"]));
  const rules = buildRules({
    counties: readCounties(),
    regioner: readRegioner(await regionerCsv(opt("--regioner"))),
    radio: config.params?.radio,
    iatas: config.params?.observer?.iatas,
    observerPreset: config.params?.observer?.preset,
  });
  const out = opt("--out") || join(ROOT, "static", "data", "node-rules.json");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(rules, null, 1)}\n`);
  console.log(`node-rules: ${Object.keys(rules.counties).length} counties to ${out}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((e) => { console.error(`node-rules: ${e.message}`); process.exit(1); });
}
