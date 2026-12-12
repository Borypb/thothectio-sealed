// Script 7 — versions qui existent vraiment pour chaque carte Pokémon (normale, holo, reverse, motifs Poké Ball…),
// d'après le catalogue TCGplayer (TCGCSV) : TCGdex ne renseigne parfois que la version normale des
// extensions récentes. Correspondance des extensions TCGdex ↔ groupes TCGplayer : champ thirdParty.tcgplayer
// des fichiers d'extension de la base TCGdex (github.com/tcgdex/cards-database), puis cartes par numéro.
// Catalogue américain : versions anglaises, qui valent aussi pour les éditions internationales (fr, de…).
// Sortie : cards/pokemon-variants.json  { updatedAt, sets: { <id TCGdex>: { <numéro>: "NHRPM1" } }, league: {…} }
//   N normale · H holo · R reverse · P reverse Poké Ball · M reverse Master Ball · 1 1re édition
//   league : cartes tamponnées « Pokémon League » / « League Cup » / « League Challenge » (groupe TCGplayer
//   « League & Championship Cards »), { <id TCGdex>: { <numéro>: "R" } } avec la ou les finitions vendues (N, H, R)
//   leagueAlt : cartes de ligue à illustration propre, numérotées « 68a/73 » (Hyper Ball League Cup), que TCGdex
//   n'a pas : { <id TCGdex>: { <numéro de la carte de base>: [{ n: "68a", codes: "R", pid }] } }
//   jumbo : cartes qui existent en format jumbo (groupe TCGplayer « Jumbo Cards », plus curated/pokemon-jumbo.json
//   pour celles que TCGplayer ne vend pas), { <id TCGdex>: { <numéro>: "H" } } avec la finition (N, H)
// Et cards/pokemon-tcgplayer.json  { updatedAt, sets: { <id TCGdex>: { <numéro>: <produit TCGplayer> } } } :
//   l'app s'en sert pour montrer l'image TCGplayer (impression anglaise) d'une carte dont TCGdex n'a pas d'image
//   (vieilles cartes françaises, promos…) ; le scan à l'image aussi. Produit pris d'abord dans la fiche de la carte
//   chez TCGdex (champ thirdParty.tcgplayer), sinon le produit TCGplayer de même numéro dans le groupe de l'extension.
//   Les produits dont l'image est encore une image d'attente de TCGplayer (dos de carte d'une extension qui vient de
//   sortir) n'y figurent pas : voir tcgplayer-placeholders.mjs.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { getJson, writeJson } from "./lib.mjs";
import { checkTcgplayerImages, RECENT_MS, waitingProducts } from "./tcgplayer-placeholders.mjs";

const TCGCSV = "https://tcgcsv.com/tcgplayer";
const REPO = "https://github.com/tcgdex/cards-database.git";
const DIR = process.env.TCGDEX_DB ?? "/tmp/tcgdex-cards-database";

/** extensions TCGdex : id → groupe TCGplayer (s'il est renseigné) et nom anglais */
function tcgdexSets() {
  if (!existsSync(DIR)) execFileSync("git", ["clone", "--depth", "1", "--quiet", REPO, DIR], { stdio: "inherit" });
  const out = new Map();
  const data = join(DIR, "data");
  for (const serie of readdirSync(data, { withFileTypes: true })) {
    if (!serie.isDirectory()) continue;
    for (const f of readdirSync(join(data, serie.name))) {
      if (!f.endsWith(".ts")) continue;
      const src = readFileSync(join(data, serie.name, f), "utf8");
      const id = src.match(/\bid:\s*["']([^"']+)["']/)?.[1];
      const group = src.match(/thirdParty:\s*\{[^}]*tcgplayer:\s*(\d+)/)?.[1];
      const en = src.match(/name:\s*\{[^}]*\ben:\s*["']([^"']+)["']/)?.[1];
      const official = src.match(/cardCount:\s*\{[^}]*official:\s*(\d+)/)?.[1];
      if (id) out.set(id, { group: group ? Number(group) : undefined, en, dir: join(data, serie.name, f.slice(0, -3)), official: official ? Number(official) : undefined });
    }
  }
  return out;
}

const field = (p, name) => (p.extendedData ?? []).find((x) => x.name === name)?.value;

