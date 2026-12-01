// Multiworld Wheel vote overlay. Shows a Vote pill while voting is open; the panel lists every
// game the streamer sent, with category tabs and search. Each viewer has 1-5 votes (the
// streamer sets it), each on a different game; tapping one of your games takes that vote back.
const SERVER = window.MW_SERVER;
const CATS = [
  { id: "s", name: "Short", color: "--short" },
  { id: "l", name: "Long", color: "--long" },
  { id: "f", name: "Fun", color: "--fun" },
  { id: "m", name: "Meme", color: "--meme" },
  { id: "o", name: "Other", color: "--muted" },  // games viewers typed in
];
// The streamer's list plus any games viewers suggested this round (only when suggestions are on)
function allGames() {
  if (!state) return [];
  const listed = new Set(state.games.map(g => g.name));
  const extra = new Set([...Object.keys(counts), ...myVotes].filter(n => !listed.has(n)));
  return [...state.games, ...[...extra].sort((a, b) => a.localeCompare(b)).map(name => ({ name, cat: "o" }))];
}
const $ = (id) => document.getElementById(id);

let auth = null, state = null, myVotes = [], counts = {}, panelOpen = false, busy = false;
let catFilter = "all";
// component.html: the box viewers open from the extension's icon; always showing the panel
const embedded = document.body.classList.contains("embedded");
if (embedded) panelOpen = true;

function msg(text, kind = "") { const el = $("msg"); el.textContent = text; el.className = "msg" + (kind ? " " + kind : ""); }
const loggedIn = () => String(auth?.userId || "").startsWith("U");
const isOpen = () => !!state && state.open && (!state.endsAt || Date.now() < state.endsAt);
const maxVotes = () => state?.maxVotes || 1;

