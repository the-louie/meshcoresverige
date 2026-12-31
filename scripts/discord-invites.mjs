// Do the Discord invites on the site still work? discord.gg answers 200 for a dead invite too, so each
// code is asked for in Discord's own public lookup, which needs no login and joins nothing (CONTENT-SV-50).
export const LOOKUP = "https://discord.com/api/v10/invites/";

/** Every invite in a text: [{code, group}], group = the text's `discord = "…"` key, a group's own server. */
export function invitesIn(text) {
  const out = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/^\s*#.*$/, "");
    for (const m of line.matchAll(/https:\/\/(?:discord\.gg|discord\.com\/invite)\/([A-Za-z0-9-]+)/g)) {
      out.push({ code: m[1], group: /^\s*discord\s*=/.test(line) });
    }
  }
  return out;
}

/** What the lookup's answer says: {state: "ok" | "fail" | "unknown", why}. `national` is Sweden Mesh's server id. */
export function judge(status, body, { group = false, national = "" } = {}) {
  if (status === 404) return { state: "fail", why: "the invite is dead" };
  if (status !== 200) return { state: "unknown", why: `Discord answered ${status}` };
  if (!body?.guild?.id) return { state: "fail", why: "the invite leads to no server" };
  if (body.expires_at) return { state: "fail", why: `the invite ends ${body.expires_at}` };
  if (group && body.guild.id === national) return { state: "fail", why: "leads to Sweden Mesh, not to a server of the group's own" };
  return { state: "ok", why: body.guild.name };
}

/** One code's answer; no answer at all is status 0. */
export async function lookup(code, get = fetch) {
  try {
    const r = await get(`${LOOKUP}${code}?with_expiration=true`, { signal: AbortSignal.timeout(20000), headers: { "User-Agent": "meshcore-swe link check" } });
    return { status: r.status, body: r.status === 200 ? await r.json() : null };
  } catch { return { status: 0, body: null }; }
}

/** Checks files [{name, text}], the first one holding the national invite. Returns {lines, fail}. */
export async function checkInvites(files, { get = fetch, wait = 1000 } = {}) {
  const lines = [], asked = new Map();
  const ask = async (code) => {
    if (!asked.has(code)) {
      if (asked.size && wait) await new Promise((r) => setTimeout(r, wait));
      asked.set(code, await lookup(code, get));
    }
    return asked.get(code);
  };
  let national = "", fail = 0, judged = 0;
  for (const [i, f] of files.entries()) {
    for (const { code, group } of invitesIn(f.text)) {
      const { status, body } = await ask(code);
      if (i === 0 && !national) national = body?.guild?.id || "";
      const { state, why } = judge(status, body, { group, national });
      if (state === "fail") fail = 1;
      if (state !== "unknown") judged++;
      lines.push(`${{ ok: "ok  ", fail: "FAIL", unknown: "??  " }[state]} ${f.name}: Discord invite ${code} (${why})`);
    }
  }
  // Nothing judged is no result, never a pass: Discord refused us, or the invites moved.
  if (!judged) { fail = 1; lines.push("FAIL no Discord invite could be checked"); }
  return { lines, fail };
}
