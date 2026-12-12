// Script 7 — index des codes-barres (UPC / EAN) des produits scellés, pour le scan des codes-barres de l'app.
// Sources : champ `barcodes` des fichiers publiés (codes UPC du catalogue TCGplayer, gardés par harvest.mjs et
// sealed-licences.mjs ; codes ajoutés à la main dans curated/<licence>-<langue>.json), codes JAN des coffrets japonais
// (generated/barcodes-ja.json, barcodes-ja.mjs, Yahoo! Shopping) et curated/barcodes.json.
// Un même code peut désigner plusieurs produits : Pokémon réutilise souvent un code pour toute une vague
// (pokébox de Pokémon différents, ETB à deux visuels…) ; l'app propose alors de choisir.
// Sortie : barcodes.json ({ version, updatedAt, count, codes: { <code>: [{ id, game, lang }] } }), entrée dans index.json.
// La version est une empreinte des codes (un nombre) : mêmes codes, même version, quel que soit le robot qui l'écrit
// (deux robots publient ce fichier ; l'app ne compare que l'égalité des versions).
import { createHash } from "node:crypto";
import { gtin, readJson, writeJson } from "./lib.mjs";

export async function barcodes() {
  const index = await readJson("index.json", { version: 1, games: {} });
  /** produits publiés, par identifiant */
  const known = new Map();
  const codes = new Map();
  const add = (code, p) => {
    const list = codes.get(code) ?? [];
    if (!list.some((x) => x.id === p.id)) list.push({ id: p.id, game: p.game, lang: p.lang });
    codes.set(code, list);
  };

  for (const [game, entry] of Object.entries(index.games ?? {})) {
    for (const [lang, f] of Object.entries(entry?.files ?? {})) {
      const file = await readJson(f.file, null);
      for (const p of file?.products ?? []) {
        const product = { id: p.id, game: p.game ?? file.game ?? game, lang: p.lang ?? lang };
        known.set(p.id, product);
        for (const raw of p.barcodes ?? []) {
          const code = gtin(raw);
          if (code) add(code, product);
          else console.warn(`Code-barres faux ignoré : ${raw} (${p.id})`);
        }
      }
    }
  }

  // codes JAN des coffrets japonais trouvés dans Yahoo! Shopping (barcodes-ja.mjs, mensuel)
  const ja = (await readJson("generated/barcodes-ja.json", { products: {} })).products ?? {};
  for (const [id, x] of Object.entries(ja)) {
    const code = gtin(x.code);
    const p = known.get(id);
    if (code && p) add(code, p);
  }

  // ajouts à la main : { "codes": { "<code>": "<id du produit>" | ["<id>", …] } }
  const curated = (await readJson("curated/barcodes.json", { codes: {} })).codes ?? {};
  for (const [raw, ids] of Object.entries(curated)) {
    const code = gtin(raw);
    if (!code) {
      console.log(`::warning title=Code-barres ajouté à la main::${raw} : code faux (clé de contrôle), ignoré`);
      continue;
    }
    for (const id of [ids].flat()) {
      const p = known.get(id);
      if (p) add(code, p);
      else console.log(`::warning title=Code-barres ajouté à la main::${raw} : produit ${id} inconnu, ignoré`);
    }
  }

  const sorted = Object.fromEntries([...codes.entries()].sort(([a], [b]) => a.localeCompare(b)));
  const previous = await readJson("barcodes.json", null);
  const same = previous && JSON.stringify(previous.codes) === JSON.stringify(sorted);
  const version = parseInt(createHash("sha1").update(JSON.stringify(sorted)).digest("hex").slice(0, 8), 16);
  const count = codes.size;
  if (!same) {
    await writeJson("barcodes.json", { version, updatedAt: new Date().toISOString().slice(0, 10), count, codes: sorted });
    console.log(`barcodes.json : v${version}, ${count} codes, ${[...codes.values()].reduce((n, l) => n + l.length, 0)} produits`);
  } else console.log(`barcodes.json : inchangé (${count} codes)`);

  const entry = { file: "barcodes.json", version, count };
  if (JSON.stringify(index.barcodes) !== JSON.stringify(entry)) {
    index.barcodes = entry;
    index.version = (index.version ?? 0) + 1;
    index.updatedAt = new Date().toISOString().slice(0, 10);
    await writeJson("index.json", index);
    console.log(`index.json : v${index.version}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await barcodes();