async function call(path, init = {}) {
  const r = await fetch(SERVER + path, { ...init, headers: { Authorization: "Bearer " + auth.token, "Content-Type": "application/json" } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || "The vote server didn't answer.");
  return body;
}

async function refresh() {
  if (!auth) return;
  try {
    const b = await call("/viewer/state");
    applyState(b.state);
    myVotes = b.myVotes || []; counts = b.tally || {};
    render();
    lastError = "";
  } catch (e) {
    lastError = e.message === "Not signed by Twitch"
      ? "The vote server rejected Twitch's sign-in. The streamer's EXT_SECRET setting doesn't match the extension."
      : e.message;
    render();
  }
}
let lastError = "";

function applyState(next) {
  const wasOpen = isOpen();
  const newRound = state && next.round !== state.round;
  state = { ...(state || {}), ...next };
  if (newRound) { myVotes = []; counts = {}; msg(""); }
  // voting just opened: pop the panel open once; closing it keeps it closed until the next round
  if (isOpen() && (!wasOpen || newRound)) panelOpen = true;
}

function fmt(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function subtitle() {
  if (!isOpen()) return "Voting is closed.";
  if (!loggedIn()) return "Log in to Twitch to vote.";
  const n = maxVotes(), left = n - myVotes.length;
  if (n === 1) return myVotes.length ? "Tap another game to move your vote." : "Pick one game.";
  return left > 0 ? `${left} of ${n} votes left. Tap one of yours to take it back.` : `All ${n} votes used. Another pick replaces your oldest.`;
}

function renderCats() {
  const games = allGames();
  const present = CATS.filter(c => games.some(g => g.cat === c.id));
  const box = $("cats"); box.textContent = "";
  box.hidden = present.length < 2;
  if (catFilter !== "all" && !present.some(c => c.id === catFilter)) catFilter = "all";
  for (const c of [{ id: "all", name: "All" }, ...present]) {
    const b = document.createElement("button"); b.type = "button"; b.setAttribute("role", "tab");
    b.textContent = c.name;
    if (c.color) b.style.setProperty("--c", `var(${c.color})`);
    b.setAttribute("aria-selected", String(catFilter === c.id));
    b.onclick = () => { catFilter = c.id; render(); };
    box.appendChild(b);
  }
}

function render() {
  const open = isOpen();
  const haveList = !!state && (state.games?.length || 0) > 0;
  $("pill").hidden = !haveList || !open || panelOpen;
  $("pilltext").textContent = myVotes.length
    ? (maxVotes() === 1 ? `You voted: ${myVotes[0]}` : `Your votes: ${myVotes.length} of ${maxVotes()}`)
    : "Vote for the next game";
  $("panel").hidden = embedded ? false : (!haveList || !panelOpen);
  if (embedded && !haveList) {
    $("sub").textContent = lastError || (auth ? "No vote is running right now. Check back when the streamer starts one." : "Loading…");
    $("timer").textContent = ""; $("search").hidden = true; $("cats").hidden = true; $("games").textContent = "";
    return;
  }
  if (!haveList || !panelOpen) return;

  $("sub").textContent = subtitle();
  renderAnon();
  renderMine();
  $("suggest").hidden = !state.allowCustom || !open || !loggedIn();
  $("suggest").querySelector("button").disabled = busy;
  $("timer").textContent = open && state.endsAt ? fmt(state.endsAt - Date.now()) : "";
  $("search").hidden = state.games.length < 8;
  // the channel ID note is only for setting up; once the list loads the broadcaster doesn't need it
  if (embedded) $("chanid").hidden = true;
  renderCats();

  const q = $("search").value.trim().toLowerCase();
  const list = allGames().filter(g => (catFilter === "all" || g.cat === catFilter) && (!q || g.name.toLowerCase().includes(q)));
  const ul = $("games"); ul.textContent = "";
  if (!list.length) {
    const li = document.createElement("li"); li.className = "empty";
    li.textContent = q ? `No games match "${$("search").value.trim()}".` : "No games in this category.";
    ul.appendChild(li);
  }
  for (const g of list) {
    const mine = myVotes.includes(g.name);
    const li = document.createElement("li");
    const b = document.createElement("button"); b.type = "button";
    b.className = "game" + (mine ? " mine" : "");
    const cat = CATS.find(c => c.id === g.cat);
    if (cat) b.style.setProperty("--c", `var(${cat.color})`);
    b.innerHTML = '<span class="name"></span><span class="cat"></span><span class="count"></span>';
    b.querySelector(".name").textContent = g.name;
    b.querySelector(".cat").textContent = (cat ? cat.name : "") + (mine ? (cat ? " · " : "") + "your vote" : "");
    b.querySelector(".count").textContent = counts[g.name] ? String(counts[g.name]) : "";
    b.setAttribute("aria-pressed", String(mine));
    b.disabled = !open || !loggedIn() || busy;  // a full ballot still takes picks: the oldest makes way
    b.onclick = () => vote(g.name);
    li.appendChild(b); ul.appendChild(li);
  }
}

// ---------- the viewer's name ----------
// Twitch only tells an extension who a viewer is once they press Share in Twitch's own
// dialog (Twitch.ext.actions.requestIdShare). Then viewer.id is set and the name is looked
// up from Twitch; it goes with each vote so the streamer sees who voted for what.
let myName = "", nameLookup = null;
const shared = () => !!Twitch.ext.viewer.id;
async function loadName() {
  if (!shared() || myName || nameLookup || !auth?.helixToken) return;
  nameLookup = (async () => {
    try {
      const r = await fetch("https://api.twitch.tv/helix/users?id=" + encodeURIComponent(Twitch.ext.viewer.id), {
        headers: { "Client-Id": auth.clientId, Authorization: "Extension " + auth.helixToken },
      });
      const b = await r.json();
      myName = b.data?.[0]?.display_name || "";
      // they unticked "Vote anonymously" before sharing: votes already made get the name too
      if (myName && !wantAnon) syncName();
    } catch { /* the votes still count, just without a name */ }
    nameLookup = null;
    render();
  })();
}

// "Vote anonymously" tick box. Ticked (the default): votes go without a name. Unticked: the
// first time, Twitch asks the viewer to share their identity; then the name goes with every
// vote, including ones already made. Ticking it again takes the name off them.
// Named by default: anonymous only for a viewer who ticked the box themselves. The key changed
// from "mw-anon" when named became the default, so earlier ticks (from the old default) reset once.
let wantAnon = false;
try { wantAnon = localStorage.getItem("mw-anon-2") === "1"; } catch { /* stays named */ }
const anonymous = () => wantAnon || !shared() || !myName;
function syncName() {
  if (!myVotes.length) return;
  call("/viewer/name", { method: "POST", body: JSON.stringify(anonymous() ? { anonymous: true } : { name: myName }) }).catch(() => {});
}
function renderAnon() {
  $("anonrow").hidden = !loggedIn() || !isOpen();
  $("anon").checked = wantAnon;
  $("anonnote").textContent = wantAnon ? "" : myName ? `(voting as ${myName})` : shared() ? "" : "(Twitch asks to share your name when you vote)";
}
$("anon").onchange = () => {
  wantAnon = $("anon").checked;
  try { localStorage.setItem("mw-anon-2", wantAnon ? "1" : "0"); } catch { /* this visit only */ }
  if (!wantAnon && !shared()) {
    // Twitch's own sharing box; if they say yes, onAuthorized runs again and loadName finishes the job
    try { Twitch.ext.actions.requestIdShare(); } catch { msg("Twitch didn't open the sharing box. Try again.", "err"); }
  } else syncName();
  render();
};
// Typing a suggestion switches "Vote anonymously" off, whatever it was: suggestions always
// show who made them, so the box is unticked the moment the first letter goes in
$("suggestname").addEventListener("input", () => {
  if (!$("suggestname").value.trim() || !wantAnon) return;
  $("anon").checked = false;
  $("anon").onchange();
});

// "Your votes" at the top of the box: each picked game with an x that takes the vote back
function renderMine() {
  const box = $("mine"); box.textContent = "";
  box.hidden = !myVotes.length || !isOpen();
  if (box.hidden) return;
  const lbl = document.createElement("span"); lbl.className = "lbl";
  lbl.textContent = maxVotes() > 1 ? `Your votes (${myVotes.length}/${maxVotes()})` : "Your vote";
  box.appendChild(lbl);
  for (const g of myVotes) {
    const chip = document.createElement("span"); chip.className = "mypick";
    const name = document.createElement("span"); name.textContent = g; chip.appendChild(name);
    const x = document.createElement("button"); x.type = "button"; x.textContent = "×";
    x.title = `Remove your vote for ${g}`; x.setAttribute("aria-label", `Remove your vote for ${g}`);
    x.disabled = busy;
    x.onclick = () => vote(g);   // voting for one of your own games takes it back
    chip.appendChild(x); box.appendChild(chip);
  }
}

// showName: a suggestion always carries the viewer's name (the server refuses it otherwise)
async function vote(name, showName = false) {
  if (busy) return;
  // named by default: the first vote of a viewer who hasn't shared their name opens Twitch's
  // sharing box (it has to come from a tap); the vote still counts, and gets the name once allowed
  if (!wantAnon && !shared()) { try { Twitch.ext.actions.requestIdShare(); } catch { /* counted without a name */ } }
  const removing = myVotes.includes(name);
  busy = true; msg(removing ? "Taking your vote back…" : "Sending your vote…"); render();
  try {
    const b = await call("/viewer/vote", { method: "POST", body: JSON.stringify({ game: name, name: (showName || !anonymous()) ? myName : "" }) });
    myVotes = b.myVotes || []; counts = b.tally || {};
    msg(removing ? `Took your vote off ${name}.` : `Voted for ${name}.`, "ok");
  } catch (e) { msg(e.message, "err"); }
  busy = false; render();
}

$("pill").onclick = () => { panelOpen = true; render(); refresh(); };
$("close").onclick = () => { panelOpen = false; render(); };
$("search").oninput = render;
// A typed-in game: the server tidies the name and matches it to a listed game or an earlier
// suggestion, so "warioware" and "WarioWare" end up as one game
$("suggest").addEventListener("submit", async (e) => {
  e.preventDefault();
  const typed = $("suggestname").value.trim();
  if (!typed) return;
  // suggestions are never anonymous: the viewer has to have shared their name with the extension
  if (!shared()) {
    msg("Suggestions show your name. Allow it in Twitch's box, then press Vote again.");
    try { Twitch.ext.actions.requestIdShare(); } catch { msg("Twitch didn't open the sharing box. Try again.", "err"); }
    return;
  }
  if (!myName) { loadName(); msg("Getting your Twitch name… press Vote again in a moment."); return; }
  const before = myVotes.length;
  await vote(typed, true);
  if (myVotes.length !== before || myVotes.some(n => n.toLowerCase() === typed.toLowerCase())) {
    $("suggestname").value = "";
    catFilter = "all"; render();
  }
});

// countdown, and closing the vote when the timer runs out
setInterval(() => {
  if (!state || !state.endsAt) return;
  if (state.open && Date.now() >= state.endsAt + 200 && !state._expired) { state._expired = true; render(); return; }
  if (!$("panel").hidden) $("timer").textContent = isOpen() ? fmt(state.endsAt - Date.now()) : "";
}, 500);

Twitch.ext.onAuthorized((a) => {
  const first = !auth;
  auth = a;
  if (first) refresh();
  loadName();  // runs again after the viewer shares their identity (Twitch calls this again)
  if (Twitch.ext.viewer.role === "broadcaster") {
    $("chanid").hidden = false;
    $("chanid").textContent = `Your channel ID (for the wheel page): ${a.channelId}`;
  }
});
// The streamer changed something: the message has the voting state; the list is fetched
Twitch.ext.listen("broadcast", (_target, _type, message) => {
  try {
    const m = JSON.parse(message);
    if (m.type !== "state") return;
    applyState({ open: m.open, endsAt: m.endsAt, round: m.round, maxVotes: m.maxVotes, allowCustom: !!m.allowCustom });
    render();
    // spread the refetch over a couple of seconds so every viewer doesn't hit the server at once
    setTimeout(refresh, Math.random() * 2500);
  } catch { /* ignore anything else */ }
});
render();  // the component shows its box straight away, before Twitch has signed us in
// a slow safety refresh, in case a broadcast is missed
setInterval(() => { if (auth && (isOpen() || panelOpen)) refresh(); }, 30000);
