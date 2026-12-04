# DocAgent

Assistant documentaire multi-agents avec **React + TypeScript**, **Express**, **SQLite** et **Groq**.

Toute l'interface est rendue par un unique composant React : [`frontend/src/DocAgent.tsx`](frontend/src/DocAgent.tsx). Les traductions, utilitaires et styles restent dans des fichiers de support. Le backend ne s'exécute jamais dans le navigateur.

## Organisation

```text
DocAgent/
├── frontend/          # Application autonome : React, Vite, exemples et types
│   ├── src/
│   ├── examples/
│   ├── package.json
│   └── package-lock.json
├── backend/           # API autonome : Express, agents Groq et SQLite
│   ├── .env           # Clé Groq : à compléter, ignoré par Git
│   ├── package.json
│   └── package-lock.json
└── package.json       # Commandes communes facultatives pour le développement
```

Chaque partie possède tous ses fichiers et son verrouillage npm : elle peut être installée et déployée **sans copier la racine ni l'autre application**. Les types et utilitaires communs sont présents dans les deux dossiers ; `npm run check:shared` vérifie qu'ils restent identiques. La racine garde les workspaces et les tests navigateur pour le développement commun.

## Déployer séparément

- **Backend** : choisir `backend/` comme répertoire racine du service Node, Node.js ≥ 22.13, `npm ci` (y compris en environnement de production), commande de démarrage `npm start`. Définir `GROQ_API_KEY`, `GROQ_MODEL`, `APP_ORIGIN=https://votre-domaine-frontend` et `NODE_ENV=production` via les secrets de l'hébergeur. Le service écoute sur `PORT` et sur `0.0.0.0` en production ; prévoir un **volume persistant** pour `data/docagent.sqlite` et ses fichiers WAL. Voir [`backend/README.md`](backend/README.md).
- **Frontend** : choisir `frontend/` comme répertoire racine du site statique, lancer `npm ci && npm run build`, publier **`frontend/dist/`** comme dossier de sortie. Configurer sur l'hébergeur un proxy **`/api/*` vers le backend**, sous le **même domaine public que le site**, ainsi qu'une réécriture des pages vers `index.html`. Voir [`frontend/README.md`](frontend/README.md).

Le proxy Vite ne s'applique qu'au développement. Ne pas exposer l'API sous une autre origine directement dans le navigateur : la session utilise un cookie `SameSite=Strict`, et aucun secret Groq ne doit être embarqué dans le frontend. Configurer `APP_ORIGIN` sur l'origine HTTPS visible dans le navigateur, sans chemin ni slash final. Sans proxy `/api`, le site statique ne pourra pas se connecter.

## Démarrage

Prérequis : **Node.js 22.13 ou supérieur** et npm. SQLite est fourni par Node ; aucun serveur de base de données n'est nécessaire.

```bash
npm install
```

Un fichier `backend/.env` local a été créé. Sur une nouvelle installation, depuis la racine :

```bash
cp backend/.env.example backend/.env
```

Renseigner :

```dotenv
GROQ_API_KEY=votre_cle_groq
GROQ_MODEL=identifiant_exact_du_modele
```

Choisir un modèle disponible dans la console Groq, avec prise en charge du mode JSON et un contexte suffisant pour les documents. Aucun identifiant de modèle n'est imposé.

```bash
npm run dev
```

Ouvrir **http://localhost:5173**, puis créer un compte. Le backend écoute sur `127.0.0.1:3001` et Vite lui transmet `/api`.

Le frontend utilise le port fixe **5173**. S'il est occupé, arrêter l'ancienne instance au lieu d'utiliser un autre port. `backend/.env` autorise par défaut `http://localhost:5173` et `http://127.0.0.1:5173`. Si le port backend change, régler `DOCAGENT_BACKEND_URL` dans `frontend/.env` : le frontend ne lit plus les fichiers du backend.

En cas d'erreur « Origine non autorisée », vérifier que l'adresse exacte du navigateur (protocole, hôte et port, sans chemin ni slash final) figure dans `APP_ORIGIN`, puis redémarrer le backend. Ne pas utiliser `*` ni désactiver ce contrôle.

Pour lancer les deux parties séparément, dans deux terminaux depuis la racine :

```bash
npm run dev --workspace backend
```

```bash
npm run dev --workspace frontend
```

**Sans configuration Groq**, les comptes, les imports, l'édition, les versions et les exports fonctionnent ; les actions IA affichent un message demandant de compléter `backend/.env`.

## Fonctionnalités

