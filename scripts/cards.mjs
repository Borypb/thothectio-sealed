// Script 5 — cartes des licences sans API publique (Dragon Ball Super Fusion World, Palworld, Digimon, Riftbound, Cyberpunk,
// Gundam, World of Warcraft, Flesh and Blood, Sorcery),
// depuis le catalogue TCGplayer (TCGCSV). Images du CDN TCGplayer, cote du marché américain en $.
// Incrémental : une extension n'est retéléchargée que si son `modifiedOn` a changé ; ses cotes, chaque jour.
// Image d'attente de TCGplayer (dos de carte d'une extension qui vient de sortir, tcgplayer-placeholders.mjs) : l'adresse
// passe de `image` à `pendingImage` (l'app ne la montre pas) et revient dans `image` quand la vraie photo arrive.
// Sorcery : complété par la liste officielle de l'éditeur (sorcery-api.mjs) : cartes absentes de TCGplayer, sans image.
// Sortie : cards/index.json + cards/<licence>/<groupId>.json
import { createHash } from "node:crypto";
import { getJson, readJson, writeJson } from "./lib.mjs";
import { checkTcgplayerImages, RECENT_MS } from "./tcgplayer-placeholders.mjs";
import { loadWow } from "./wow-merge.mjs";
import { completeSorcery, SOURCE as SORCERY_SOURCE } from "./sorcery-api.mjs";

const TCGCSV = "https://tcgcsv.com/tcgplayer";

/** licences de l'app → catégorie TCGplayer (nom exact, en minuscules, essayé dans l'ordre) */
export const CARD_GAMES = {
  dragonball: [/^dragon ball super fusion world$/i, /fusion world/i],
  palworld: [/^palworld/i],
  digimon: [/^digimon card game$/i, /^digimon/i],
  riftbound: [/^riftbound/i, /riftbound/i],
  cyberpunk: [/^cyberpunk tcg$/i, /cyberpunk/i],
  // Gundam Card Game (Bandai, 2025) : catégorie TCGplayer 86, cartes anglaises
  gundam: [/^gundam card game$/i, /^gundam/i],
  // World of Warcraft TCG (2006-2013) : catégorie TCGplayer 13 « WoW », complétée par wowcards.info (wow-merge.mjs)
  wow: [/^wow$/i, /^world of warcraft (tcg|trading card game)$/i],
  // Flesh and Blood (Legend Story Studios) : catégorie TCGplayer 62, cartes anglaises (numéro « IAR156 », couleur de
  // pitch et version entre parenthèses dans le nom : « Runechant of Sloth (Yellow) (Marvel) »)
  fab: [/^flesh (&|and) blood( tcg)?$/i, /flesh (&|and) blood/i],
  // Sorcery: Contested Realm (Erik's Curiosa) : catégorie TCGplayer 77, cartes anglaises, sans numéro (rareté seulement)
  sorcery: [/^sorcery:? contested realm$/i, /^sorcery/i]
};

/**
 * Extensions d'avant-première (Release Event, Pre-Release…) : TCGplayer y met souvent l'image
 * promotionnelle de Bandai, barrée « SAMPLE ». On reprend l'image de la même carte dans son extension
 * normale quand elle existe (même numéro, version de base).
 */
const EVENT_GROUP = /release event|pre-?release|prerelease|launch event|premier event/i;

/** champs « extendedData » utiles, quel que soit leur nom exact selon la catégorie */
const field = (p, ...names) => {
  const e = (p.extendedData ?? []).find((x) => names.some((n) => x.name.toLowerCase() === n.toLowerCase()));
  return e?.value ? String(e.value).replace(/<[^>]+>/g, "").trim() : undefined;
};

const isCard = (p) => Boolean(field(p, "Number", "Rarity"));

/** TCGplayer met la date de récolte à la place des dates inconnues */
const realDate = (d) => (d && !/\.\d{5,}Z$/.test(d) ? d.slice(0, 10) : undefined);

