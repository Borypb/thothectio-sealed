// Cotes des cartes Pokémon japonaises : TCGplayer « Pokemon Japan » (TCGCSV, catégorie 85), prix du marché en $.
// Le guide de prix de Cardmarket mélange les langues, et TCGdex ne donne aucune cote pour le japonais : sans ce fichier,
// les cartes japonaises de l'app n'ont pas de cote (demande de l'auteur, 11/12/2026).
//
// Extensions : celles de TCGdex (data-asia, cartes japonaises) et celles du site officiel publiées par jp-cards.mjs
// (cards/pokemon-ja/index.json), rapprochées des extensions TCGplayer par leur code (abréviation TCGCSV : « M2 »,
// « m1S », « SV9 », « S12a »…), sans tenir compte de la casse. Cartes d'avant DP (1996-2006) : produits trouvés par
// pokemon-ja-tcgplayer.mjs (cards/pokemon-ja-tcgplayer.json).
// Carte → produit : numéro imprimé (« 001/080 » → 1). Plusieurs produits pour un numéro (miroirs Poké Ball / Master
// Ball, tampons) : celui dont le nom n'a pas de précision entre parenthèses ; sinon pas de cote (pas de cote fausse).
//
// Sortie : cards/pokemon-ja-prices.json
//   { updatedAt, sets: { M2: { "1": { n: 0.12, h: 0.5, l: 0.05 } } } } — clé : numéro sans zéros (« 001 » → « 1 »),
//   n : Normal, h : Holofoil, r : Reverse Holofoil (prix du marché, sinon prix médian), l : plus bas prix proposé.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getJson, readJson, writeJson } from "./lib.mjs";

const TCGCSV = "https://tcgcsv.com/tcgplayer/85";
const REPO = "https://github.com/tcgdex/cards-database.git";
const DIR = process.env.TCGDEX_DB ?? "/tmp/tcgdex-cards-database";
const OUT = "cards/pokemon-ja-prices.json";
/** cartes d'avant DP : produits déjà trouvés par pokemon-ja-tcgplayer.mjs */
const VINTAGE = "cards/pokemon-ja-tcgplayer.json";
const BEFORE = "2006-10-01";

/** « 006 » → « 6 » ; « SV22 » → « SV22 » (même clé que l'app) */
const numKey = (n) => (/^\d+$/.test(n) ? String(Number(n)) : String(n).toUpperCase());
const round = (n) => (typeof n === "number" && n > 0 ? Math.round(n * 100) / 100 : undefined);