- Comptes avec mots de passe hachés et sessions dans des cookies HttpOnly.
- Documents isolés par utilisateur et sauvegardés dans SQLite.
- Historique et restauration d'une version sous forme d'une nouvelle version.
- Imports TXT, Markdown, PDF textuel, Word `.docx`/`.doc`, Excel `.xlsx`/`.xls`, CSV, PowerPoint `.pptx`/`.ppt`, OpenDocument `.odt`/`.ods`, RTF, HTML et XML, jusqu'à 8 Mo et 40 000 caractères. Les titres, listes et tableaux Word/OpenDocument sont conservés sous forme structurée.
- Extraction isolée dans un sous-processus borné (mémoire, durée, taille décompressée) ; macros, scripts, formules et ressources externes ne sont jamais exécutés.
- Interface française, anglaise et arabe avec disposition RTL.
- Sur smartphone et tablette, navigation repliable avec accès clavier et raccourci Échap ; éditeur et assistant adaptent leurs dimensions à la largeur disponible.
- Les questions documentaires affichent le fil des échanges sur la version courante du document ; les résultats récents permettent de le retrouver après rechargement.
- Design n°4 **Bureau** conservé comme style unique. Le titre des nouveaux documents et des imports est proposé automatiquement à partir de leur contenu et reste modifiable.
- Cinq fonctions distinctes : analyse du contenu, amélioration rédactionnelle, vérification de cohérence, structuration en rapport et synthèse/export.
- Corrections, reformulations et simplifications ciblées par la consigne et la sélection.
- Synthèses structurées et conversation documentaire avec contexte récent.
- Comparaison avant/après, acceptation ou refus par suggestion et annulation.
- Export du texte affiché vers 16 formats : PDF, Word, Excel, PowerPoint, OpenDocument, RTF, HTML, XML, CSV, TXT, Markdown et JSON. Le format d'origine d'un document importé est proposé en priorité.
- Les fichiers `.doc` et `.ppt` sont réexportés en `.docx`/`.pptx` (les anciens formats binaires ne sont pas réécrits). Pour les imports structurés `.docx`, `.odt` et HTML, les titres, listes et tableaux sont reconstruits ; les colonnes, images et styles exacts ne sont pas reproduits.
- Exports Markdown et JSON de chaque résultat IA, distingués de la version finale validée.
- Historique des 20 derniers résultats IA par document.

Après avoir accepté des propositions, cliquer sur **Enregistrer**. Lancer une action IA enregistre d'abord le texte courant. Les résultats associés à une ancienne version ne permettent pas d'appliquer des suggestions.

## Exemples fictifs

- [`frontend/examples/rapport-fr.txt`](frontend/examples/rapport-fr.txt)
- [`frontend/examples/report-en.txt`](frontend/examples/report-en.txt)
- [`frontend/examples/rapport-ar.txt`](frontend/examples/rapport-ar.txt)

Disponibles aussi depuis le sélecteur d'exemples de l'interface. Chaque exemple contient des contradictions et des informations manquantes, sans données personnelles réelles.

## Architecture des agents

Le backend orchestre des rôles distincts partageant un modèle Groq :

1. **Analyser** : sens, intention, langue, structure et faits avec citations.
2. **Améliorer** : orthographe, grammaire, reformulation et simplification, selon la consigne.
3. **Vérifier** : contradictions, ambiguïtés et informations manquantes, avec preuves.
4. **Structurer** : transformer des notes en rapport organisé ; remplacement proposé, jamais automatique.
5. **Synthétiser / exporter** : résumé, points clés, décisions, suites et incertitudes ; résultats exportables.

Chaque fonction utilise son propre prompt détaillé dans [`backend/prompts.ts`](backend/prompts.ts) et un contrat de réponse adapté, validé dans [`backend/text.ts`](backend/text.ts). Analyser et vérifier sont deux actions séparées. Le chat possède aussi son propre prompt.

Les citations doivent exister dans le document, les passages à remplacer doivent être uniques, les modifications ne doivent pas se chevaucher et les corrections ciblées doivent rester dans la sélection. Une seule tentative de régénération est autorisée si la réponse est invalide ; les erreurs du fournisseur ne sont pas présentées comme des succès.

Il n'y a pas de recherche externe ni de RAG : la vérification porte sur la cohérence interne, pas sur la vérité de tous les faits.

## Intégrer le composant

```tsx
import DocAgent from './frontend/src/DocAgent';

export default function PageDocuments() {
  return <DocAgent apiBase="/api" />;
}
```

Conserver les fichiers de support `frontend/src/` (y compris `src/shared/`) et `frontend/examples/`. Le composant importe ses styles. L'import de fichiers `?raw` utilise Vite ; adapter ce chargement si l'application principale utilise un autre bundler.

