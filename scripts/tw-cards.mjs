// Cartes Pokémon en chinois traditionnel du site officiel Asie (asia.pokemon-card.com/tw), pour les extensions que
// TCGdex ne couvre pas en chinois traditionnel : TCGdex s'arrête à SV10 (mai 2025). Mêmes codes d'extension que le
// japonais (M7, M2a…).
// Extensions essayées : celles du japonais sorties depuis avril 2025 (cards/pokemon-ja/index.json), et tout code
// d'extension présent dans les liens de la page de recherche du site.
// Liste : /tw/card-search/list/?expansionCodes=<CODE>&pageNo=<n> (20 cartes par page, « 共 N 頁 ») : identifiant et
// image de chaque carte (/tw/card-img/tw000XXXXX.png).
// Détail, demandé une seule fois par carte (cache) : /tw/card-search/detail/<id>/ → nom (<h1 class="pageHeader
// cardDetail">, sans le stade « 基礎 » dans <span class="evolveMarker">), numéro (<span class="collectorNumber">
// 001/078</span>), extension (<section class="expansionLinkColumn"> : 擴充包「波導探求者」).
// Sortie : cards/pokemon-zh/index.json + cards/pokemon-zh/<CODE>.json, même format que cards/pokemon-ja.
import { createHash } from "node:crypto";
import { readJson, writeJson } from "./lib.mjs";

const SITE = "https://asia.pokemon-card.com";
const UA = "Mozilla/5.0 (compatible; Thothectio-catalog/1.0; +https://github.com/Borypb/thothectio-sealed)";
const DIR = "cards/pokemon-zh";
const CACHE = `${DIR}/details.json`;
/** budget de pages de détail par passe (le reste à la nuit suivante) */
const MAX_DETAILS = Number(process.env.TW_MAX_DETAILS ?? 4000);
/** extensions japonaises plus récentes que la fin de TCGdex en chinois traditionnel (SV10) */
const SINCE = "2025-04-01";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hash = (x) => createHash("sha1").update(JSON.stringify(x)).digest("hex").slice(0, 12);

async function page(url, tries = 3) {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "zh-TW,zh;q=0.9" } });
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      const text = await res.text();
      await sleep(300);
      return text;
    } catch (e) {
      if (i >= tries) throw e;
      await sleep(1500 * (i + 1));
    }
  }
}

/** texte sans balises ni espaces superflus */
const text = (html) =>
  String(html ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

/** cartes d'une extension : [{ id, image }] dans l'ordre du site, ou [] si le code n'existe pas en chinois */
async function listCards(code) {
  const out = [];
  const seen = new Set();
  let pages = 1;
  for (let n = 1; n <= pages && n <= 60; n++) {
    const html = await page(`${SITE}/tw/card-search/list/?expansionCodes=${encodeURIComponent(code)}&pageNo=${n}`);
    if (n === 1) {
      const count = Number(/class="resultNumber">\s*(\d+)/.exec(html)?.[1] ?? 0);
      if (!count) return [];
      pages = Number(/共\s*(\d+)\s*頁/.exec(html)?.[1] ?? 1);
    }
    for (const m of html.matchAll(/card-search\/detail\/(\d+)\/[\s\S]{0,400}?card-img\/(tw\d+\.png)/g)) {
      const id = Number(m[1]);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ id, image: `${SITE}/tw/card-img/${m[2]}` });
    }
  }
  return out;
}

