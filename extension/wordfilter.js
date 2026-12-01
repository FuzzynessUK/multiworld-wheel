// Word filter for games people type in (extension suggestions and chat votes for games that
// aren't in the library). Shared text: worker.js and the wheel page each carry a copy of this
// block, between the WORDFILTER markers; tools keep them identical.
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