/** cartes d'une extension TCGdex : numéro → nom anglais et produit TCGplayer indiqué par TCGdex */
function tcgdexCards(dir) {
  const out = new Map();
  if (!dir || !existsSync(dir)) return out;
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(".ts")) continue;
    const src = readFileSync(join(dir, f), "utf8");
    const en = src.match(/name:\s*\{[^}]*\ben:\s*["']([^"']+)["']/)?.[1];
    const pid = src.match(/tcgplayer:\s*(\d+)/)?.[1];
    out.set(numKey(f.slice(0, -3)), { en, pid: pid ? Number(pid) : undefined });
  }
  return out;
}

/** finitions vendues d'un produit (N, H, R), d'après ses prix */
function finishes(subs) {
  const out = new Set();
  for (const s of subs) out.add(/reverse/i.test(s) ? "R" : /holo/i.test(s) ? "H" : "N");
  return [...out].join("") || "N";
}

/** produit « ordinaire » pour l'image d'une carte : pas une erreur d'impression, un tampon de staff… */
const ODD = /misprint|error|staff|prerelease|pre-release|jumbo|oversized|\[.*place\]/i;

/** code des versions d'un produit : finitions vendues + motif indiqué dans le nom */
function codes(product, subs) {
  const name = product.name ?? "";
  const pattern = /master ?ball/i.test(name) ? "M" : /pok[eé] ?ball/i.test(name) ? "P" : "";
  const out = new Set();
  for (const s of subs) {
    if (pattern) out.add(pattern);
    else if (/reverse/i.test(s)) out.add("R");
    else if (/1st edition/i.test(s)) out.add("1");
    else if (/holo/i.test(s)) out.add("H");
    else if (/normal|unlimited/i.test(s)) out.add("N");
  }
  return out;
}

/** « 002/128 » → « 2 » ; « TG01/TG30 » → « TG01 » ; « SV001 » → « SV001 » */
const numKey = (n) => {
  const head = String(n ?? "").split("/")[0].trim();
  return /^\d+$/.test(head) ? String(Number(head)) : head.toUpperCase();
};

const norm = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "");

/** num\u00e9ro comparable : \u00ab TG06 \u00bb = \u00ab TG6 \u00bb, \u00ab 050A \u00bb = \u00ab 50a \u00bb, \u00ab %3F \u00bb = \u00ab ? \u00bb */
const sameKey = (k) => {
  let s = String(k ?? "");
  try {
    s = decodeURIComponent(s);
  } catch {
    /* gard\u00e9 tel quel */
  }
  return s.toUpperCase().replace(/(^|\D)0+(?=\d)/g, "$1");
};

/**
 * Produits donn\u00e9s par TCGdex qui portent un autre num\u00e9ro chez TCGplayer : TCGdex reprend parfois le produit de la
 * carte de m\u00eame nom de l'extension principale (Galerie de Dresseurs de Stars \u00c9tincelantes : TG06, TG07, TG08, TG16,
 * TG17, TG24, TG26 \u2192 cartes 062, 067, 071, 068, 069, 129, 141 ; Collection Radiante de Tr\u00e9sors L\u00e9gendaires). L'app
 * montrait alors l'image de l'autre carte. Remplac\u00e9 par le produit de m\u00eame num\u00e9ro du groupe de l'extension, sinon
 * retir\u00e9 (pas d'image vaut mieux qu'une image fausse). Seulement quand on est s\u00fbr : le produit est d\u00e9j\u00e0 celui d'une
 * autre carte de ce num\u00e9ro, ou le groupe de l'extension a un produit au bon num\u00e9ro.
 */
function checkTcgdexProducts(images, productNumber, groupPids) {
  const usedBy = new Map();
  for (const [id, cards] of Object.entries(images)) for (const [k, pid] of Object.entries(cards)) usedBy.set(pid, [...(usedBy.get(pid) ?? []), { id, k }]);
  const fixes = [];
  for (const [id, cards] of Object.entries(images)) {
    for (const [k, pid] of Object.entries(cards)) {
      const real = productNumber.get(pid);
      if (real == null || sameKey(real) === sameKey(k)) continue;
      const own = groupPids[id]?.[k];
      const otherCard = (usedBy.get(pid) ?? []).some((u) => (u.id !== id || u.k !== k) && sameKey(u.k) === sameKey(real));
      if (own && own !== pid) {
        cards[k] = own;
        fixes.push(`${id} ${k} : ${pid} (n\u00b0 ${real}) \u2192 ${own}`);
      } else if (otherCard) {
        delete cards[k];
        fixes.push(`${id} ${k} : ${pid} (n\u00b0 ${real}) retir\u00e9`);
      }
    }
  }
  console.log(`versions Pok\u00e9mon : ${fixes.length} produits TCGplayer de TCGdex corrig\u00e9s${fixes.length ? ` (${fixes.slice(0, 30).join(" ; ")}${fixes.length > 30 ? " ; \u2026" : ""})` : ""}`);
}

