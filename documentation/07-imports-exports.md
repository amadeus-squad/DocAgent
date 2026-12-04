# 07 — Imports et exports de documents

## 1. Périmètre

DocAgent accepte **16 extensions** à l'import et propose **16 formats** côté serveur à l'export, plus un export **JSON** généré dans le navigateur.

La philosophie est volontairement conservatrice :

- on extrait du **texte** et une structure Markdown légère ;
- on ne conserve pas la mise en page d'origine ;
- on n'exécute ni macro, ni script, ni formule, ni ressource externe ;
- les conversions sont explicites et les limites sont basses.

## 2. Extensions prises en charge

Définies dans `backend/shared/formats.ts` (copie vérifiée dans `frontend/src/shared/formats.ts`) :

```ts
export const importExtensions = [
  '.pdf', '.docx', '.doc', '.txt', '.md', '.xlsx', '.xls', '.csv',
  '.pptx', '.ppt', '.odt', '.ods', '.rtf', '.html', '.htm', '.xml',
] as const;
```

L'export serveur accepte exactement les mêmes extensions, sans le point.

## 3. Pipeline d'import

```mermaid
flowchart LR
  A[Fichier choisi] --> B{Extension et taille côté client}
  B -->|refus| E1[Message local]
  B -->|ok| C[POST /api/import multipart]
  C --> D[multer mémoire 8 Mo]
  D --> F[imports.ts]
  F --> G[Sous-processus Node borné]
  G --> H[extractDocument]
  H --> I[Parseur du format]
  I --> J[Nettoyage et limites]
  J --> K[Importé ou ImportError]
  K --> L[Réponse JSON]
```

### Étapes

1. Le client vérifie l'extension et la taille (8 Mo) avant l'envoi.
2. `multer` stocke le fichier en mémoire, un seul fichier, 8 Mo maximum.
3. `imports.ts` refuse si deux imports sont déjà en cours (`IMPORT_BUSY`).
4. Un sous-processus est lancé avec :
   - `--max-old-space-size=192` ;
   - `tsx` et `import-worker.ts` ;
   - un environnement réduit à `PATH`, `LANG=C.UTF-8` et `NODE_ENV=production` ;
   - le fichier transmis en base64 sur `stdin`.
5. Le worker appelle `extractDocument(filename, buffer)`.
6. La sortie JSON est limitée à **1 Mo** ; le processus est tué après **15 secondes**.
7. Le backend renvoie `{ title, content, format, warnings }` ou une `ImportError`.

Le sous-processus est une isolation de **processus**, pas un bac à sable système complet : il limite la mémoire, le temps et l'environnement, mais ne s'appuie pas sur seccomp, conteneur ou pare-feu.

## 4. Formats d'import

| Format | Détection / validation | Mécanisme | Bibliothèque | Remarques |
| --- | --- | --- | --- | --- |
| `.pdf` | signature `%PDF-` | extraction de la couche texte | `pdf-parse` (import interne) | pas d'OCR ; images/scans ignorés ; avertissement |
| `.docx` | ZIP valide, `word/document.xml` | validation XML puis conversion HTML → Markdown | `yauzl`, `saxes`, `mammoth`, `cheerio` | titres, listes, tableaux, liens ; images remplacées par un libellé |
| `.doc` | RTF si `{\rtf`, sinon OLE/CFB | `WordExtractor` | `cfb`, `word-extractor` | corps + zones de texte + notes ; en-têtes/pieds exclus |
| `.txt` | texte UTF-8/UTF-16 valide | décodage strict | `TextDecoder` | octets de contrôle binaires refusés |
| `.md` | identique à `.txt` | décodage strict | `TextDecoder` | aucun rendu Markdown à l'import |
| `.xlsx` | ZIP, `xl/workbook.xml` | lecture des valeurs en cache | `xlsx` | 50 feuilles, 1 000 lignes, 100 colonnes max ; formules non recalculées |
| `.xls` | OLE/CFB, flux `Workbook` ou `Book` | lecture des valeurs | `xlsx`, `cfb` | mêmes limites ; macros non exécutées |
| `.ods` | ZIP, `mimetype` ODS | lecture des valeurs | `xlsx`, `yauzl` | chiffrement détecté via le manifeste |
| `.csv` | décodage UTF-8 sinon Windows-1252 | première feuille | `xlsx` | 1 000 lignes / 100 colonnes ; champs conservés en texte |
| `.pptx` | ZIP, `ppt/presentation.xml` + relations | texte des diapositives | `yauzl`, `saxes` | 200 diapositives max ; images/animations/graphiques ignorés |
| `.ppt` | OLE/CFB | révision active, ordre d'affichage | `cfb`, `iconv-lite` | texte uniquement ; avertissement spécifique |
| `.odt` | ZIP, `mimetype` ODT, `content.xml` | titres, paragraphes, tableaux | `yauzl`, `saxes` | tableaux convertis en Markdown |
| `.rtf` | en-tête `{\rtf` | extraction de paragraphes | `rtf-parser` | tableaux complexes à vérifier ; avertissement |
| `.html`, `.htm` | décodage texte | nettoyage et extraction | `cheerio` | scripts/styles/iframes/head supprimés ; aucun JS exécuté |
| `.xml` | XML bien formé | parcours et extraction texte/attributs | `saxes` | DTD et entités personnalisées interdites ; 100 000 nœuds, profondeur 100 |

