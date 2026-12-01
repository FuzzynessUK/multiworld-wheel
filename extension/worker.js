// Multiworld Wheel - vote server for the Twitch extension (Cloudflare Worker + D1).
//
// Viewers vote from the extension overlay; the streamer's wheel page sets the game list,
// opens/closes voting, sets how many votes each viewer gets (1-5) and reads the votes.
// Votes are kept per Twitch account, per round, one row per game voted for.
//
// Worker settings (Cloudflare dashboard > the worker > Settings):
//   Bindings:  D1 database, variable name DB
//   Variables: EXT_CLIENT_ID  - the extension's Client ID (text)
//              EXT_SECRET     - the extension secret, as Twitch shows it (secret)
//              STREAMER_KEY   - any long password you make up; the wheel page sends it (secret)
// The tables are created on the first request.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Streamer-Key",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", ...CORS } });
const fail = (error, status) => json({ error }, status);

// ---------- JWT (HS256 with the extension secret) ----------
// base64 or base64url, padded or not (JWT parts come unpadded; Workers' atob insists on padding)
function b64ToBytes(s) {
  let t = s.trim().replace(/-/g, "+").replace(/_/g, "/");
  while (t.length % 4) t += "=";
  return Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
}
function bytesToB64url(buf) {
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const textToB64url = (t) => bytesToB64url(new TextEncoder().encode(t));
// What is wrong with EXT_SECRET, or null when it looks like a Twitch extension secret
// (base64 of 32 bytes: 44 characters ending in "="). Never reveals the secret itself.
function secretProblem(env) {
  const s = String(env.EXT_SECRET || "").trim();
  if (!s) return "EXT_SECRET is empty";
  const bad = s.replace(/[A-Za-z0-9+/=_-]/g, "");
  if (bad) return `EXT_SECRET has ${bad.length} character(s) that can't be in a Twitch secret (spaces, quotes or similar)`;
  try { b64ToBytes(s); } catch { return `EXT_SECRET isn't valid base64 (${s.length} characters; a Twitch secret is usually 44 ending in "=")`; }
  return null;
}
let keyPromise = null;
function hmacKey(env) {
  const problem = secretProblem(env);
  if (problem) throw new Error(problem);
  keyPromise ??= crypto.subtle.importKey("raw", b64ToBytes(env.EXT_SECRET.trim()), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"])
    .catch((e) => { keyPromise = null; throw e; });  // don't keep a failed key around
  return keyPromise;
}
async function verifyJwt(token, env) {
  const [h, p, s] = (token || "").split(".");
  if (!s) return null;
  const ok = await crypto.subtle.verify("HMAC", await hmacKey(env), b64ToBytes(s), new TextEncoder().encode(h + "." + p));
  if (!ok) return null;
  const claims = JSON.parse(new TextDecoder().decode(b64ToBytes(p)));
  if (claims.exp && claims.exp < Date.now() / 1000) return null;
  return claims;
}
async function signJwt(claims, env) {
  const head = textToB64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = textToB64url(JSON.stringify(claims));
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(env), new TextEncoder().encode(head + "." + body));
  return head + "." + body + "." + bytesToB64url(sig);
}

// WORDFILTER-START
// Short words are matched as whole words only, so titles like "Assassin's Creed" or
// "Cockatrice" pass; the longer, unambiguous ones are also caught inside other words.
const BLOCK_WORDS = new Set([
  "fuck", "fucks", "fucking", "fucked", "fucker", "fuk", "fck", "fuq", "motherfucker",
  "shit", "shits", "shitty", "bullshit", "crap", "piss", "pissed",
  "cunt", "cunts", "twat", "wank", "wanker", "bollocks", "bellend", "prick",
  "ass", "arse", "asshole", "arsehole", "bitch", "bitches", "bastard", "dick", "dicks", "cock", "cocks",
  "pussy", "tits", "titties", "boobs", "whore", "slut", "hoe", "thot",
  "porn", "porno", "sex", "nude", "nudes", "hentai", "rule34", "onlyfans", "cum", "jizz", "dildo",
  "anal", "anus", "penis", "vagina", "semen", "orgasm", "boner", "erection", "horny", "milf", "bdsm", "fetish", "incest",
  "blowjob", "handjob", "clit", "dildos", "vibrator", "nsfw", "xxx", "boob", "titty", "butthole", "buttplug", "scat",
  "rape", "raped", "rapist", "molest", "pedo", "paedo", "pedophile", "paedophile",
  "nazi", "nazis", "hitler", "kkk", "heil",
  "kys",
  "nigger", "niggers", "nigga", "niggas", "nigg", "faggot", "faggots", "fag", "fags", "dyke", "tranny",
  "retard", "retards", "retarded", "spaz", "spastic", "mong",
  "chink", "gook", "spic", "kike", "wetback", "paki", "coon", "beaner", "raghead", "towelhead", "gypo", "pikey",
]);
const BLOCK_PARTS = ["fuck", "nigg", "faggot", "motherf", "rapist", "pedophil", "paedophil", "killyourself", "hitler"];
function blockedText(text, extra = []) {
  const leet = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", "$": "s", "!": "i", "|": "i", "+": "t" };
  let s = String(text || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  s = s.replace(/[0134578@$!|+]/g, (c) => leet[c] || c).replace(/\*/g, "u");
  const words = s.split(/[^a-z]+/).filter(Boolean);
  // single letters with gaps, "f u c k", count as one word
  const runs = []; let run = "";
  for (const w of words) { if (w.length === 1) run += w; else { if (run.length > 1) runs.push(run); run = ""; } }
  if (run.length > 1) runs.push(run);
  const squash = (w) => w.replace(/(.)\1+/g, "$1");   // "fuuuck" -> "fuck"
  const mine = extra.map((w) => String(w).toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
  // also the words as typed, before the number swaps ("rule34" stays "rule34")
  const typed = String(text || "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const all = [...words, ...runs, ...typed];
  for (const w of all) {
    if (BLOCK_WORDS.has(w) || BLOCK_WORDS.has(squash(w)) || mine.includes(w)) return true;
    if (BLOCK_PARTS.some((p) => w.includes(p) || squash(w).includes(p))) return true;
  }
  const spaced = " " + words.join(" ") + " ";
  if (spaced.includes(" kill your self ") || spaced.includes(" kill yourself ")) return true;
  return mine.some((p) => p.includes(" ") && spaced.includes(" " + p + " "));
}
// WORDFILTER-END
// ---------- storage ----------
let tablesReady = false;
async function init(env) {
  if (tablesReady) return;
  await env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS state (channel TEXT PRIMARY KEY, games TEXT NOT NULL DEFAULT '[]', open INTEGER NOT NULL DEFAULT 0, ends_at INTEGER NOT NULL DEFAULT 0, round INTEGER NOT NULL DEFAULT 1, max_votes INTEGER NOT NULL DEFAULT 1)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS votes (channel TEXT NOT NULL, round INTEGER NOT NULL, user TEXT NOT NULL, game TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (channel, round, user, game))"),
  ]);
  // the voter's Twitch name, when they shared it (added after the first release)
  try { await env.DB.prepare("ALTER TABLE votes ADD COLUMN name TEXT").run(); } catch { /* already there */ }
  // 1 on the vote that suggested a game: it keeps its name even if the viewer goes anonymous later
  try { await env.DB.prepare("ALTER TABLE votes ADD COLUMN suggested INTEGER NOT NULL DEFAULT 0").run(); } catch { /* already there */ }
  // whether viewers may type in games that aren't on the list (added later too)
  try { await env.DB.prepare("ALTER TABLE state ADD COLUMN allow_custom INTEGER NOT NULL DEFAULT 0").run(); } catch { /* already there */ }
  // the streamer's own extra blocked words, a JSON list (added later too)
  try { await env.DB.prepare("ALTER TABLE state ADD COLUMN blocked TEXT NOT NULL DEFAULT '[]'").run(); } catch { /* already there */ }
  tablesReady = true;
}
async function getState(env, channel) {
  const row = await env.DB.prepare("SELECT games, open, ends_at, round, max_votes, allow_custom, blocked FROM state WHERE channel = ?").bind(channel).first();
  return row
    ? { games: JSON.parse(row.games), open: !!row.open, endsAt: row.ends_at, round: row.round, maxVotes: row.max_votes, allowCustom: !!row.allow_custom, blocked: JSON.parse(row.blocked || "[]") }
    : { games: [], open: false, endsAt: 0, round: 1, maxVotes: 1, allowCustom: false, blocked: [] };
}
const normGame = (s) => String(s).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "");
// A typed-in game: tidied, and spelled like a listed game or an earlier suggestion when it is the
// same one. isNew: nobody has voted for it yet this round (a fresh suggestion).
async function resolveGame(env, channel, st, typed) {
  const text = String(typed || "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
  const key = normGame(text);
  if (key.length < 2) return null;
  const listed = st.games.find((g) => normGame(g.name) === key);
  if (listed) return { name: listed.name, isNew: false };
  const { results } = await env.DB.prepare("SELECT DISTINCT game FROM votes WHERE channel = ? AND round = ?").bind(channel, st.round).all();
  const earlier = results.map((r) => r.game).find((g) => normGame(g) === key);
  return earlier ? { name: earlier, isNew: false } : { name: text, isNew: true };
}
async function myVotes(env, channel, round, user) {
  const { results } = await env.DB.prepare("SELECT game FROM votes WHERE channel = ? AND round = ? AND user = ? ORDER BY at").bind(channel, round, user).all();
  return results.map((r) => r.game);
}
async function tally(env, channel, round) {
  const { results } = await env.DB.prepare("SELECT game, COUNT(*) AS n FROM votes WHERE channel = ? AND round = ? GROUP BY game").bind(channel, round).all();
  return Object.fromEntries(results.map((r) => [r.game, r.n]));
}
const isOpen = (st) => st.open && (!st.endsAt || Date.now() < st.endsAt);

// Tell every open overlay that the list or voting state changed (Twitch Extension PubSub).
// The game list itself is not in the message (PubSub caps a message at 5 KB); overlays fetch it.
async function broadcast(env, channel, st) {
  try {
    const jwt = await signJwt({
      exp: Math.floor(Date.now() / 1000) + 60, user_id: channel, role: "external", channel_id: channel,
      pubsub_perms: { send: ["broadcast"] },
    }, env);
    await fetch("https://api.twitch.tv/helix/extensions/pubsub", {
      method: "POST",
      headers: { Authorization: "Bearer " + jwt, "Client-Id": env.EXT_CLIENT_ID, "Content-Type": "application/json" },
      body: JSON.stringify({ target: ["broadcast"], broadcaster_id: channel, is_global_broadcast: false, message: JSON.stringify({ type: "state", open: st.open, endsAt: st.endsAt, round: st.round, maxVotes: st.maxVotes, allowCustom: st.allowCustom, count: st.games.length }) }),
    });
  } catch { /* overlays still pick it up on their next refresh */ }
}

// ---------- routes ----------
async function viewer(request, env, path) {
  const claims = await verifyJwt((request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, ""), env);
  if (!claims?.channel_id) return fail("Not signed by Twitch", 401);
  const channel = claims.channel_id;
  // The opaque id is stable per account whether or not the viewer shared their identity, so
  // sharing later doesn't split their votes. Their name is kept only once they've shared
  // (user_id is then in the signed token); the name itself comes from the overlay.
  const user = claims.opaque_user_id;
  const nameOf = (body) => (claims.user_id ? String(body?.name || "").replace(/[^\p{L}\p{N}_ .-]/gu, "").trim().slice(0, 25) || null : null);
  const st = await getState(env, channel);

  if (path === "/viewer/state" && request.method === "GET") {
    return json({ state: { ...st, blocked: undefined }, myVotes: await myVotes(env, channel, st.round, user), tally: await tally(env, channel, st.round) });
  }
  // Tapping a game votes for it; tapping one already voted for takes the vote back.
  // A viewer holds at most maxVotes votes, each on a different game.
  if (path === "/viewer/vote" && request.method === "POST") {
    if (!String(claims.opaque_user_id || "").startsWith("U")) return fail("Log in to Twitch to vote.", 403);
    if (!isOpen(st)) return fail("Voting is closed.", 409);
    const body = await request.json().catch(() => ({}));
    const name = nameOf(body);
    let game = body.game, suggested = 0;
    if (!st.games.some((g) => g.name === game)) {
      // not on the list: a suggestion (when the streamer allows them) or a vote for someone else's suggestion
      if (!st.allowCustom) return fail("That game isn't on the list.", 400);
      const found = await resolveGame(env, channel, st, game);
      if (!found) return fail("Type the game's name.", 400);
      if (found.isNew) {
        // a fresh suggestion: checked against the word filter, and never anonymous
        if (blockedText(found.name, st.blocked)) return fail("That suggestion isn't allowed.", 400);
        if (!name) return fail("Suggestions show your name. Untick Vote anonymously to suggest a game.", 403);
      }
      game = found.name;
      if (found.isNew) suggested = 1;
    }
    const mine = await myVotes(env, channel, st.round, user);
    if (mine.includes(game)) {
      await env.DB.prepare("DELETE FROM votes WHERE channel = ? AND round = ? AND user = ? AND game = ?").bind(channel, st.round, user, game).run();
    } else {
      // all votes used: the new one replaces the viewer's oldest (mine is oldest first)
      const drop = mine.slice(0, Math.max(0, mine.length - st.maxVotes + 1));
      await env.DB.batch([
        ...drop.map((g) => env.DB.prepare("DELETE FROM votes WHERE channel = ? AND round = ? AND user = ? AND game = ?").bind(channel, st.round, user, g)),
        env.DB.prepare("INSERT INTO votes (channel, round, user, game, at, name, suggested) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(channel, st.round, user, game, Date.now(), name, suggested),
      ]);
    }
    return json({ myVotes: await myVotes(env, channel, st.round, user), tally: await tally(env, channel, st.round) });
  }
  // The viewer shared their identity after voting: put their name on the votes they have
  if (path === "/viewer/name" && request.method === "POST") {
    // ...or ticked "Vote anonymously" again: take the name off
    const body = await request.json().catch(() => ({}));
    const name = body.anonymous ? null : nameOf(body);
    if (name) await env.DB.prepare("UPDATE votes SET name = ? WHERE channel = ? AND round = ? AND user = ?").bind(name, channel, st.round, user).run();
    // going anonymous takes the name off votes, but never off a game they suggested
    else if (body.anonymous) await env.DB.prepare("UPDATE votes SET name = NULL WHERE channel = ? AND round = ? AND user = ? AND suggested = 0").bind(channel, st.round, user).run();
    return json({ ok: true, named: !!name });
  }
  return fail("Not found", 404);
}

async function admin(request, env, path, url) {
  if (!env.STREAMER_KEY || request.headers.get("X-Streamer-Key") !== env.STREAMER_KEY) return fail("Wrong streamer key", 401);
  const channel = (url.searchParams.get("channel") || "").trim();
  if (!/^\d+$/.test(channel)) return fail("Channel ID must be a number", 400);
  const st = await getState(env, channel);

  if (path === "/admin/state" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    if (Array.isArray(body.games)) {
      st.games = body.games.slice(0, 400)
        .map((g) => ({ name: String(g.name || "").slice(0, 80), cat: String(g.cat || "").slice(0, 1) }))
        .filter((g) => g.name);
    }
    if (typeof body.open === "boolean") st.open = body.open;
    if (typeof body.endsAt === "number") st.endsAt = body.endsAt;
    if (Number.isInteger(body.maxVotes)) st.maxVotes = Math.max(1, Math.min(5, body.maxVotes));
    if (typeof body.allowCustom === "boolean") st.allowCustom = body.allowCustom;
    if (Array.isArray(body.blockedWords)) st.blocked = body.blockedWords.map((w) => String(w).slice(0, 40)).filter(Boolean).slice(0, 200);
    if (body.newRound) st.round += 1;
    await env.DB.prepare(
      "INSERT INTO state (channel, games, open, ends_at, round, max_votes, allow_custom, blocked) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(channel) DO UPDATE SET games = excluded.games, open = excluded.open, ends_at = excluded.ends_at, round = excluded.round, max_votes = excluded.max_votes, allow_custom = excluded.allow_custom, blocked = excluded.blocked"
    ).bind(channel, JSON.stringify(st.games), st.open ? 1 : 0, st.endsAt, st.round, st.maxVotes, st.allowCustom ? 1 : 0, JSON.stringify(st.blocked)).run();
    await env.DB.prepare("DELETE FROM votes WHERE channel = ? AND round < ?").bind(channel, st.round).run();
    await broadcast(env, channel, st);
    return json({ state: st });
  }
  if (path === "/admin/ballots" && request.method === "GET") {
    const { results } = await env.DB.prepare("SELECT user, game, name, at FROM votes WHERE channel = ? AND round = ?").bind(channel, st.round).all();
    return json({ round: st.round, open: isOpen(st), ballots: results });
  }
  // The streamer removes a game's votes this round (the x on the wheel page), e.g. a joke suggestion
  if (path === "/admin/remove" && request.method === "POST") {
    const { game } = await request.json().catch(() => ({}));
    const key = normGame(game || "");
    const { results } = await env.DB.prepare("SELECT DISTINCT game FROM votes WHERE channel = ? AND round = ?").bind(channel, st.round).all();
    for (const r of results) {
      if (normGame(r.game) === key) await env.DB.prepare("DELETE FROM votes WHERE channel = ? AND round = ? AND game = ?").bind(channel, st.round, r.game).run();
    }
    await broadcast(env, channel, st);  // overlays refetch, so the suggestion disappears for viewers too
    return json({ ok: true });
  }
  return fail("Not found", 404);
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    const url = new URL(request.url);
    try {
      if (!env.DB) return fail("The worker has no D1 binding called DB", 500);
      if (!env.EXT_SECRET || !env.EXT_CLIENT_ID) return fail("EXT_SECRET or EXT_CLIENT_ID is not set", 500);
      await init(env);
      if (url.pathname.startsWith("/viewer/")) return await viewer(request, env, url.pathname);
      if (url.pathname.startsWith("/admin/")) return await admin(request, env, url.pathname, url);
      if (url.pathname === "/") return json({ ok: true, service: "Multiworld Wheel votes", version: 8 });
      // settings check, safe to open in a browser: says what is wrong, never shows a value
      if (url.pathname === "/check") {
        const s = String(env.EXT_SECRET || "").trim();
        return json({
          version: 8,
          database: !!env.DB,
          clientId: env.EXT_CLIENT_ID ? `${String(env.EXT_CLIENT_ID).trim().length} characters` : "missing",
          secret: secretProblem(env) || `looks right (${s.length} characters)`,
          streamerKey: env.STREAMER_KEY ? "set" : "missing",
        });
      }
      return fail("Not found", 404);
    } catch (e) {
      return fail("Server error: " + (e?.message || e), 500);
    }
  },
};