export async function pokemonVariants() {
  const sets = tcgdexSets();
  // extensions sans groupe renseigné (les plus récentes) : groupe TCGplayer du même nom anglais (« ME: 30th Celebration »)
  const groups = (await getJson(`${TCGCSV}/3/groups`)).results ?? [];
  const byName = new Map();
  for (const g of groups) {
    const bare = norm(String(g.name).replace(/^[A-Z&]{1,6}\d*\s*[:-]\s*/, ""));
    byName.set(bare, [...(byName.get(bare) ?? []), g.groupId]);
  }
  const byGroup = new Map();
  let guessed = 0;
  for (const [id, s] of sets) {
    let g = s.group;
    if (!g && s.en) {
      const hits = byName.get(norm(s.en)) ?? [];
      if (hits.length === 1) {
        g = hits[0];
        guessed++;
      }
    }
    if (g) byGroup.set(g, [...(byGroup.get(g) ?? []), id]);
  }
  console.log(`versions Pokémon : ${byGroup.size} groupes TCGplayer (${guessed} retrouvés par le nom), ${sets.size} extensions TCGdex`);
  const out = {};
  // images : produit TCGplayer de chaque carte, d'abord celui que donne TCGdex dans la fiche de la carte
  const images = {};
  /** nom de la carte de chaque produit (repérage des images d'attente) */
  const names = new Map();
  const cardsOf = new Map();
  for (const [id, s] of sets) {
    const cards = tcgdexCards(s.dir);
    cardsOf.set(id, cards);
    for (const [k, c] of cards) {
      if (!c.pid) continue;
      (images[id] ??= {})[k] = c.pid;
      names.set(c.pid, c.en);
    }
  }
  let done = 0;
  /** numéro imprimé de chaque produit TCGplayer des groupes lus (contrôle des produits donnés par TCGdex) */
  const productNumber = new Map();
  /** produit TCGplayer de même numéro dans le groupe de l'extension : { <id TCGdex>: { <numéro>: <produit> } } */
  const groupPids = {};
  for (const [group, ids] of byGroup) {
    try {
      const products = (await getJson(`${TCGCSV}/3/${group}/products`, { delay: 120 })).results ?? [];
      const prices = (await getJson(`${TCGCSV}/3/${group}/prices`, { delay: 120 })).results ?? [];
      const subs = new Map();
      for (const r of prices) subs.set(r.productId, [...(subs.get(r.productId) ?? []), r.subTypeName]);
      const cards = {};
      const pids = {};
      for (const p of products) {
        const n = field(p, "Number");
        if (!n) continue;
        const k = numKey(n);
        productNumber.set(p.productId, k);
        const set = new Set([...(cards[k] ?? ""), ...codes(p, subs.get(p.productId) ?? [])]);
        cards[k] = [...set].join("");
        if (!pids[k] || (ODD.test(pids[k].name) && !ODD.test(p.name))) pids[k] = { id: p.productId, name: p.name ?? "" };
      }
      for (const id of ids) {
        out[id] = cards;
        for (const [k, p] of Object.entries(pids)) {
          if (!names.has(p.id)) names.set(p.id, p.name);
          (groupPids[id] ??= {})[k] = p.id;
          if (!images[id]?.[k]) (images[id] ??= {})[k] = p.id;
        }
      }
    } catch (e) {
      console.warn(`groupe ${group} (${ids.join(", ")}) : ${e.message}`);
    }
    if (++done % 50 === 0) console.log(`versions Pokémon : ${done}/${byGroup.size} groupes`);
  }
  checkTcgdexProducts(images, productNumber, groupPids);
  await dropWaitingImages(images, names, groups, byGroup);
  const { league, leagueAlt } = await leagueCards(sets, cardsOf);
  const jumbo = await jumboCards(sets, cardsOf);
  await writeJson("cards/pokemon-variants.json", { updatedAt: new Date().toISOString().slice(0, 10), sets: out, league, leagueAlt, jumbo });
  await writeJson("cards/pokemon-tcgplayer.json", { updatedAt: new Date().toISOString().slice(0, 10), sets: images });
  const leagueCount = Object.values(league).reduce((n, x) => n + Object.keys(x).length, 0);
  const jumboCount = Object.values(jumbo).reduce((n, x) => n + Object.keys(x).length, 0);
  console.log(`versions Pokémon : ${jumboCount} cartes jumbo`);
  const imageCount = Object.values(images).reduce((n, x) => n + Object.keys(x).length, 0);
  console.log(`versions Pokémon : ${Object.keys(out).length} extensions TCGdex, ${leagueCount} cartes tamponnées Ligue, ${imageCount} images TCGplayer`);
}

