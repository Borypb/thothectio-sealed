// Script — codes JAN des coffrets Pokémon japonais, cherchés dans le catalogue de Yahoo! Shopping (API de recherche
// de produits v3, clé « Client ID » de l'auteur dans le secret YAHOO_APPID ; sans clé, rien n'est fait).
// TCGplayer n'a aucun code pour les produits japonais : chaque coffret japonais (nom en japonais) est cherché par son
// nom ; un code n'est gardé que s'il est sûr :
// - code JAN valable de The Pokémon Company (préfixe 4521329) ;
// - le nom de l'offre contient le nom propre du produit (« 超電ブレイカー » dans 拡張パック「超電ブレイカー」) et le même
//   genre de produit (une display « BOX » n'est pas un booster seul, et inversement) ;
// - au moins deux offres de boutiques différentes donnent ce code, et aucun autre code ne fait jeu égal.
// Un produit trouvé n'est plus cherché ; un produit sans code sûr est recherché au passage suivant (mensuel).
// Environ une demande par seconde (limite de l'API). Sortie : generated/barcodes-ja.json, lu par barcodes.mjs.
// Données : « Web Services by Yahoo! JAPAN » (https://developer.yahoo.co.jp/sitemap/).
import { gtin, readJson, sleep, writeJson } from "./lib.mjs";

const API = "https://shopping.yahooapis.jp/ShoppingWebService/V3/itemSearch";
const OUT = "generated/barcodes-ja.json";
/** préfixe GS1 Japon de The Pokémon Company */
const POKEMON_JAN = "4521329";
/** recherches par passage (le reste attend le passage suivant) */
const MAX_QUERIES = Number(process.env.BARCODES_JA_MAX ?? 900);

/** texte comparable : largeur normale, sans espaces ni ponctuation, minuscules */
const flat = (s) =>
  String(s ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s「」『』【】（）()［］[\]・･,，、。:：!！?？~〜\-ー_/'"&＆+＋]/g, "");

/** nom propre du produit : ce qui est entre 「」 ou 『』, sinon le nom sans les mots génériques */
function keyName(name) {
  const quoted = /[「『]([^」』]+)[」』]/.exec(name)?.[1];
  if (quoted) return flat(quoted);
  return flat(name.replace(/ポケモンカードゲーム|ポケモンカード|BOX|ボックス|シュリンク付き|1パック|パック/gi, ""));
}

const BOX = /box|ボックス|カートン/i;

/** même genre de produit : display (BOX) ou booster seul ; les autres coffrets ne sont pas départagés ainsi */
function sameKind(product, hitName) {
  const box = BOX.test(hitName.normalize("NFKC"));
  if (product.kind === "booster_box") return box && !/カートン/.test(hitName);
  if (product.kind === "booster") return !box;
  return true;
}

async function search(appid, query) {
  const url = `${API}?${new URLSearchParams({ appid, query, results: "50" })}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, { headers: { "User-Agent": "thothectio-sealed (https://github.com/Borypb/thothectio-sealed)" } });
    if (res.status === 429) {
      await sleep(30_000);
      continue;
    }
    if (!res.ok) throw new Error(`Yahoo! Shopping : réponse ${res.status}`);
    return (await res.json()).hits ?? [];
  }
  throw new Error("Yahoo! Shopping : trop de demandes (429)");
}

/** code sûr d'un produit parmi les offres trouvées, ou null */
export function pickJan(product, hits) {
  const key = keyName(product.name);
  if (key.length < 2) return null;
  const votes = new Map();
  for (const h of hits) {
    const code = gtin(h.janCode);
    if (!code || !code.startsWith(POKEMON_JAN)) continue;
    const name = String(h.name ?? "");
    if (!flat(name).includes(key) || !sameKind(product, name)) continue;
    const seller = h.seller?.sellerId ?? h.url ?? Math.random();
    const set = votes.get(code) ?? new Set();
    set.add(seller);
    votes.set(code, set);
  }
  const ranked = [...votes.entries()].map(([code, s]) => ({ code, n: s.size })).sort((a, b) => b.n - a.n);
  if (!ranked.length || ranked[0].n < 2) return null;
  if (ranked[1] && ranked[1].n === ranked[0].n) return null;
  return { code: ranked[0].code, votes: ranked[0].n, others: ranked.slice(1, 4) };
}

export async function barcodesJa() {
  const appid = process.env.YAHOO_APPID;
  if (!appid) {
    console.log("::notice title=Codes JAN::secret YAHOO_APPID absent : codes japonais non cherchés");
    return false;
  }
  const file = await readJson("pokemon-ja.json", { products: [] });
  const previous = await readJson(OUT, { products: {} });
  const out = { source: "Yahoo! Shopping (Web Services by Yahoo! JAPAN)", updatedAt: previous.updatedAt, products: { ...previous.products } };
  // produits japonais au nom japonais, pas encore résolus
  const todo = file.products.filter((p) => /[぀-ヿ一-鿿]/.test(p.name) && !out.products[p.id]?.code);
  let asked = 0;
  let found = 0;
  for (const p of todo) {
    if (asked >= MAX_QUERIES) break;
    const query = p.name.includes("ポケモン") ? p.name : `ポケモンカード ${p.name}`;
    let hits = [];
    try {
      hits = await search(appid, query);
    } catch (e) {
      console.warn(`${p.id} : ${e.message}`);
      if (/429/.test(e.message)) break;
    }
    asked++;
    const jan = pickJan(p, hits);
    out.products[p.id] = jan
      ? { code: jan.code, votes: jan.votes, name: p.name, checkedAt: new Date().toISOString().slice(0, 10) }
      : { name: p.name, checkedAt: new Date().toISOString().slice(0, 10) };
    if (jan) found++;
    await sleep(1100);
  }
  // produits disparus du catalogue : oubliés
  const ids = new Set(file.products.map((p) => p.id));
  for (const id of Object.keys(out.products)) if (!ids.has(id)) delete out.products[id];
  const total = Object.values(out.products).filter((x) => x.code).length;
  console.log(`Codes JAN : ${asked} recherches, ${found} nouveaux codes, ${total} produits japonais avec un code`);
  if (JSON.stringify(out.products) !== JSON.stringify(previous.products)) {
    out.updatedAt = new Date().toISOString().slice(0, 10);
    await writeJson(OUT, out);
  }
  return true;
}

if (import.meta.url === `file://${process.argv[1]}`) await barcodesJa();
