# Thothectio – Produits scellés

Catalogue public des produits scellés (coffrets Dresseur d'Élite, displays, collections Ultra Premium, Pokébox…) utilisé par **Thothectio**, l'album TCG local-first.

L'app lit ce dépôt en lecture seule. Elle ne lui envoie rien, et ta collection reste sur ton appareil.

## Structure

```
index.json             # versions, libellés des types, un fichier par licence et par langue
pokemon-fr.json        # fichiers lus par l'app (générés, ne pas modifier à la main)
pokemon-en.json
pokemon-ja.json
curated/               # catalogue vérifié à la main : prioritaire sur tout le reste
                       #   (cards.json : cartes ajoutées à la main, voir plus bas ;
                       #    barcodes.json : codes-barres ajoutés à la main)
cards/curated.json     # ces cartes au format de l'app (généré)
raw/                   # récolte brute (script 1)
generated/             # produits déduits dans d'autres langues (script 2)
review/                # produits que le script 2 n'a pas su traduire, à compléter à la main
scripts/               # harvest.mjs → localize.mjs → build.mjs (update.mjs enchaîne les trois)
```

## Mise à jour automatique

Une GitHub Action (`.github/workflows/update.yml`) tourne chaque nuit, et à la demande depuis l'onglet Actions :

1. **Récolte** (`harvest.mjs`) : produits scellés du catalogue TCGplayer via [TCGCSV](https://tcgcsv.com) (anglais et japonais),
   rattachés aux extensions TCGdex. Seules les extensions modifiées depuis la veille sont retéléchargées.
   **Japonais** (`harvest-jp.mjs`) : catalogue officiel de [pokemon-card.com](https://www.pokemon-card.com/products/)
   (noms japonais officiels, dates, prix en yens, contenu). TCGplayer ne sert plus qu'aux BOX, absentes du site officiel.
2. **Déclinaison** (`localize.mjs`) : à partir de la récolte anglaise, propose l'équivalent français de chaque produit :
   nom de l'extension traduit par TCGdex, gabarit par type (« Coffret Dresseur d'Élite … »), Pokémon traduits via PokeAPI.
   Les exclusivités d'enseignes américaines, cartons de distribution et présentoirs sont écartés.
   Les produits que les règles ne savent pas nommer sont traduits un par un dans `curated/translations-fr.json`
   (généré par `scripts/data/translations-fr.py`, noms de Pokémon tirés de la table officielle PokeAPI).
   Ce qui reste sans traduction va dans `review/`.
3. **Assemblage** (`build.mjs`) : fusionne `curated/` (prioritaire), `generated/` et `raw/`,
   et n'incrémente la version d'un fichier que si son contenu a changé.

4. **Cotes** (`prices.mjs`) : cote du marché secondaire, distincte du prix de sortie (`msrp`).
   Cardmarket (fichiers publics du jour, en €) et TCGplayer (via TCGCSV, en $), dans `prices-pokemon.json`,
   un fichier à part qui change chaque jour sans faire changer la version du catalogue.
   Une fiche Cardmarket de produit scellé couvre toutes les langues européennes : la cote est « toutes langues ».
   Les boîtes « 1st Edition », que Cardmarket ne distingue pas, restent sans cote plutôt qu'avec une cote fausse.

5. **Taux de change** (`fx.mjs`) : taux de référence de la BCE (1 € = x devise) dans `fx.json`.
   L'app les prend d'abord chez Frankfurter (même source BCE) et se rabat sur ce fichier si besoin.

6. **Cotes des cartes Pokémon que TCGdex ne cote pas** (`pokemon-prices.mjs`) : TCGdex lit le guide de prix
   public de Cardmarket et les prix TCGplayer, mais seulement pour les cartes qu'il a reliées à un produit.
   Les autres (promos Wizards, Black & White, Diamant et Perle, Nintendo, Shiny Vault de Destinées Occultes…)
   n'ont pas de cote dans l'app. Le script les retrouve chaque nuit :
   Cardmarket par le nom anglais et les attaques dans l'extension Cardmarket (« Arcanine [Quick Attack | Flames of Rage] »),
   TCGplayer par le produit indiqué dans la fiche TCGdex, sinon par le numéro dans le groupe de l'extension.
   Champs identiques à ceux de TCGdex (`pricing.cardmarket`, `pricing.tcgplayer`, sans le prix « haut » de TCGplayer,
   qui est une annonce et pas une vente), dans `cards/pokemon-prices.json` :
   `{ updatedAt, cardmarketAt, sets: { <id TCGdex>: { <numéro>: { cm, tp, fix } } } }`.
   Il corrige aussi les liens faux de TCGdex (cartes interverties ou décalées d'un numéro) : quand la fiche Cardmarket
   indiquée par TCGdex n'a pas les attaques de la carte et qu'une fiche de la même extension a exactement son nom et
   ses attaques, sa cote est publiée avec `fix: 1` et l'app la préfère (705 cartes le 27/10).

   Fiches Cardmarket reliées à la main, quand le rapprochement automatique ne peut pas (extension Cardmarket d'une
   seule carte, comme Ancient Mew) : `curated/cardmarket-links.json`, clé `<id TCGdex de l'extension>/<numéro TCGdex>`,
   valeur : numéro du produit Cardmarket.

7. **Cotes Cardmarket des autres licences** (`cardmarket-prices.mjs`) : Lorcana (cartes de Lorcast), Riftbound,
   Cyberpunk et World of Warcraft (catalogue TCGplayer de `cards/`), retrouvées dans le guide de prix public de Cardmarket par leur nom dans
   leur extension. Une extension Cardmarket est attribuée à une extension de l'app si elle contient au moins 60 % de
   ses cartes, avec une nette avance sur la suivante. Cartes de même nom (enchantées, versions alternatives) : dans
   l'ordre des numéros. Pas One Piece, Digimon ni Dragon Ball Fusion World : Cardmarket y sépare éditions anglaise et
   japonaise sans dire laquelle est laquelle. Sortie : `cards/cardmarket-<licence>.json`
   (`{ updatedAt, cardmarketAt, fields, cards: { <produit TCGplayer ou « extension:numéro »>: [valeurs] } }`).

8. **Cotes One Piece** (`onepiece-prices.mjs`) : prix TCGplayer (via TCGCSV) de la version normale (`std`), parallèle
   (`p1`) et manga (`p2`) de chaque code dans son extension d'origine, quand elles sont sans ambiguïté.
   Sortie : `cards/onepiece-tcgplayer.json` (`{ updatedAt, cards: { "OP01-120|p1": [{ sub, usd, low, mid }] } }`).

9. **Codes-barres** (`barcodes.mjs`, après l'assemblage, et à la fin de `sealed-licences.mjs`) : index des codes UPC / EAN
   imprimés sur les boîtes, pour le scan des codes-barres de l'app. Sources : le champ « UPC » du catalogue TCGplayer
   (gardé par la récolte dans `raw/`, champ `upc`, puis publié dans le champ `barcodes` des produits), les codes ajoutés
   à la main dans `curated/<licence>-<langue>.json` (champ `barcodes` d'un produit) et `curated/barcodes.json`.
   Codes ramenés à une seule forme (UPC-A → EAN-13 avec un 0 devant), clé de contrôle vérifiée : un code faux est écarté.
   Un même code peut désigner plusieurs produits (Pokémon réutilise souvent un code pour une vague entière : pokébox de
   Pokémon différents, ETB à deux visuels…) : l'app propose alors de choisir. Les cartons de distribution (`case`), que
   TCGplayer marque souvent du code de la boîte, ne sont pas publiés. Sortie : `barcodes.json`
   (`{ version, updatedAt, count, codes: { "0196214112551": [{ "id": "pkm-en-tcp606881", "game": "pokemon", "lang": "en" }] } }`),
   entrée `barcodes` dans `index.json`. La version est une empreinte des codes (mêmes codes, même version) : les deux
   robots qui publient le fichier (`update.yml`, `sealed-licences.yml`) le refont sur l'état fusionné juste avant de
   publier, si bien qu'il réunit toujours les codes de toutes les licences.

   Coffrets japonais : TCGplayer n'en a aucun code. `barcodes-ja.mjs` (Action « Codes JAN des coffrets japonais »,
   le 5 de chaque mois et à la demande) cherche chaque coffret au nom japonais dans le catalogue de Yahoo! Shopping
   (API de recherche de produits v3, clé « Client ID » gratuite de l'auteur dans le secret `YAHOO_APPID` ; sans
   elle, l'étape ne fait rien). Un code n'est gardé que s'il est sûr : code JAN de The Pokémon Company (préfixe
   4521329), nom propre du produit dans l'offre, même genre de produit (display « BOX » ou booster seul), donné par au
   moins deux boutiques et sans autre code à égalité. Sortie `generated/barcodes-ja.json` ; un produit trouvé n'est
   plus cherché. Données : « Web Services by Yahoo! JAPAN ».

   Ajouter un code à la main (produit français, japonais… que TCGplayer ne connaît pas) : dans `curated/barcodes.json`,
   `{ "codes": { "<code lu sous les barres>": "<id du produit>" } }` (ou une liste d'identifiants). Le robot signale un
   code faux ou un produit inconnu dans le résumé de l'Action. Dans l'app, un code inconnu peut aussi être relié à un
   produit sur l'appareil seulement (rien n'est envoyé) ; le bouton « Exporter mes codes reliés » du scanner en fait un
   fichier au format de `curated/barcodes.json` (avec les noms des produits, pour vérifier), que l'auteur colle ici.

Les catalogues TCGplayer de `cards/<licence>/` gardent aussi, pour chaque finition, le prix bas (`low`) et le prix
médian des annonces (`mid`) en plus du prix du marché (`usd`), pour la fenêtre « Détail des prix » de l'app.

Les produits déduits portent un champ `derived` (nom anglais d'origine) ; ceux du catalogue manuel, `verified: true`.

**Empreintes des listes d'extensions** (`versions.mjs`, à la fin de la chaîne) : une empreinte par licence de la
liste des extensions telle que l'app la lit (TCGdex, Scryfall, YGOPRODeck, Lorcast, punk-records, catalogues du
robot). L'app lit `cards/versions.json` une fois par jour et ne relit la liste d'une licence que si son empreinte a
changé : une nouvelle extension apparaît le lendemain, sans nouveau build.

**Images d'attente de TCGplayer** (`tcgplayer-placeholders.mjs`) : sur une extension qui vient de sortir, TCGplayer
met souvent une image provisoire (dos de carte) tant que la vraie photo n'est pas prête, puis la remplace à la même
adresse. Le robot compare les images des extensions des 6 derniers mois (même image sur au moins 5 cartes de noms
différents = image d'attente) : elles sortent de `cards/pokemon-tcgplayer.json`, et dans `cards/<licence>/` l'adresse
passe de `image` à `pendingImage` jusqu'à l'arrivée de la vraie photo. Liste pour l'app :
`cards/tcgplayer-waiting.json` (`waiting` : encore en attente ; `cleared` : vraie photo arrivée, 30 derniers jours).

**Relance après échec** (`.github/workflows/relance.yml`) : quand une tâche du robot échoue (site source
injoignable, panne passagère), ses étapes en échec sont relancées 15 min plus tard, puis 1 h après le premier
échec si besoin. Deux essais au plus, jamais de relance d'une relance : pas de boucle. Tout se passe sur GitHub,
gratuitement (dépôt public). Les tâches tournent sous Node 24.

## Index du scan à l'image (branche `scan`)

Thothectio reconnaît une carte à l'image **sans rien télécharger d'avance ni rien enregistrer** grâce à cet index,
lu en mémoire par l'app. Une seconde Action (`.github/workflows/scan-index.yml`, chaque nuit après le catalogue,
et à la demande avec un choix de licences et un temps maximal) le construit avec `scripts/scan-index.mjs` :

- pour chaque carte connue de sa source (TCGdex, Scryfall, YGOPRODeck, Lorcast, punk-records, Riftcodex, et `cards/` pour
  Dragon Ball, Digimon, Palworld, Cyberpunk, Gundam, World of Warcraft, Flesh and Blood, Sorcery), l'image est téléchargée une fois et réduite à une **empreinte** de 512 bits
  (`scripts/scan/fingerprint.mjs`, copie conforme du calcul de l'app, vérifiée au démarrage par `scripts/scan/vector.json`) ;
- la **fiche** de la carte (champs bruts de la source : nom, numéro, rareté, variantes…, **sans les cotes**) est publiée avec :
  l'app l'affiche aussitôt, sans attendre la source, en la convertissant avec les mêmes fonctions que pour un pack
  téléchargé (identifiants de cartes identiques). Les cotes restent demandées à la source, à la demande ;
- **incrémental** : empreintes et fiches déjà publiées sont reprises, seules les nouvelles cartes sont traitées, les plus
  récentes d'abord. La première construction complète prend plusieurs nuits (environ 300 000 images, dont 100 000 pour Magic) ;
- publié sur la branche **`scan`**, remplacée à chaque passe (pas d'historique qui grossit), en deux commits :
  les données, puis `index.json` qui indique ce commit. L'app lit `index.json` sur GitHub (toujours à jour) et les données
  sur **jsDelivr** à l'adresse immuable de ce commit (cache CDN permanent), avec GitHub en secours.

On ne publie pas les images : seulement leur adresse.

```
index.json                                 { fp, fmt, updatedAt, commit, files: { "pokemon-fr": { game, lang, count, total, records, bytes, parts } } }
<licence>-<langue>.<n>.<empreinte>.json    { fp, fmt, game, lang, sets: [...], keys: [...], imgs: [...], cards: [...] }
<licence>-<langue>.<n>.<empreinte>.bin     n × 64 octets : carte entière (8 × uint32 LE), puis illustration (8 × uint32 LE)
pokemon-dates.json                         { updatedAt, dates: { <langue>: { <extension TCGdex>: "AAAA-MM-JJ" } } } (dates de sortie : la liste des extensions de TCGdex n'en donne pas)
state/                                     listes complètes et images en échec, pour la passe suivante
```

Un fichier contient au plus 20 000 cartes (limite de jsDelivr) et son nom change avec son contenu.
Le sens de `keys[i]`, `cards[i]` et `sets` selon la licence est décrit en tête de `scripts/scan-index.mjs`.

Versions Pokémon en plus de TCGdex (`scripts/pokemon-variants.mjs`, `cards/pokemon-variants.json`) : `league`
(tampons de ligue), `leagueAlt` (cartes de ligue numérotées « 68a/73 », absentes de TCGdex, image TCGplayer) et
`jumbo` (groupe TCGplayer « Jumbo Cards », plus `curated/pokemon-jumbo.json` pour les jumbos que TCGplayer ne vend
pas). JCC Pokémon Pocket (A1, A1a, B1, P-A…) n'entre pas dans l'index du scan.

Cartes japonaises récentes (`scripts/jp-cards.mjs`, `cards/pokemon-ja/`) : le site officiel met en ligne les cartes
au-delà du total imprimé (AR, SR, SAR, MUR) plusieurs semaines après la sortie. En attendant, elles sont reprises du
catalogue japonais de TCGplayer (TCGCSV, catégorie 85), avec sa photo (`"src": "tcgplayer"`) et le nom japonais de la
carte du même nom dans l'extension (sinon le nom du Pokémon traduit, sinon le nom anglais). Dès que le site officiel
publie la carte, c'est sa fiche qui est gardée.

Fichiers : Pokémon dans les 15 langues TCGdex (français, anglais et japonais d'abord), One Piece (anglais, japonais,
français), Magic, Yu-Gi-Oh!, Lorcana, Riftbound, Dragon Ball, Digimon, Palworld, Cyberpunk, Gundam, World of Warcraft, Flesh and Blood, Sorcery (anglais).

Essai local, sans réseau : `SCAN_LIST_FILE=liste.json SCAN_OUT=/tmp/scan node scripts/scan-index.mjs`
(après `npm i --no-save sharp`), avec une liste `[{ "game", "lang", "entries": [{ "key", "img", "set"?, "rec"? }] }]`.

## Cartes ajoutées à la main

Pour les cartes qu'aucune source ne connaît (vieilles promos japonaises, Mew ancien en français, promos sans numéro…).
On les décrit dans **`curated/cards.json`** ; à chaque modification poussée sur `main`, le robot vérifie le fichier et
publie `cards/curated.json`, que l'app lit (une fois par jour au plus). Dans l'app, ces cartes apparaissent dans la
recherche, dans leur extension (Licences) et dans la fiche, avec la mention « Carte ajoutée à la main ». Le scan à
l'image les reconnaît à partir de la nuit suivante (index du scan), grâce à leur photo.

Une erreur de saisie (champ obligatoire manquant, langue ou finition inconnue, identifiant en double) bloque ce
fichier seulement : la version déjà publiée reste en place (le scan, lui, ignore ces cartes jusqu'à correction), le
reste du catalogue se met à jour, et l'erreur est affichée dans le résumé de la tâche (onglet Actions).

```json
{
  "photos": "Borypb/thothectio-photos",
  "sets": [
    { "id": "pkm-cur-jp-promos", "game": "pokemon", "name": "Promos japonaises anciennes", "series": "Promos", "releasedAt": "1997-01-01" }
  ],
  "cards": [
    { "id": "ja-pikachu-corocoro", "game": "pokemon", "lang": "ja", "set": "pkm-cur-jp-promos",
      "name": "ピカチュウ", "nameEn": "Pikachu", "finish": "holo", "tags": ["promo"], "label": "CoroCoro",
      "photo": "pokemon/ja/pikachu-corocoro.jpg" },
    { "id": "fr-mew-ancien", "game": "pokemon", "lang": "fr", "set": "pkm-basep", "setName": "Promos Wizards",
      "name": "Mew ancien", "nameEn": "Ancient Mew", "finish": "holo", "tags": ["promo"],
      "photo": "pokemon/fr/mew-ancien.jpg" }
  ]
}
```

**`sets`** : extensions créées pour ces cartes, quand aucune extension existante ne convient.

| Champ | | |
|---|---|---|
| `id` | obligatoire | unique ; commence par le préfixe de la licence (`pkm-` pour Pokémon), par exemple `pkm-cur-…` |
| `game` | obligatoire | `pokemon`, `onepiece`, `magic`, `yugioh`, `lorcana`, `digimon`, `dragonball`, `riftbound`, `palworld`, `cyberpunk`, `gundam`, `wow`, `fab`, `sorcery` |
| `name` | obligatoire | nom affiché |
| `releasedAt`, `series`, `printedTotal` | facultatifs | date (AAAA-MM-JJ), série, nombre de cartes imprimé |

**`cards`** : une ligne par impression (une même carte en holo et en normale = deux lignes).

| Champ | | |
|---|---|---|
| `id` | obligatoire | unique, ne change plus ensuite (il sert d'identifiant à la carte dans les collections) |
| `game`, `lang` | obligatoires | licence ; langue de la carte : `fr`, `en`, `ja`, `de`, `es`, `it`, `pt`, `ko`, `zh` (traditionnel), `zh-cn`, `nl`, `pl`, `ru`, `th`, `id` |
| `set` | obligatoire | une extension de `sets`, ou une extension déjà connue de l'app (Pokémon : `pkm-` suivi de l'identifiant TCGdex, `pkm-basep` pour les promos Wizards) |
| `setName` | conseillé si `set` existe déjà | nom de l'extension, affiché tant que l'app ne l'a pas en mémoire |
| `name` | obligatoire | nom imprimé sur la carte |
| `nameEn` | conseillé | nom anglais (la recherche le trouve aussi) |
| `number` | si imprimé | numéro tel qu'imprimé ; sans numéro, laisser vide |
| `finish` | facultatif | `normal` (par défaut), `holo`, `reverse`, `metal` |
| `tags` | facultatif | `promo`, `stamped`, `first_edition`, `full_art`, `alt_art`, `special_alt`, `parallel`, `jumbo`, `master_ball`, `poke_ball`, `leader`, `manga`, `lucky` |
| `label` | facultatif | mention courte affichée sur la carte (« CoroCoro », « Tampon Ligue »…) |
| `rarity`, `releasedAt` | facultatifs | rareté, date de sortie (sinon celle de l'extension) |
| `photo` | conseillé | chemin dans le dépôt `photos`, ou adresse complète d'une image |
| `showPhoto` | facultatif | `false` : la photo sert au scan mais n'est pas affichée dans l'app |
| `source`, `note` | facultatifs | d'où vient l'information (lien, référence) ; non publiés |
| `cardmarket`, `tcgplayer` | facultatifs | numéro du produit chez Cardmarket (liste publique `products_singles_<jeu>.json`) ou TCGplayer : la carte reçoit sa cote chaque nuit (Pokémon : `cards/pokemon-prices.json`, champ `ids`) |
| `cardmarketUrl` | facultatif | page de la carte chez Cardmarket (`https://www.cardmarket.com/en/…`) : « Voir les offres » l'ouvre, dans la langue de l'app, au lieu d'une recherche par nom |
| `allLangs` | facultatif | `true` : édition d'une carte sans langue propre (Ancient Mew, écrit en glyphes), montrée dans toutes les langues ; ses éditions sont les versions d'une même carte (même extension et même numéro), quelle que soit leur langue d'impression |
| `variant` | facultatif | clé de version imposée : l'impression devient `extension:numéro:langue:variant` (sinon finition suivie de `-curated`). La clé d'une impression que la source connaît déjà (`holo-cosmos` pour Ancient Mew en anglais chez TCGdex) la **complète** (image, mention, lien, rang) au lieu d'en créer une autre |
| `order` | facultatif | rang parmi les éditions de la carte (1, 2, 3…) |
| `aka` | facultatif | autres noms trouvés par la recherche (`["古代ミュウ", "고대 뮤"]`) |
| `marks` | facultatif | mentions imprimées propres à l'édition, lues par le scan dans le bas de la carte (`["nintedo"]`, `["2019"]`) : une mention lue désigne l'édition ; sans mention lue, l'image départage les éditions qui n'en ont pas |

**Photos** : dans un dépôt GitHub **public** à part (`photos`, par exemple `Borypb/thothectio-photos`), qu'on peut
fermer à tout moment sans toucher à ce dépôt. Pour que le scan reconnaisse la carte, la photo doit être :

- **recadrée au ras de la carte**, sans fond autour (le robot prévient dans l'onglet Actions quand le format s'éloigne
  de 63 × 88) ; le scanner de documents de l'iPhone (Notes ou Fichiers › Scanner des documents) recadre et redresse tout seul ;
- **de face**, à plat, **hors sleeve**, sans reflet sur l'illustration, lumière du jour ;
- au moins 600 pixels de haut, en JPEG, PNG ou WebP.

Pour remplacer une photo, lui donner **un nouveau nom** : le robot garde l'empreinte d'une adresse déjà traitée.

Tant que le dépôt des photos n'existe pas, une photo peut aussi être rangée dans **`photos/`** de ce dépôt-ci et
donnée par son adresse complète (`https://raw.githubusercontent.com/Borypb/thothectio-sealed/main/photos/…`) : c'est
le cas des versions japonaises et coréenne d'Ancient Mew.

### Images de remplacement

**`curated/images.json`** : image pour une carte que la source connaît mais sans image, ou avec une image fausse
(Ancient Mew international : rien chez TCGdex, dos de carte chez TCGplayer). Clé : identifiant de la carte chez
TCGdex (« `<extension>-<numéro>` ») ; valeur : chemin dans ce dépôt (`photos/…`, le fichier doit exister) ou adresse
complète. Publiée dans `cards/curated.json` (champ `images`) : l'app la montre quand la carte n'a pas d'image à elle, et
le scan à l'image s'en sert à la passe suivante.

```json
{ "pokemon": { "miscp-001": "photos/pokemon/en/ancient-mew-2000.webp" } }
```

### Logos d'extension

**`curated/logos.json`** : logo pour une extension dont la source ne fournit pas de logo, ou un logo qui ne s'affiche
pas (Collection Classique 30e Anniversaire, Nuit Noire). Clé : identifiant de l'extension chez la source (Pokémon :
TCGdex) ; valeur : chemin dans ce dépôt ou adresse complète. Publié dans `cards/curated.json` (champ `logos`) : l'app
ne s'en sert que quand aucun logo de la source ne s'affiche.

```json
{ "pokemon": { "30th-c": "https://images.scrydex.com/pokemon/me55c-logo/logo" } }
```

Le scan à l'image n'a d'index que pour Pokémon (15 langues), One Piece (anglais, japonais, français) et l'anglais des
autres licences : ailleurs, la carte est dans la recherche et le catalogue, pas dans le scan.

## index.json

```json
{
  "version": 1,
  "updatedAt": "2026-10-10",
  "kinds": { "etb": "Coffret Dresseur d'Élite", "booster_box": "Display" },
  "games": {
    "pokemon": {
      "files": {
        "fr": { "file": "pokemon-fr.json", "version": 3, "count": 412 },
        "en": { "file": "pokemon-en.json", "version": 7, "count": 2180 }
      }
    }
  }
}
```

L'app télécharge `index.json` (une fois par jour au plus), puis seulement les fichiers dont la `version` a changé.
Les versions sont gérées par `build.mjs` : pour corriger un produit, modifie `curated/` puis lance `node scripts/build.mjs`
(ou laisse l'Action de la nuit s'en charger).

## Format d'un produit

```json
{
  "id": "pkm-fr-sv03-etb",
  "kind": "etb",
  "name": "Coffret Dresseur d'Élite Flammes Obsidiennes",
  "lang": "fr",
  "setIds": ["pkm-sv03"],
  "releasedAt": "2023-08-11",
  "contents": [
    { "type": "booster", "setId": "pkm-sv03", "qty": 9 },
    { "type": "promo", "cardId": "pkm-svp:056:fr:holo" }
  ],
  "extras": ["65 protège-cartes", "45 cartes Énergie"],
  "editions": ["Koraidon", "Miraidon"],
  "image": "images/pkm-fr-sv03-etb.webp",
  "msrp": { "eur": 54.99 },
  "aliases": ["etb", "flammes obsidiennes"]
}
```

| Champ | Obligatoire | Rôle |
|---|---|---|
| `id` | oui | `<licence>-<langue>-<extension>-<type>`, unique et **jamais modifié** (les albums s'y réfèrent) |
| `kind` | oui | une clé de `kinds` dans `index.json` |
| `name` | oui | nom commercial dans la langue du produit |
| `lang` | oui | `fr`, `en`, `ja`… |
| `setIds` | non | extensions liées, mêmes identifiants que l'app (`pkm-sv03`, `op-op09`, `mtg-woe`…) |
| `releasedAt` | non | date de sortie `AAAA-MM-JJ` |
| `contents` | non | boosters (`setId`, `qty`) et cartes promo (`cardId` au format de l'app, ou `name` à défaut) |
| `extras` | non | accessoires, en texte libre |
| `editions` | non | versions visuelles d'un même produit (couvertures différentes, même contenu) |
| `image` | non | chemin dans ce dépôt ou URL |
| `msrp` | non | prix public conseillé |
| `aliases` | non | mots-clés pour la recherche |
| `barcodes` | non | codes-barres imprimés sur la boîte (EAN-13, ou UPC-A à 12 chiffres ; voir « Codes-barres ») |

## Couverture

- Pokémon : tout le catalogue scellé TCGplayer en anglais et en japonais ; en français, les équivalents déduits
  plus le catalogue vérifié (ETB et displays Écarlate et Violet / Méga-Évolution, Collection Ultra Premium 151).
- À venir : autres licences, autres langues européennes.

Non affilié à Nintendo, The Pokémon Company, Bandai, Wizards of the Coast, Konami, Ravensburger, Riot Games, Pocketpair,
Blizzard Entertainment, Upper Deck, Cryptozoic.

5. **Cartes** (`cards.mjs`) : cartes des licences sans API publique — Dragon Ball Super Fusion World, Palworld, Digimon, Riftbound, Cyberpunk, Gundam, World of Warcraft, Flesh and Blood, Sorcery —
   depuis le catalogue TCGplayer (TCGCSV), avec images du CDN TCGplayer et cote du jour en $.
   `cards/index.json` liste les extensions ; une extension = un fichier `cards/<licence>/<groupId>.json`.

   **World of Warcraft TCG** (2006-2013) : le catalogue TCGplayer est complété par la liste de
   [wowcards.info](https://www.wowcards.info) — **créé par Richard Kämmerer, maintenu par Xavier** —, lue avec son accord
   une fois par mois (`wow-cards.mjs`, Action `wow-cards.yml`, une page toutes les 1,5 s, sans lire les pages des cartes)
   et publiée dans `cards/wow-wowcards.json`. Chaque nuit, `wow-merge.mjs` :
   - complète les cartes TCGplayer (numéro, type, coût, artiste ; image du site quand TCGplayer n'en a pas, sinon image de
     secours `altImages`) et ajoute les cartes de l'édition absentes de TCGplayer, quand l'extension et l'édition se
     correspondent ;
   - publie à part les éditions absentes de TCGplayer (Reign of Fire, Crown of the Heavens, decks de raid, promos…) :
     `cards/wow/wcx-<code>.json`, sans cote TCGplayer (cote Cardmarket quand elle est retrouvée). Dates de sortie au mois
     près d'après [warcraft.wiki.gg](https://warcraft.wiki.gg/wiki/Warcraft_TCG).
   **En français** : les cartes des extensions traduites (Héros d'Azeroth, À travers la Porte des Ténèbres, Les Feux de
   l'Outreterre, La Marche de la Légion, Les Serviteurs du Traître, Molten Core) viennent de
   [wowtcgfr.com](https://wowtcgfr.com) — **créé et maintenu par Aeron**, avec son accord ; communauté :
   [Discord](https://discord.gg/EX9fQqyyzg) —, lues une fois par mois avec la liste anglaise (`wow-fr.mjs`, une page
   d'extension chacune) et publiées dans `cards/wow-wowtcgfr.json`. `wow-merge.mjs` les relie aux cartes anglaises par
   l'édition et le numéro : chaque carte reçoit `tr.fr` (nom, type, image), l'extension `languages: ["en", "fr"]` et
   son nom français ; l'index des noms (`names.json`) contient aussi les noms français.
   L'index du scan ne télécharge que les images TCGplayer.

   **Sorcery: Contested Realm** : le catalogue TCGplayer est complété chaque nuit par la liste officielle de l'éditeur
   ([api.sorcerytcg.com/api/cards](https://api.sorcerytcg.com/api/cards) : toutes les cartes et leurs impressions, sans
   image ni cote), par `sorcery-api.mjs`. Chaque impression officielle est rapprochée d'une carte TCGplayer (nom,
   extension, finition, produit) ; celles que TCGplayer n'a pas sont ajoutées, sans image ni cote (`source: "sorcery-api"`,
   finition donnée par une ligne de cote vide) :
   - à leur extension TCGplayer (Crusade et Jihad d'Alpha et Beta, jetons de boîte, avatars des decks de Gothic…) ;
   - les promos Dust à « Dust Reward Promos », celles du Welcome Kit à « Welcome Kit Promos » ;
   - les autres promos (Organized Play, dont les avatars Rainbow, Draft Kit, Alpha Investments…) à une extension à part
     « Promos » (`cards/sorcery/api-promos.json`, groupe 77 000 999).
   Une extension officielle que TCGplayer n'a pas encore n'est pas ajoutée (il la liste en quelques jours). Copie de
   secours de la liste : `cards/sorcery-api.json`.