Le backend reste un service distinct. Configurer un reverse proxy de l'application principale pour transmettre `/api` à Express sur la **même origine**. Changer `apiBase` si le proxy utilise un autre préfixe, puis réécrire ce préfixe vers `/api` côté Express.

Les styles fournis constituent une feuille de style d'application avec des règles globales : prévoir leur isolation si le projet principal possède déjà son design. Les comptes DocAgent sont indépendants ; brancher l'authentification principale demandera une adaptation du middleware de session.

### API

Toutes les écritures nécessitent un en-tête `Origin` autorisé dans `APP_ORIGIN`. Toutes les routes documentaires exigent le cookie de session.

`GET /api/health` est public : il indique si le backend répond et si les variables Groq sont présentes, sans révéler leur contenu.

| Méthode | Route | Usage |
| --- | --- | --- |
| POST | `/api/auth/register` | Inscription : email, password |
| POST | `/api/auth/login` | Connexion : email, password |
| GET | `/api/auth/me` | Utilisateur courant |
| POST | `/api/auth/logout` | Déconnexion |
| GET / POST | `/api/documents` | Liste / création : title, content, `source_format` facultatif |
| PUT | `/api/documents/:id` | Enregistrement : title, content, version |
| DELETE | `/api/documents/:id` | Suppression et suppression des versions/résultats |
| GET | `/api/documents/:id/versions` | Historique |
| GET | `/api/documents/:id/runs` | Résultats récents |
| POST | `/api/documents/:id/run` | action, language, version, request et selection facultatifs |
| POST | `/api/import` | multipart/form-data avec champ file ; 16 extensions, 8 Mo maximum |
| POST | `/api/export` | title, content, format ; renvoie le fichier binaire dans le format demandé |

Actions principales : `analyze`, `correct`, `verify`, `structure`, `summarize`. Actions complémentaires : `simplify`, `chat`. Langues : `fr`, `en`, `ar`. Un conflit de version renvoie HTTP 409 ; recharger le document avant de réessayer.

La consigne précise le style ou l'objectif de la fonction choisie. La sélection est un champ distinct, pas concaténé avec la consigne. Le chat transmet au plus les quatre derniers échanges de la même version du document.

## Vérification et production

```bash
npm test
npm run build
npm start
```

Le fichier `backend/.env` et le chemin SQLite sont désormais résolus depuis le dossier backend, indépendamment du répertoire de lancement. Le proxy Vite utilise le `PORT` du backend au lieu d'imposer 3001.

### Tests dans un vrai navigateur

```bash
npm run test:e2e
```

Ces dix scénarios Playwright utilisent Chrome installé sur la machine (`channel: "chrome"` dans `playwright.config.ts`). Ils démarrent leurs propres serveurs et une base SQLite temporaire, sans modifier les documents de l'utilisateur.

Ils couvrent l'inscription/reconnexion, saisie, import de tous les formats annoncés, versions/restauration, exports, les cinq actions avec IA simulée, acceptation/refus, correction ciblée et annulation, chat, langues/RTL, mobile et les erreurs réseau/429. Un scénario utilise réellement un frontend dont le port backend est fermé pour contrôler la réponse du proxy.

Les traces et captures d'échec sont placées dans `test-results/`, ignoré par Git. Ces tests navigateur restent distincts des appels Groq réels.

Rapport de vérification : [`docs/VERIFICATION_SITE.md`](docs/VERIFICATION_SITE.md).

### Tests locaux et appels Groq réels : deux vérifications distinctes

`npm test` exécute les tests déterministes et le parcours HTTP des cinq fonctions via le SDK Groq pointant vers un fournisseur **local simulé**. Il teste aussi les vrais parseurs de tous les formats annoncés (y compris `.doc` et `.ppt` réels), les comptes, les versions, l'absence de modification automatique, les erreurs de format et le respect des sélections. Ces tests ne prouvent pas la qualité d'un modèle distant.

Pour les tests réseau réels, enregistrer `GROQ_API_KEY` et `GROQ_MODEL` dans `backend/.env`, puis :

```bash
npm run test:groq
```

Cette commande envoie des documents fictifs à Groq et consomme le quota du compte : cinq fonctions en français, correction ciblée, arabe, anglais, résistance à une instruction malveillante, simplification et conversation. Chaque appel peut être régénéré une fois si son format est invalide.

La suite espace les scénarios de 30 secondes pour limiter les rafales. Une réponse HTTP 429 autorise au plus une nouvelle tentative après le délai indiqué par le fournisseur (90 secondes maximum). Un quota persistant bloque les scénarios restants sans les compter comme réussis.