/** détail d'une carte : nom, stade, numéro, total, extension */
async function detail(id) {
  const html = await page(`${SITE}/tw/card-search/detail/${id}/`);
  const h1 = /<h1[^>]*class="[^"]*cardDetail[^"]*"[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? "";
  const stage = text(/<span class="evolveMarker">([\s\S]*?)<\/span>/.exec(h1)?.[1]);
  const name = text(h1.replace(/<span class="evolveMarker">[\s\S]*?<\/span>/, "")) || text(/<title>([^|<]+)/.exec(html)?.[1]);
  const raw = text(/<span class="collectorNumber">([\s\S]*?)<\/span>/.exec(html)?.[1]);
  const [number, total] = raw.split("/").map((s) => s.trim());
  const set = text(/<section class="expansionLinkColumn">[\s\S]*?<a [^>]*>([\s\S]*?)<\/a>/.exec(html)?.[1]);
  return { name, ...(stage ? { stage } : {}), number: number ?? "", ...(total ? { total } : {}), set };
}

/** codes d'extension à essayer */
async function candidates() {
  const codes = new Set();
  const ja = await readJson("cards/pokemon-ja/index.json", { sets: [] });
  for (const s of ja.sets ?? []) if (!s.releasedAt || s.releasedAt >= SINCE) codes.add(s.code);
  // extensions déjà trouvées : gardées même si leur date japonaise est désormais connue (et antérieure à SINCE)
  for (const s of (await readJson(`${DIR}/index.json`, { sets: [] })).sets ?? []) codes.add(s.code);
  try {
    const html = await page(`${SITE}/tw/card-search/`);
    for (const m of html.matchAll(/expansionCodes=([A-Za-z0-9.\-]+)/g)) codes.add(m[1]);
  } catch (e) {
    console.warn("page de recherche injoignable :", e.message);
  }
  return [...codes];
}

export async function twCards() {
  const cache = await readJson(CACHE, {});
  const ja = new Map(((await readJson("cards/pokemon-ja/index.json", { sets: [] })).sets ?? []).map((s) => [s.code.toLowerCase(), s]));
  const found = [];
  for (const code of await candidates()) {
    try {
      const cards = await listCards(code);
      if (cards.length) found.push([code, cards]);
      console.log(`${code} : ${cards.length} cartes en chinois traditionnel`);
    } catch (e) {
      console.warn(`${code} : liste injoignable (${e.message})`);
    }
  }
  const valid = (d) => d && d.name && /\d/.test(d.number ?? "");
  const todo = found.flatMap(([, cards]) => cards).filter((c) => !valid(cache[c.id])).slice(0, MAX_DETAILS);
  let done = 0;
  for (const c of todo) {
    try {
      cache[c.id] = await detail(c.id);
      if (++done === 1) console.log("première carte lue :", JSON.stringify(cache[c.id]));
      if (done % 200 === 0) {
        console.log(`${done}/${todo.length} pages de détail`);
        await writeJson(CACHE, cache);
      }
    } catch (e) {
      console.warn(`carte ${c.id} : ${e.message}`);
    }
  }
  await writeJson(CACHE, cache);

  const prev = await readJson(`${DIR}/index.json`, { sets: [] });
  const sets = [];
  for (const [code, list] of found) {
    const rows = list
      .filter((c) => valid(cache[c.id]))
      .map((c) => ({ id: c.id, name: cache[c.id].name, number: cache[c.id].number, total: cache[c.id].total, image: c.image, stage: cache[c.id].stage }))
      .sort((a, b) => a.number.localeCompare(b.number, "en", { numeric: true }) || a.id - b.id);
    if (!rows.length) continue;
    // nom : 擴充包「波導探求者」 → 波導探求者 ; total imprimé : le plus courant
    const label = list.map((c) => cache[c.id]?.set).find(Boolean) ?? code;
    const name = /「([^」]+)」/.exec(label)?.[1] ?? label;
    const totals = rows.map((r) => r.total).filter(Boolean);
    const official = totals.sort((a, b) => totals.filter((x) => x === b).length - totals.filter((x) => x === a).length)[0];
    const file = `${DIR}/${code}.json`;
    await writeJson(file, { code, name, official, cards: rows });
    sets.push({
      code,
      name,
      official: official ? Number(official) || undefined : undefined,
      releasedAt: ja.get(code.toLowerCase())?.releasedAt ?? prev.sets?.find((s) => s.code === code)?.releasedAt,
      count: rows.length,
      file,
      version: hash(rows)
    });
  }
  sets.sort((a, b) => String(b.releasedAt ?? "").localeCompare(String(a.releasedAt ?? "")));
  await writeJson(`${DIR}/index.json`, { updatedAt: new Date().toISOString().slice(0, 10), sets });
  console.log(`chinois traditionnel : ${sets.length} extensions, ${sets.reduce((n, s) => n + s.count, 0)} cartes (${done} pages de détail lues)`);
}

if (import.meta.url === `file://${process.argv[1]}`) await twCards();
