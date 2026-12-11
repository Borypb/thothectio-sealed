// Images des cartes Pokémon japonaises anciennes (1996-2006 : 拡張パック, Neo, VS, web, e, ADV, PCG).
// TCGdex les liste (noms, numéros, illustrateurs) mais sans aucune image : l'app les montre au dos et le scan ne peut pas
// les reconnaître (Dracaufeu du 拡張パック de 1996 confondu avec ses rééditions de 2016, 2021 et 2026). Le catalogue
// japonais de TCGplayer (TCGCSV, catégorie 85) a leurs photos.
//
// Produit TCGplayer de chaque carte :
//  1. donné par TCGdex (variants[].thirdParty.tcgplayer, version sans sous-type d'abord) : 拡張パック à ジム2, ADV1… ;
//  2. sinon, dans l'extension TCGplayer de la même période qui a le plus de cartes vérifiées en commun : même numéro
//     imprimé (« 011/128 » : VS, séries e, ADV, PCG) et même Pokémon, ou même Pokémon (numéro du Pokédex) de la même
//     famille (« わるい » / Dark, « ひかる » / Shining, « やさしい » / Light, « カツラの » / Blaine's…) quand il n'y en
//     a qu'un de chaque côté. Dresseurs et Énergies : par numéro, seulement quand l'extension est sûrement la bonne ;
//     sans numéro, laissés sans image.
//
// Sortie : cards/pokemon-ja-tcgplayer.json
//   { updatedAt, sets: { PMCG1: { "6": 575604, … } } } — clé : numéro TCGdex sans zéros (« 006 » → « 6 »), comme
//   cards/pokemon-tcgplayer.json pour les cartes internationales. Lu par l'app (image de remplacement) et par
//   scan-index.mjs (empreinte de la carte).
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getJson, readJson, writeJson } from "./lib.mjs";

const TCGCSV = "https://tcgcsv.com/tcgplayer/85";
const REPO = "https://github.com/tcgdex/cards-database.git";
const DIR = process.env.TCGDEX_DB ?? "/tmp/tcgdex-cards-database";
const OUT = "cards/pokemon-ja-tcgplayer.json";
/** extensions japonaises plus anciennes que DP (TCGdex a les images à partir de DP1, décembre 2006) */
const BEFORE = "2006-10-01";
const DAY = 86400000;

/** clé de comparaison d'un nom anglais : « Mr. Mime » → « mrmime » */
const key = (s) =>
  String(s ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "");

/** « 006 » → « 6 » ; « SV22 » → « SV22 » (même clé que l'app) */
const numKey = (n) => (/^\d+$/.test(n) ? String(Number(n)) : String(n).toUpperCase());

/**
 * famille d'une carte japonaise d'après son nom : わるいリザードン (Dark), カツラのリザードン (Blaine's)… (TCGdex écrit
 * parfois ces noms par traduction automatique : « 暗い », « 軽い », « 輝く », « Bugsy's Pinsir »)
 */