/** « Son Goku - FB01-001 (Parallel) » → nom « Son Goku », précision « Parallel » */
function splitName(raw, number) {
  let name = raw;
  const extras = [];
  name = name.replace(/\s*\(([^)]+)\)/g, (_, x) => (extras.push(x.trim()), ""));
  if (number) name = name.replace(new RegExp(`\\s*[-–]\\s*${number.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i"), "");
  return { name: name.trim(), label: extras.join(" · ") || undefined };
}

async function category(patterns, cats) {
  for (const re of patterns) {
    const hit = cats.find((c) => re.test(c.name) || re.test(c.displayName ?? ""));
    if (hit) return hit;
  }
  return null;
}

async function cleanEventImages(game, groups, sets) {
  const eventIds = new Set(groups.filter((g) => EVENT_GROUP.test(g.name)).map((g) => g.groupId));
  if (!eventIds.size) return;
  const clean = new Map();
  for (const s of sets) {
    if (eventIds.has(s.groupId)) continue;
    const data = await readJson(s.file, null);
    for (const c of data?.cards ?? []) if (c.number && c.image && !c.label && !clean.has(c.number)) clean.set(c.number, c.image);
  }
  let fixed = 0;
  for (const s of sets) {
    if (!eventIds.has(s.groupId)) continue;
    const data = await readJson(s.file, null);
    if (!data) continue;
    let changed = false;
    for (const c of data.cards) {
      const img = c.number ? clean.get(c.number) : undefined;
      if (img && img !== c.image) {
        c.sourceImage ??= c.image;
        c.image = img;
        changed = true;
        fixed++;
      }
    }
    if (changed) {
      await writeJson(s.file, data);
      s.version = hash(data.cards.map(({ prices, ...c }) => c));
    }
  }
  if (fixed) console.log(`${game} : ${fixed} images d'avant-première remplacées par l'image de l'extension`);
}

/**
 * Index de recherche par nom (application : Recherche, scan) : chaque nom de carte et les extensions où il figure.
 * L'app ne télécharge ensuite que les extensions qui contiennent le nom cherché.
 * Sortie : cards/<licence>/names.json  { groups: [groupId…], names: [[nom, [n° d'extension…]]…] }
 */
export async function writeNames(game, sets) {
  const groups = sets.map((s) => s.groupId);
  const names = new Map();
  for (const [i, s] of sets.entries()) {
    const data = await readJson(s.file, null);
    for (const c of data?.cards ?? []) {
      // noms traduits aussi (World of Warcraft en français) : la recherche les trouve dans la langue tapée
      for (const n of new Set([c.name, ...Object.values(c.tr ?? {}).map((t) => t.name)].filter(Boolean))) {
        const list = names.get(n) ?? new Set();
        list.add(i);
        names.set(n, list);
      }
    }
  }
  await writeJson(`cards/${game}/names.json`, { groups, names: [...names.entries()].map(([n, l]) => [n, [...l]]) });
}

const hash = (x) => createHash("sha1").update(JSON.stringify(x)).digest("hex").slice(0, 12);

/** extension des 6 derniers mois, ou qui a encore des images en attente : images vérifiées */
async function holdWaitingImages(game, group, data) {
  const recent = Date.now() - Date.parse(group.publishedOn ?? "") < RECENT_MS;
  if (!recent && !data.cards.some((c) => c.pendingImage)) return;
  const products = data.cards.filter((c) => c.image || c.pendingImage).map((c) => ({ pid: c.id, name: c.name }));
  let waiting;
  try {
    waiting = await checkTcgplayerImages(game, products);
  } catch (e) {
    console.warn(`images TCGplayer (${game}) : vérification impossible (${e.message})`);
    return;
  }
  for (const c of data.cards) {
    if (waiting.has(c.id) && c.image) {
      c.pendingImage = c.image;
      delete c.image;
    } else if (!waiting.has(c.id) && c.pendingImage) {
      c.image = c.pendingImage;
      delete c.pendingImage;
    }
  }
}

export async function cards() {
  const index = await readJson("cards/index.json", { version: 1, games: {} });
  const cats = (await getJson(`${TCGCSV}/categories`)).results ?? [];
  for (const [game, patterns] of Object.entries(CARD_GAMES)) {
    const cat = await category(patterns, cats);
    if (!cat) {
      console.warn(`${game} : catégorie TCGplayer introuvable`);
      continue;
    }
    const prev = index.games[game] ?? { sets: [] };
    const prevById = new Map(prev.sets.map((s) => [s.groupId, s]));
    const groups = ((await getJson(`${TCGCSV}/${cat.categoryId}/groups`)).results ?? []).filter((g) => !/^(sealed|accessor)/i.test(g.name));
    const sets = [];
    let fetched = 0;
    const wow = game === "wow" ? await loadWow() : null;
    for (const g of groups) {
      const file = `cards/${game}/${g.groupId}.json`;
      const old = prevById.get(g.groupId);
      let data = old && old.modifiedOn === g.modifiedOn ? await readJson(file, null) : null;
      if (!data) {
        const products = ((await getJson(`${TCGCSV}/${cat.categoryId}/${g.groupId}/products`, { delay: 150 })).results ?? []).filter(isCard);
        fetched++;
        data = {
          groupId: g.groupId,
          cards: products.map((p) => {
            const number = field(p, "Number");
            const { name, label } = splitName(p.name, number);
            return {
              id: p.productId,
              name,
              label,
              number,
              rarity: field(p, "Rarity"),
              type: field(p, "CardType", "Card Type", "Type"),
              image: p.imageUrl,
              url: p.url
            };
          })
        };
      }
      if (!data.cards.length) continue;
      await holdWaitingImages(game, g, data);
      // World of Warcraft : langues, nom français, et date de l'édition du site quand TCGplayer n'en donne pas
      const { releasedAt: editionDate, ...extra } = wow?.enrich(g.groupId, data) ?? {};
      // cotes du jour : une ligne par finition (Normal, Foil…). usd : prix du marché (ventes), sinon milieu, sinon bas ;
      // low / mid : annonce la moins chère et prix médian des annonces en cours (détail des prix dans l'app).
      // Pas de prix « haut » : c'est l'annonce la plus chère, pas une vente.
      try {
        const prices = (await getJson(`${TCGCSV}/${cat.categoryId}/${g.groupId}/prices`, { delay: 150 })).results ?? [];
        const by = new Map();
        const cents = (n) => (typeof n === "number" && n > 0 ? Math.round(n * 100) / 100 : undefined);
        for (const r of prices) {
          const v = r.marketPrice ?? r.midPrice ?? r.lowPrice;
          const row = { sub: r.subTypeName, usd: v ?? null, low: cents(r.lowPrice), mid: cents(r.midPrice) };
          by.set(r.productId, [...(by.get(r.productId) ?? []), row]);
        }
        // carte ajoutée d'après la liste officielle de Sorcery : sa ligne vide garde la finition
        for (const c of data.cards) c.prices = by.get(c.id) ?? (c.source === SORCERY_SOURCE ? c.prices : []);
        data.pricesAt = new Date().toISOString().slice(0, 10);
      } catch (e) {
        console.warn(`${game}/${g.name} : cotes indisponibles`, e.message);
      }
      await writeJson(file, data);
      sets.push({
        groupId: g.groupId,
        name: g.name,
        code: g.abbreviation || undefined,
        releasedAt: realDate(g.publishedOn) ?? editionDate,
        modifiedOn: g.modifiedOn,
        count: data.cards.length,
        file,
        // World of Warcraft : langues et nom français (wow-merge.mjs)
        ...extra,
        // la version change si les cartes changent (pas pour les seules cotes)
        version: hash(data.cards.map(({ prices, ...c }) => c))
      });
    }
    await cleanEventImages(game, groups, sets);
    if (wow) sets.push(...(await wow.extraSets(hash)));
    // Sorcery : impressions de la liste officielle absentes de TCGplayer (sorcery-api.mjs)
    if (game === "sorcery") {
      try {
        sets.push(...(await completeSorcery(sets, hash)));
      } catch (e) {
        console.warn(`sorcery : liste officielle non intégrée (${e.message})`);
      }
    }
    await writeNames(game, sets);
    index.games[game] = { categoryId: cat.categoryId, category: cat.name, sets };
    console.log(`${game} (${cat.name}) : ${sets.length} extensions, ${sets.reduce((n, s) => n + s.count, 0)} cartes, ${fetched} extensions mises à jour`);
  }
  index.updatedAt = new Date().toISOString().slice(0, 10);
  await writeJson("cards/index.json", index);
}

if (import.meta.url === `file://${process.argv[1]}`) await cards();