### Détails utiles

- **PDF** : seules les couches texte sont lues. Un scan sans OCR produit `EMPTY_FILE`.
- **DOCX** : `mammoth` produit du HTML, puis `docx-markdown.ts` le convertit en Markdown. Les images deviennent `[image]` ou `[image : alt]`.
- **DOC** : le fichier peut être un RTF déguisé ; ce cas est détecté avant l'analyse OLE. Le drapeau de chiffrement du FIB est vérifié.
- **Tableurs** : les formules, macros, DDE et liens externes ne sont jamais évalués. Seules les valeurs enregistrées sont lues.
- **CSV** : l'encodage UTF-8 est tenté d'abord ; en cas d'échec, Windows-1252 est utilisé si le fichier ne contient pas d'octet nul.
- **HTML** : `cheerio` ne charge aucune ressource et n'exécute aucun script. Les tableaux sont convertis en tableaux Markdown.
- **XML** : `<!DOCTYPE` et `<!ENTITY` sont refusés (`UNSAFE_XML`) pour éviter les entités externes.
- **PPTX** : les diapositives sont lues dans l'ordre des relations de présentation ; seuls les textes des formes sont extraits.
- **PPT** : seules les diapositives de la révision active sont lues, pas le masque ni les notes.

## 5. Limites et erreurs d'import

| Limite | Valeur | Effet | Code |
| --- | --- | --- | --- |
| Taille du fichier | 8 Mo | refus par multer avant extraction (400, sans code) | — |
| Texte extrait | 40 000 caractères | refus | `TEXT_LIMIT` |
| Imports simultanés | 2 (global) | refus | `IMPORT_BUSY` (429) |
| Durée d'extraction | 15 s | sous-processus tué | `IMPORT_TIMEOUT` (422) |
| Mémoire du worker | 192 Mo | crash contrôlé | `INVALID_FILE` |
| Sortie du worker | 1 Mo | processus tué | `IMPORT_TIMEOUT` |
| Archive décompressée | 20 Mo | refus | `ARCHIVE_LIMIT` |
| Entrées d'archive | 2 000 | refus | `ARCHIVE_LIMIT` |
| Nœuds XML | 100 000 | refus | `ARCHIVE_LIMIT` |
| Profondeur XML | 100 | refus | `ARCHIVE_LIMIT` |
| Feuilles | 50 | refus | `TEXT_LIMIT` |
| Lignes / colonnes | 1 000 / 100 | refus | `TEXT_LIMIT` |
| Diapositives PPTX | 200 | refus | `TEXT_LIMIT` |

### Codes d'erreur

```json
{
  "error": "Le contenu extrait dépasse 40 000 caractères. Découpez le document / Extracted text exceeds 40,000 characters. Split the document.",
  "code": "TEXT_LIMIT"
}
```

Les messages sont bilingues français/anglais. Ils sont produits par `backend/import-errors.ts`.

### Avertissements

Les avertissements ne bloquent pas l'import ; ils informent sur les pertes :