/**
 * Images d'attente de TCGplayer (dos de carte des extensions qui viennent de sortir) : vérifiées pour les extensions
 * des 6 derniers mois et pour les produits encore en attente au dernier passage, puis retirées de `images`.
 * L'app montre alors son propre dos de carte (aucun visuel), et l'index du scan ne les prend pas.
 */
async function dropWaitingImages(images, names, groups, byGroup) {
  const recent = new Set(groups.filter((g) => Date.now() - Date.parse(g.publishedOn ?? "") < RECENT_MS).map((g) => g.groupId));
  const recentSets = new Set([...byGroup].filter(([g]) => recent.has(g)).flatMap(([, ids]) => ids));
  const before = await waitingProducts();
  const products = [];
  for (const [id, cards] of Object.entries(images)) {
    for (const pid of Object.values(cards)) if (recentSets.has(id) || before.has(pid)) products.push({ pid, name: names.get(pid) });
  }
  let waiting;
  try {
    waiting = await checkTcgplayerImages("pokemon", products);
  } catch (e) {
    // vérification impossible : on retire au moins les images déjà connues comme images d'attente
    console.warn(`images TCGplayer (pokemon) : vérification impossible (${e.message})`);
    waiting = before;
  }
  let dropped = 0;
  for (const cards of Object.values(images)) {
    for (const [k, pid] of Object.entries(cards)) {
      if (!waiting.has(pid)) continue;
      delete cards[k];
      dropped++;
    }
  }
  if (dropped) console.log(`versions Pokémon : ${dropped} images TCGplayer en attente retirées`);
}

/**
 * Cartes tamponnées de ligue : produits « (League Promo) », « (Pokemon League) », « (League Cup) », « (League
 * Challenge) » du groupe TCGplayer « League & Championship Cards », rattachés à leur carte TCGdex par le numéro imprimé
 * (« 077/131 » : carte 77 d'une extension de 131 cartes) et le nom anglais. Les lots de classement ([1st Place]…) et
 * Staff sont écartés. Numéro à lettre (« 068a/073 », Hyper Ball League Cup à illustration propre) : carte que TCGdex
 * n'a pas, rangée sous sa carte de base (leagueAlt), avec le produit TCGplayer pour l'image.
 */
async function leagueCards(sets, cardsOf) {
  const groups = (await getJson(`${TCGCSV}/3/groups`)).results ?? [];
  const g = groups.find((x) => /league\s*&\s*championship/i.test(x.name ?? ""));
  if (!g) return { league: {}, leagueAlt: {} };
  const products = (await getJson(`${TCGCSV}/3/${g.groupId}/products`, { delay: 120 })).results ?? [];
  const prices = (await getJson(`${TCGCSV}/3/${g.groupId}/prices`, { delay: 120 })).results ?? [];
  const subs = new Map();
  for (const r of prices) subs.set(r.productId, [...(subs.get(r.productId) ?? []), r.subTypeName]);
  const byTotal = new Map();
  for (const [id, s] of sets) if (s.official) byTotal.set(s.official, [...(byTotal.get(s.official) ?? []), id]);
  const out = {};
  const alt = {};
  for (const p of products) {
    const name = p.name ?? "";
    if (!/\((?:\d{4}-\d{4}\s+)?league (?:promo|cup|challenge)\)|\(pok[eé]mon league\)/i.test(name) || /\[[^\]]*(place|staff)[^\]]*\]/i.test(name)) continue;
    const m = String(field(p, "Number") ?? name.match(/(\d{1,3}[a-z]?\/\d{1,3})/i)?.[1] ?? "").match(/^0*(\d+)([a-z]?)\s*\/\s*0*(\d+)$/i);
    if (!m) continue;
    const k = String(Number(m[1]));
    const card = norm(name.replace(/\s*-\s*\d+[a-z]?\/\d+.*$/i, "").replace(/\s*\(.*$/, ""));
    for (const id of byTotal.get(Number(m[3])) ?? []) {
      if (norm(cardsOf.get(id)?.get(k)?.en ?? "") !== card) continue;
      const codes = finishes(subs.get(p.productId) ?? []);
      if (m[2]) {
        // carte « 68a » : TCGdex ne la connaît pas (sauf si l'extension a déjà ce numéro)
        const n = `${k}${m[2].toLowerCase()}`;
        if (cardsOf.get(id)?.has(numKey(n))) continue;
        const list = ((alt[id] ??= {})[k] ??= []);
        const prev = list.find((x) => x.n === n);
        if (prev) prev.codes = [...new Set([...prev.codes, ...codes])].join("");
        else list.push({ n, codes, pid: p.productId });
        continue;
      }
      const set = new Set([...(out[id]?.[k] ?? ""), ...codes]);
      (out[id] ??= {})[k] = [...set].join("");
    }
  }
  return { league: out, leagueAlt: alt };
}

