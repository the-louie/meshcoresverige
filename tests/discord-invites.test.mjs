// The check of the site's Discord invites (scripts/discord-invites.mjs), without asking Discord. The answers have
// the shape Discord's lookup gave on 2026-12-31: 404 for an unknown or expired code, 200 with guild and expires_at.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { invitesIn, judge, lookup, checkInvites } from "../scripts/discord-invites.mjs";

const ok = (id, name = "Server", expires_at = null) => ({ status: 200, body: { guild: { id, name }, expires_at } });
/** A stand-in for fetch: answers by code, and notes what was asked. */
const fake = (answers, asked = []) => async (url) => {
  const code = new URL(url).pathname.split("/").pop();
  asked.push(code);
  const a = answers[code];
  if (!a) throw new Error("no network");
  return { status: a.status, json: async () => a.body };
};

test("both ways to write an invite are found, a comment is not, and a group's own is told apart", () => {
  const text = '# https://discord.gg/old\n  url = "https://discord.gg/one"\n  discord = "https://discord.com/invite/two"   # theirs\n  url = "https://example.org/discord"';
  assert.deepEqual(invitesIn(text), [{ code: "one", group: false }, { code: "two", group: true }]);
});

test("a working invite passes; dead, ending, empty and national ones do not", () => {
  assert.equal(judge(200, ok("1").body).state, "ok");
  assert.equal(judge(404, null).state, "fail");
  assert.match(judge(200, ok("1", "S", "2027-01-07T00:00:00Z").body).why, /ends 2027-01-07/);
  assert.equal(judge(200, {}).state, "fail");
  assert.equal(judge(200, ok("9").body, { group: true, national: "9" }).state, "fail");
  assert.equal(judge(200, ok("9").body, { group: false, national: "9" }).state, "ok");
});

test("a refusal or no answer says nothing about the invite", async () => {
  for (const s of [429, 500, 403, 0]) assert.equal(judge(s, null).state, "unknown");
  assert.deepEqual(await lookup("x", fake({})), { status: 0, body: null });
});

test("a run asks each code once, and one dead invite fails it", async () => {
  const files = [{ name: "hugo.toml", text: 'url = "https://discord.gg/nat"' }, { name: "13.toml", text: 'url = "https://discord.gg/nat"' }, { name: "24.toml", text: 'discord = "https://discord.gg/own"' }];
  const asked = [];
  const good = await checkInvites(files, { get: fake({ nat: ok("9"), own: ok("1") }, asked), wait: 0 });
  assert.equal(good.fail, 0);
  assert.equal(good.lines.length, 3);
  assert.deepEqual(asked, ["nat", "own"]);
  const dead = await checkInvites(files, { get: fake({ nat: ok("9"), own: { status: 404 } }), wait: 0 });
  assert.equal(dead.fail, 1);
  assert.match(dead.lines.join("\n"), /FAIL 24\.toml: Discord invite own \(the invite is dead\)/);
  const same = await checkInvites(files, { get: fake({ nat: ok("9"), own: ok("9") }), wait: 0 });
  assert.equal(same.fail, 1);
});

test("one refusal is only noted, but a run that could judge nothing fails", async () => {
  const files = [{ name: "a", text: "https://discord.gg/one" }, { name: "b", text: "https://discord.gg/two" }];
  assert.equal((await checkInvites(files, { get: fake({ one: ok("1"), two: { status: 429 } }), wait: 0 })).fail, 0);
  assert.equal((await checkInvites(files, { get: fake({}), wait: 0 })).fail, 1);
  assert.equal((await checkInvites([{ name: "a", text: "" }], { get: fake({}), wait: 0 })).fail, 1);
});

test("the site's own settings hold the national invite, which the check starts from", () => {
  assert.equal(invitesIn(readFileSync(new URL("../hugo.toml", import.meta.url), "utf8")).length > 0, true);
});