- PDF sans OCR ;
- présentation sans images ni animations ;
- ancien PowerPoint limité à la révision active ;
- tableur sans recalcul de formules ni graphiques ;
- RTF sans mise en forme.

L'interface les affiche après création du document.

## 6. Sécurité des imports

| Mesure | Implémentation |
| --- | --- |
| Liste blanche d'extensions | `importExtensions` |
| Vérification de signature | PDF, ZIP, OLE, ODT/ODS, RTF |
| Fichiers chiffrés | détection OLE, OOXML, ODF, FIB Word |
| Zip bomb | taille décompressée réelle, nombre d'entrées, profondeur |
| Traversée de chemin | refus de `..`, `/` initial et `\` |
| Doublons d'entrées | refus |
| XML externe | DTD/entités interdites |
| HTML actif | scripts, styles, iframes, objets supprimés ; aucun JS exécuté |
| Macros/formules | jamais exécutées |
| Ressources externes | jamais chargées |
| Isolement | sous-processus, mémoire/temps/env bornés |
| Persistance | aucun fichier importé n'est conservé sur disque |

Ces mesures réduisent fortement la surface d'attaque, mais ne remplacent pas un antivirus ou un sandbox OS pour un déploiement exposé à des fichiers hostiles.

## 7. Pipeline d'export

```mermaid
flowchart LR
  A[POST /api/export] --> B[Zod: title, content, format]
  B --> C[exportDocument]
  C --> D{Format}
  D --> E[Texte / Markdown / CSV / HTML / XML / RTF]
  D --> F[ODT / DOCX / XLSX / XLS / ODS]
  D --> G[PPTX / PPT / PDF]
  E --> H[Buffer]
  F --> H
  G --> H
  H --> I[En-têtes HTTP]
  I --> J[200 fichier]
```

L'export reçoit le **texte affiché** par le client, y compris les modifications non enregistrées. Le backend ne relit pas la base pour l'export.

## 8. Formats d'export

| Format | Méthode | Fidélité / limites |
| --- | --- | --- |
| `txt` | titre + contenu | texte brut, aucune structure |
| `md` | contenu, précédé de `# titre` si absent | conserve le Markdown-like stocké |
| `csv` | premier bloc `## Feuille` ou contenu complet | BOM UTF-8 ; une seule feuille ; pas de typage |
| `html`, `htm` | document HTML complet | contenu échappé, CSS intégré, tableaux/listes ; aucun script |
| `xml` | `<document><title>…</title><content>…</content></document>` | contenu échappé ; structure minimale |
| `rtf` | en-tête RTF, titres et puces | Unicode échappé ; tableaux non rendus |
| `odt` | ODF 1.3, ZIP avec `mimetype` en premier | titres, puces, tableaux ; styles simples |
| `docx` | `docx` | titres, puces, tableaux, gras/italique/code ; pas de mise en page avancée |
| `xlsx` | `xlsx` | feuilles issues des titres `##` ; sinon une feuille |
| `xls` | `xlsx` en BIFF8 | ancien format Excel, contenu texte |
| `ods` | `xlsx` en ODS | feuilles issues des titres `##` |
| `pptx` | `pptxgenjs` | titres `##` → diapositives ; sinon découpage par 10 lignes |
| `pdf` | `pdfkit`, A4, DejaVu Sans | texte, titres, alignement RTL ; tableaux non rendus |
| `doc` | converti en **DOCX** | `X-DocAgent-Converted: 1` |
| `ppt` | converti en **PPTX** | `X-DocAgent-Converted: 1` |
| `json` | **navigateur uniquement** | `POST /api/export` refuse `json` |

### Détails par format