/**
 * Cartes qui existent en format jumbo : produits du groupe TCGplayer « Jumbo Cards » rattachés à leur carte TCGdex
 * par le numéro et le nom anglais — « 74/111 » (extension de 111 cartes), « SM34 » (promo), « 013 » (promo sans
 * total : extensions promo seulement) — plus curated/pokemon-jumbo.json { <id TCGdex>: ["143", …] } pour celles
 * que TCGplayer ne vend pas. L'extension « jumbo » de TCGdex (vide) n'est pas une cible.
 */
async function jumboCards(sets, cardsOf) {
  const out = {};
  const groups = (await getJson(`${TCGCSV}/3/groups`)).results ?? [];
  const g = groups.find((x) => /^jumbo cards$/i.test(String(x.name ?? "").trim()));
  if (g) {
    const products = (await getJson(`${TCGCSV}/3/${g.groupId}/products`, { delay: 120 })).results ?? [];
    const prices = (await getJson(`${TCGCSV}/3/${g.groupId}/prices`, { delay: 120 })).results ?? [];
    const subs = new Map();
    for (const r of prices) subs.set(r.productId, [...(subs.get(r.productId) ?? []), r.subTypeName]);
    const byTotal = new Map();
    for (const [id, s] of sets) if (s.official) byTotal.set(s.official, [...(byTotal.get(s.official) ?? []), id]);
    const promoSets = [...sets.keys()].filter((id) => id !== "jumbo" && /p$|promo/i.test(id));
    const allSets = [...sets.keys()].filter((id) => id !== "jumbo");
    let matched = 0;
    for (const p of products) {
      const raw = String(field(p, "Number") ?? "").trim();
      if (!raw) continue;
      const card = norm(String(p.name ?? "").replace(/\s*-\s*[A-Z]*\d+[a-z]?(?:\/[A-Z]*\d+)?.*$/i, "").replace(/\s*\(.*$/, ""));
      const k = numKey(raw);
      const total = raw.match(/\/\s*0*(\d+)$/)?.[1];
      const candidates = total ? (byTotal.get(Number(total)) ?? []) : /^\d+$/.test(k) ? promoSets : allSets;
      const hits = candidates.filter((id) => id !== "jumbo" && norm(cardsOf.get(id)?.get(k)?.en ?? "") === card);
      if (!hits.length) continue;
      matched++;
      const codes = finishes(subs.get(p.productId) ?? []).replace(/R/g, "") || "H";
      for (const id of hits) (out[id] ??= {})[k] = [...new Set([...(out[id]?.[k] ?? ""), ...codes])].join("");
    }
    console.log(`jumbo : ${matched}/${products.length} produits TCGplayer rattachés à une carte`);
  }
  // ajouts à la main (cartes jumbo que TCGplayer ne vend pas)
  const extra = existsSync("curated/pokemon-jumbo.json") ? JSON.parse(readFileSync("curated/pokemon-jumbo.json", "utf8")) : {};
  for (const [id, nums] of Object.entries(extra)) {
    if (id.startsWith("_") || !Array.isArray(nums)) continue;
    for (const n of nums) (out[id] ??= {})[numKey(n)] ??= "H";
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) await pokemonVariants();