/** extensions japonaises de TCGdex : code, date, numéros des cartes (seulement celles qui ont un nom japonais) */
function tcgdexSets() {
  if (!existsSync(DIR)) execFileSync("git", ["clone", "--depth", "1", "--quiet", REPO, DIR], { stdio: "inherit" });
  const data = join(DIR, "data-asia");
  const sets = [];
  for (const serie of readdirSync(data, { withFileTypes: true })) {
    if (!serie.isDirectory()) continue;
    for (const f of readdirSync(join(data, serie.name))) {
      if (!f.endsWith(".ts")) continue;
      const src = readFileSync(join(data, serie.name, f), "utf8");
      const id = src.match(/\bid:\s*["']([^"']+)["']/)?.[1];
      const date = src.match(/\breleaseDate:\s*["'](\d{4}-\d{2}-\d{2})["']/)?.[1] ?? "";
      const dir = join(data, serie.name, f.slice(0, -3));
      if (!id || !existsSync(dir) || !/\bja:\s*["']/.test(src)) continue;
      const numbers = readdirSync(dir)
        .filter((c) => c.endsWith(".ts") && /\bja:\s*["']/.test(readFileSync(join(dir, c), "utf8")))
        .map((c) => c.slice(0, -3));
      if (numbers.length) sets.push({ id, date, numbers });
    }
  }
  return sets;
}

/** extensions du site officiel (jp-cards.mjs) : code et numéros des cartes */
async function officialSets() {
  const index = await readJson("cards/pokemon-ja/index.json", { sets: [] });
  const out = [];
  for (const s of index.sets ?? []) {
    const file = await readJson(s.file, { cards: [] });
    out.push({ id: s.code, date: s.releasedAt ?? "", numbers: (file.cards ?? []).map((c) => c.number).filter(Boolean) });
  }
  return out;
}

/** produits d'une extension TCGplayer, par numéro imprimé : le produit de base de chaque numéro, ou null si ambigu */
async function productsByNumber(gid) {
  const list = (await getJson(`${TCGCSV}/${gid}/products`).catch(() => ({ results: [] }))).results ?? [];
  const byNum = new Map();
  for (const p of list) {
    const ext = Object.fromEntries((p.extendedData ?? []).map((e) => [e.name, e.value]));
    if (!ext.Rarity) continue;
    const head = String(ext.Number ?? "").split("/")[0].trim();
    if (!head) continue;
    const k = numKey(head.replace(/^0+(?=\d)/, ""));
    (byNum.get(k) ?? byNum.set(k, []).get(k)).push(p);
  }
  const out = new Map();
  for (const [k, ps] of byNum) {
    // miroirs, tampons… : « Bulbasaur (Master Ball Mirror) » ; le produit de base n'a pas de parenthèses
    const plain = ps.filter((p) => !/[([]/.test(p.name));
    const pick = ps.length === 1 ? ps[0] : plain.length === 1 ? plain[0] : null;
    if (pick) out.set(k, pick.productId);
  }
  return out;
}

/** prix d'une extension TCGplayer : produit → { n, h, r, l } */
async function groupPrices(gid) {
  const rows = (await getJson(`${TCGCSV}/${gid}/prices`).catch(() => ({ results: [] }))).results ?? [];
  const out = new Map();
  for (const r of rows) {
    const v = round(r.marketPrice) ?? round(r.midPrice);
    const e = out.get(r.productId) ?? {};
    const sub = String(r.subTypeName ?? "").toLowerCase();
    const k = /reverse/.test(sub) ? "r" : /holo|foil/.test(sub) ? "h" : "n";
    if (v && e[k] == null) e[k] = v;
    const low = round(r.lowPrice);
    if (low && (e.l == null || low < e.l)) e.l = low;
    if (e.n != null || e.h != null || e.r != null) out.set(r.productId, e);
  }
  return out;
}

export async function pokemonJaPrices() {
  const groups = ((await getJson(`${TCGCSV}/groups`)).results ?? []).filter((g) => !/no rarity/i.test(g.name));
  const byCode = new Map();
  for (const g of groups) {
    const ab = String(g.abbreviation ?? "").trim().toLowerCase();
    if (ab) byCode.set(ab, byCode.has(ab) ? null : g.groupId);
  }
  const sets = [...tcgdexSets(), ...(await officialSets())];
  const vintage = (await readJson(VINTAGE, { sets: {} })).sets ?? {};
  // produit TCGplayer de chaque carte, et extensions TCGplayer dont il faut les prix
  const pids = new Map();
  const wanted = new Set();
  for (const s of sets) {
    if (pids.has(s.id)) continue;
    const map = new Map();
    if (s.date && s.date < BEFORE) {
      for (const [n, pid] of Object.entries(vintage[s.id] ?? {})) map.set(n, pid);
    } else {
      const gid = byCode.get(s.id.toLowerCase());
      if (!gid) continue;
      const products = await productsByNumber(gid);
      for (const n of s.numbers) {
        const pid = products.get(numKey(String(n).replace(/^0+(?=\d)/, "")));
        if (pid) map.set(numKey(String(n).replace(/^0+(?=\d)/, "")), pid);
      }
      if (map.size) wanted.add(gid);
    }
    if (map.size) pids.set(s.id, map);
  }
  // cartes anciennes : leurs produits sont dans les extensions TCGplayer d'avant 2007
  if (Object.keys(vintage).length) for (const g of groups) if (String(g.publishedOn) < "2007-01-01") wanted.add(g.groupId);
  const prices = new Map();
  for (const gid of wanted) for (const [pid, e] of await groupPrices(gid)) prices.set(pid, e);

  const out = {};
  let cards = 0;
  for (const [id, map] of pids) {
    for (const [n, pid] of map) {
      const e = prices.get(pid);
      if (!e) continue;
      (out[id] ??= {})[n] = e;
      cards++;
    }
  }
  await writeJson(OUT, { updatedAt: new Date().toISOString().slice(0, 10), sets: out });
  console.log(`cotes japonaises (TCGplayer Japon) : ${cards} cartes dans ${Object.keys(out).length} extensions (${wanted.size} extensions TCGplayer lues)`);
}

if (import.meta.url === `file://${process.argv[1]}`) await pokemonJaPrices();