- **Markdown** : si le contenu commence déjà par `#`, aucun titre n'est ajouté.
- **CSV** : les imports de tableur sont stockés sous forme de blocs `## NomDeFeuille`. L'export CSV ne prend que le **premier** bloc.
- **HTML** : le contenu est systématiquement échappé (`&`, `<`, `>`, `"`). Les scripts ne peuvent pas être injectés par le texte du document.
- **XML** : échappement de `&`, `<`, `>`, `"`, `'`.
- **RTF** : les caractères non ASCII sont convertis en séquences `\uN`. Les tableaux Markdown ne sont pas rendus.
- **ODT** : le `mimetype` est stocké sans compression et en premier, conformément au format ODF.
- **DOCX** : le Markdown léger est interprété pour les titres, listes, tableaux, gras, italique et code. Les images ne sont pas incluses.
- **XLSX/XLS/ODS** : les titres `##` deviennent des feuilles. Le corps est analysé comme du CSV/TSV par `xlsx` ; en cas d'échec, chaque ligne devient une cellule.
- **PPTX** : si le document contient des titres `##`, chaque titre devient une diapositive. Sinon, une diapositive de titre est ajoutée, puis le texte est découpé par paquets de 10 lignes. Le corps est tronqué à 1 800 caractères par diapositive.
- **PDF** : la police DejaVu Sans est incluse dans `backend/assets/fonts/DejaVuSans.ttf`. Les lignes contenant des caractères arabes/hébreux sont alignées à droite. Les tableaux ne sont pas dessinés ; chaque ligne est écrite telle quelle.
- **`.doc` et `.ppt`** : les binaires Word 97/PowerPoint 97 ne sont pas réécrits. DocAgent produit un DOCX/PPTX moderne et l'annonce dans les en-têtes.

## 9. Nom de fichier et en-têtes

Le nom est construit ainsi :

```ts
safeName(title) + '-modifie.' + actualFormat
```

- normalisation NFC ;
- remplacement des caractères non alphanumériques par `-` ;
- limite de 80 caractères ;
- fallback `document`.

Réponse :

```http
Content-Type: application/pdf
Content-Disposition: attachment; filename="rapport-modifie.pdf"; filename*=UTF-8''rapport-modifie.pdf
X-DocAgent-Format: pdf
X-DocAgent-Converted: 0
X-Content-Type-Options: nosniff
```

## 10. Export JSON côté navigateur

L'export JSON n'est **pas** une route serveur. Le composant construit un objet :

```json
{
  "title": "Rapport d'atelier",
  "content": "Texte affiché…",
  "savedVersion": 3,
  "hasUnsavedChanges": true,
  "language": "fr"
}
```

Il inclut donc les modifications non enregistrées. Les exports Markdown/JSON d'un résultat IA contiennent en plus `documentId`, `sourceVersion`, `action`, `status: "proposal"` et le résultat.

## 11. Limites connues

- **Aucune fidélité de mise en page** : styles, colonnes, images, en-têtes, pieds de page, notes de mise en forme et graphiques sont perdus.
- **Pas d'OCR** : les PDF scannés ne sont pas exploitables.
- **Pas de recalcul** : les formules ne sont pas évaluées et les valeurs en cache peuvent être absentes.
- **Tableaux** : rendus en DOCX/ODT/HTML/Markdown, mais pas en PDF ni en RTF.
- **CSV** : une seule feuille exportée.
- **PPTX** : découpage naïf par 10 lignes en l'absence de titres `##`.
- **PDF** : rendu ligne à ligne, sans retour à la ligne intelligent ni tableaux.
- **`.doc`/`.ppt`** : conversion vers les formats modernes, pas de round-trip binaire.
- **`pdf-parse`** : l'import passe par `pdf-parse/lib/pdf-parse.js`, un chemin interne non public ; une mise à jour majeure de la bibliothèque peut casser l'import.
- **Taille de sortie** : aucune limite explicite sur le buffer généré, mais le contenu d'entrée est borné à 40 000 caractères.

## 12. Fichiers sources

- [`../backend/shared/formats.ts`](../backend/shared/formats.ts)
- [`../backend/extract.ts`](../backend/extract.ts)
- [`../backend/imports.ts`](../backend/imports.ts)
- [`../backend/import-worker.ts`](../backend/import-worker.ts)
- [`../backend/import-errors.ts`](../backend/import-errors.ts)
- [`../backend/archive.ts`](../backend/archive.ts)
- [`../backend/office.ts`](../backend/office.ts)
- [`../backend/markup.ts`](../backend/markup.ts)
- [`../backend/docx-markdown.ts`](../backend/docx-markdown.ts)
- [`../backend/export.ts`](../backend/export.ts)

Voir aussi [05-api.md](05-api.md) pour les requêtes et [08-securite.md](08-securite.md) pour les mesures de sécurité.