Les modèles GPT-OSS 20B/120B et Qwen 3.8 utilisent un JSON Schema strict propre à chaque fonction. Les autres modèles conservent le mode JSON et la validation applicative. Le schéma contrôle la forme ; les preuves, sélections, chevauchements et propriétés sémantiques restent vérifiés séparément.

Résultats historiques : [`docs/GROQ_TESTS.md`](docs/GROQ_TESTS.md) et `docs/groq-live-results.json`. Les nouveaux résultats locaux sont enregistrés dans `backend/data/groq-tests/` (ignoré par Git). La commande échoue explicitement si la configuration manque, si le fournisseur échoue ou si une assertion du scénario échoue. Un test bloqué n'est jamais considéré comme réussi.

Voir aussi [`docs/CONFORMITE_DEFI.md`](docs/CONFORMITE_DEFI.md).

La commande de compilation racine vérifie les deux parties et construit le frontend dans `frontend/dist/`. En déploiement séparé, Express sert seulement `/api` ; le site statique et son proxy `/api` sont configurés sur l'hébergeur frontend.

En local, `APP_ORIGIN` autorise déjà `http://localhost:5173` et `http://127.0.0.1:5173`. Plusieurs origines explicites peuvent être séparées par des virgules. Pour un domaine public, utiliser l'origine HTTPS exacte du frontend et `NODE_ENV=production` ; les cookies exigeront alors HTTPS.

Le serveur écoute sur `127.0.0.1` en développement et `0.0.0.0` en production (variable `HOST` facultative). Aucune plateforme n'a encore été choisie ; sa configuration du proxy et du stockage persistant reste nécessaire.

## Variables d'environnement

| Variable | Usage |
| --- | --- |
| `GROQ_API_KEY` | Secret serveur Groq |
| `GROQ_MODEL` | Identifiant du modèle |
| `PORT` | Port Express, défaut 3001 |
| `APP_ORIGIN` | Origines navigateur autorisées |
| `DATABASE_PATH` | Chemin SQLite relatif au backend, défaut `backend/data/docagent.sqlite` depuis la racine du dépôt |
| `NODE_ENV` | `production` active les cookies Secure |

Ces variables sont définies dans `backend/.env`. Ne jamais préfixer la clé avec `VITE_`, l'envoyer au frontend ou la publier dans Git. `.env` et `data/` sont ignorés dans tous les dossiers.

**Avant toute mise en ligne :** si une clé Groq a déjà été affichée dans une conversation, un journal ou une capture, la révoquer dans le tableau de bord Groq et en créer une nouvelle. Remplacer ensuite la valeur dans `backend/.env` ou les secrets de l'hébergeur. Le code ne peut pas révoquer une clé à la place de son propriétaire.

## Limites et précautions

- Les formats Office, OpenDocument, PDF et web sont lus comme du texte : feuilles converties en lignes, texte des diapositives, sans images, graphiques, macros ni formules recalculées. Les titres, listes et tableaux Word/OpenDocument/HTML sont reconstruits à l'export ; les colonnes et styles exacts ne sont pas préservés. Les notes d'extraction affichées après l'import sont à vérifier.
- Les PDF scannés et les images nécessitent un OCR, non inclus. Les mises en page complexes ne sont pas préservées.
- Le chat ne transmet qu'un historique limité à quatre échanges de la même version ; ce n'est pas une mémoire illimitée.
- Les propositions IA peuvent être incorrectes ; la validation humaine reste nécessaire.
- Les documents, versions et résultats sont stockés localement sans chiffrement applicatif. Protéger l'hôte, les droits de fichiers et les sauvegardes.
- Les actions IA transmettent le texte et la demande à Groq. Examiner ses conditions et les exigences de confidentialité avant d'utiliser des données réelles.
- Le prototype ne revendique pas une conformité RGPD/AI Act. La suppression d'un document ne contrôle pas les traitements déjà réalisés par un fournisseur externe ni les sauvegardes.
- Avant exposition publique : audit de sécurité, stratégie de sauvegarde/rétention, récupération de mot de passe et validation d'e-mail. L'extraction de fichiers est déjà isolée dans un sous-processus borné, mais le prototype n'inclut pas les deux dernières fonctionnalités.
- Les polices Inter et IBM Plex Sans Arabic sont empaquetées localement dans le frontend : aucun chargement depuis Google Fonts n'est nécessaire.

Voir [`PLAN.md`](PLAN.md) pour le plan et [`defi.md`](defi.md) pour l'énoncé.