function familyJa(name) {
  if (/^(わるい|暗い|ダーク)/.test(name)) return "dark";
  if (/^(ひかる|輝く)/.test(name)) return "shining";
  if (/^(やさしい|軽い|ライト)/.test(name)) return "light";
  if (/^[^の]{1,10}の./.test(name) || /'s\s/.test(name)) return "owner";
  return "plain";
}

/** nom TCGplayer → famille et nom du Pokémon : « Blaine's Charizard (Holo) » → owner, « charizard » */
function familyEn(name) {
  const base = String(name)
    .replace(/\s*[([].*?[)\]]/g, "")
    .replace(/\s*-\s*\S*\d+\s*\/\s*\S+\s*$/, "")
    .trim();
  const m = /^(dark|shining|light)\s+(.+)$/i.exec(base);
  if (m) return { family: m[1].toLowerCase(), pokemon: key(m[2]) };
  const owner = /^.+?'s\s+(.+)$/i.exec(base);
  if (owner) return { family: "owner", pokemon: key(owner[1]) };
  return { family: "plain", pokemon: key(base) };
}

/** bloc de premier niveau d'un fichier TCGdex (`\tkey: [ … \n\t]`) */
function block(src, name) {
  const m = src.match(new RegExp(String.raw`^\t${name}:\s*([[{])`, "m"));
  if (!m) return null;
  const start = m.index + m[0].length;
  const end = src.indexOf(`\n\t${m[1] === "[" ? "]" : "}"}`, start);
  return end < 0 ? null : src.slice(start, end);
}

/** objets de premier niveau d'une liste (« { type: … }, { … } ») */
function objects(list) {
  const out = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i < (list ?? "").length; i++) {
    if (list[i] === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (list[i] === "}") {
      depth--;
      if (depth === 0 && start >= 0) out.push(list.slice(start, i + 1));
    }
  }
  return out;
}

/** produit TCGplayer donné par TCGdex : version sans sous-type (« no-rarity »…) d'abord, puis la carte */
function tcgdexProduct(src) {
  const versions = objects(block(src, "variants"))
    .map((v) => ({ pid: Number(v.match(/\btcgplayer:\s*(\d+)/)?.[1]) || undefined, sub: /\bsubtype:/.test(v) }))
    .filter((v) => v.pid);
  const own = Number(block(src, "thirdParty")?.match(/\btcgplayer:\s*(\d+)/)?.[1]) || undefined;
  return (versions.find((v) => !v.sub) ?? versions[0])?.pid ?? own;
}

/** extensions japonaises anciennes de TCGdex, avec leurs cartes */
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
      const date = src.match(/\breleaseDate:\s*["'](\d{4}-\d{2}-\d{2})["']/)?.[1];
      const dir = join(data, serie.name, f.slice(0, -3));
      if (!id || !date || date >= BEFORE || !existsSync(dir)) continue;
      const cards = [];
      for (const c of readdirSync(dir)) {
        if (!c.endsWith(".ts")) continue;
        const card = readFileSync(join(dir, c), "utf8");
        const name = card.match(/\bja:\s*["']([^"']+)["']/)?.[1] ?? "";
        const dex = Number(card.match(/\bdexId:\s*\[\s*(\d+)/)?.[1]) || undefined;
        cards.push({ number: c.slice(0, -3), name, dex, pid: tcgdexProduct(card) });
      }
      sets.push({ id, date, cards });
    }
  }
  return sets.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

/** produits d'une extension TCGplayer : numéro imprimé, famille et Pokémon */
async function groupProducts(gid, cache) {
  if (!cache.has(gid)) {
    const list = (await getJson(`${TCGCSV}/${gid}/products`).catch(() => ({ results: [] }))).results ?? [];
    cache.set(
      gid,
      list
        .filter((p) => (p.extendedData ?? []).some((e) => e.name === "Rarity"))
        .map((p) => {
          const ext = Object.fromEntries((p.extendedData ?? []).map((e) => [e.name, e.value]));
          const num = /^\s*0*(\d{1,3})\s*\/\s*\S+\s*$/.exec(String(ext.Number ?? ""))?.[1];
          return { pid: p.productId, num, ...familyEn(p.name) };
        })
    );
  }
  return cache.get(gid);
}

/**
 * cartes d'une extension TCGdex rapprochées des produits d'une extension TCGplayer : numéro → produit, et nombre de
 * rapprochements vérifiés (même Pokémon), qui sert à choisir la bonne extension TCGplayer
 */
function matchGroup(set, products, enOfDex) {
  const out = new Map();
  let verified = 0;
  const byNum = new Map();
  for (const p of products) if (p.num) byNum.set(p.num, byNum.has(p.num) ? null : p);
  const count = (list, k) => list.filter((x) => x === k).length;
  const productKeys = products.map((p) => `${p.family}:${p.pokemon}`);
  const en = (c) => (c.dex && enOfDex(c.dex) ? key(enOfDex(c.dex)) : null);
  const cardKeys = set.cards.map((c) => (en(c) ? `${familyJa(c.name)}:${en(c)}` : null));
  const unsure = [];
  set.cards.forEach((c, i) => {
    if (c.pid) return;
    // même numéro imprimé (« 014/141 »), et même Pokémon quand la carte en est un (« Charizard ex » contient « charizard »)
    const n = /^\d+$/.test(c.number) ? String(Number(c.number)) : null;
    const p = n ? byNum.get(n) : undefined;
    if (p) {
      if (!en(c)) return unsure.push([c.number, p.pid]);
      if (p.pokemon.includes(en(c))) {
        verified++;
        return out.set(c.number, p.pid);
      }
    }
    // même Pokémon de la même famille, seul de chaque côté
    const k = cardKeys[i];
    if (k && count(cardKeys, k) === 1 && count(productKeys, k) === 1) {
      verified++;
      out.set(c.number, products[productKeys.indexOf(k)].pid);
    }
  });
  // Dresseurs et Énergies (sans Pokémon à vérifier) : par numéro, seulement si l'extension est sûrement la bonne
  const pokemon = cardKeys.filter(Boolean).length;
  if (pokemon && verified >= pokemon * 0.6) for (const [number, pid] of unsure) out.set(number, pid);
  return { map: out, verified };
}

export async function pokemonJaTcgplayer() {
  const names = await readJson("cards/pokemon-names.json", { langs: [], names: [] });
  const en = names.langs.indexOf("en");
  // pokemon-names.json : une ligne par Pokémon, dans l'ordre du Pokédex
  const enOfDex = (dex) => names.names?.[dex - 1]?.[en];
  const groups = ((await getJson(`${TCGCSV}/groups`)).results ?? []).filter((g) => !/no rarity/i.test(g.name));
  const cache = new Map();
  const sets = {};
  let total = 0;
  let found = 0;
  for (const set of tcgdexSets()) {
    const map = {};
    for (const c of set.cards) if (c.pid) map[numKey(c.number)] = c.pid;
    if (Object.keys(map).length < set.cards.length) {
      // extension TCGplayer sortie à la même période (les dates diffèrent parfois d'un mois : VS) qui a le plus de
      // cartes vérifiées en commun ; au moins 3, et 30 % des Pokémon de l'extension
      const t = Date.parse(set.date);
      const near = groups.filter((g) => Math.abs(Date.parse(String(g.publishedOn).slice(0, 10)) - t) <= 45 * DAY);
      let best = { map: new Map(), verified: 0 };
      for (const g of near) {
        const m = matchGroup(set, await groupProducts(g.groupId, cache), enOfDex);
        if (m.verified > best.verified) best = m;
      }
      const pokemon = set.cards.filter((c) => c.dex && !c.pid).length;
      if (best.verified >= 3 && best.verified >= pokemon * 0.3) for (const [number, pid] of best.map) map[numKey(number)] = pid;
    }
    const n = Object.keys(map).length;
    total += set.cards.length;
    found += n;
    if (n) sets[set.id] = map;
    console.log(`${set.id} (${set.date}) : ${n}/${set.cards.length} cartes avec une image TCGplayer`);
  }
  await writeJson(OUT, { updatedAt: new Date().toISOString().slice(0, 10), sets });
  console.log(`Pokémon japonais anciens : ${found}/${total} cartes avec une image TCGplayer`);
}

if (import.meta.url === `file://${process.argv[1]}`) await pokemonJaTcgplayer();
