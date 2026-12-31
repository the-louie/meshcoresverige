// The county files' TOML: the small subset data/lan/*.toml use, read strictly (an unknown key or table,
// or a value of the wrong kind, is refused). Shared by the files' test (tests/lan.test.mjs) and the node
// rule set's generator (scripts/node-rules.mjs).
const TOP = { scb: "s", slug: "s", short: "s", site: "s", checked: "d", iata: "s", center: "a", zoom: "n", place: "s", meshmapper: "s", text: "s", text_en: "s", text_by: "s", community: "link", naming: "naming" };
const TABLES = {
  channels: { name: "s", purpose: "s", purpose_en: "s", note: "s", note_en: "s" },
  groups: { name: "s", url: "s", short: "s", discord: "s" },
  communities: { name: "s", url: "s" },
  wanted: { name: "s", lat: "n", lon: "n", note: "s", note_en: "s" },
  regions_extra: { scope: "s", note: "s", note_en: "s", source: "s", group: "s" },
};

export function parse(src) {
  const out = {};
  let cur = out, schema = TOP, where = "top";
  src.split("\n").forEach((raw, i) => {
    const line = raw.replace(/\s+#.*$/, "").replace(/^#.*$/, "").trim();
    if (!line) return;
    const t = line.match(/^\[\[(\w+)\]\]$/);
    if (t) {
      if (!TABLES[t[1]]) throw new Error(`line ${i + 1}: unknown table [[${t[1]}]]`);
      (out[t[1]] ||= []).push((cur = {}));
      schema = TABLES[t[1]]; where = t[1];
      return;
    }
    const m = line.match(/^(\w+)\s*=\s*(.+)$/);
    if (!m) throw new Error(`line ${i + 1}: not key = value`);
    const [, k, v] = m;
    const type = schema[k];
    if (!type) throw new Error(`line ${i + 1}: unknown key "${k}" in ${where}`);
    if (k in cur) throw new Error(`line ${i + 1}: "${k}" twice`);
    if (type === "s") { if (!/^"([^"\\]|\\.)*"$/.test(v)) throw new Error(`line ${i + 1}: ${k} must be a "string"`); cur[k] = JSON.parse(v); }
    else if (type === "n") { if (!/^-?\d+(\.\d+)?$/.test(v)) throw new Error(`line ${i + 1}: ${k} must be a number`); cur[k] = Number(v); }
    else if (type === "d") { if (!/^\d{4}-\d\d-\d\d$/.test(v)) throw new Error(`line ${i + 1}: ${k} must be a date YYYY-MM-DD`); cur[k] = v; }
    else if (type === "link") {
      const l = v.match(/^\{\s*name\s*=\s*("(?:[^"\\]|\\.)*")\s*,\s*url\s*=\s*("(?:[^"\\]|\\.)*")\s*\}$/);
      if (!l) throw new Error(`line ${i + 1}: ${k} must be { name = "…", url = "…" }`);
      cur[k] = { name: JSON.parse(l[1]), url: JSON.parse(l[2]) };
    }
    else if (type === "naming") {
      // { format = "…", format_en = "…", example = "…", source = "…", group = "…" }: only these keys, strings only.
      const body = v.match(/^\{(.*)\}$/);
      if (!body) throw new Error(`line ${i + 1}: ${k} must be { format = "…", … }`);
      cur[k] = {};
      for (const part of body[1].matchAll(/\s*(\w+)\s*=\s*("(?:[^"\\]|\\.)*")\s*(,|$)/g)) {
        if (!["format", "format_en", "example", "source", "group"].includes(part[1])) throw new Error(`line ${i + 1}: unknown key "${part[1]}" in ${k}`);
        cur[k][part[1]] = JSON.parse(part[2]);
      }
      if (!cur[k].format) throw new Error(`line ${i + 1}: ${k} needs a format`);
    }
    else if (type === "a") { if (!/^\[\s*(-?\d+(\.\d+)?\s*(,\s*-?\d+(\.\d+)?\s*)*)?\]$/.test(v)) throw new Error(`line ${i + 1}: ${k} must be [numbers]`); cur[k] = JSON.parse(v); }
  });
  return out;
}
