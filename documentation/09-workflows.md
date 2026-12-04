# 09 — Flux fonctionnels

Ce document décrit les parcours réels de l'interface et leur correspondance avec l'API. Les états et les confirmations sont ceux de `frontend/src/DocAgent.tsx`.

## 1. Démarrage de l'application

```mermaid
sequenceDiagram
  participant N as Navigateur
  participant F as DocAgent.tsx
  participant E as Express
  participant D as PostgreSQL

  N->>F: chargement de la SPA
  F->>F: checking = true
  F->>E: GET /api/auth/me
  alt session valide
    E->>D: jointure sessions/users
    D-->>E: utilisateur
    E-->>F: 200 {id,email}
    F->>E: GET /api/documents
    E-->>F: 200 Document[]
    F->>N: espace documentaire
  else session absente
    E-->>F: 401
    F->>N: écran de connexion
  end
```

Au montage :

1. la langue est lue depuis `localStorage` (`docagent-language`) ;
2. `GET /api/auth/me` vérifie la session ;
3. un `401` est normal et affiche l'écran d'authentification ;
4. une autre erreur est affichée ;
5. si l'utilisateur est connecté, `GET /api/documents` charge la liste complète ;
6. `checking` affiche un écran de chargement tant que la session n'est pas résolue.

## 2. Inscription et connexion

L'écran d'authentification est le même pour les deux modes ; un bouton bascule entre « Se connecter » et « Créer un compte ».

```mermaid
flowchart TD
  A[Écran auth] --> B{Mode ?}
  B -->|Connexion| C[POST /auth/login]
  B -->|Inscription| D[POST /auth/register]
  C --> E{200 ?}
  D --> F{201 ?}
  E -->|oui| G[setUser]
  F -->|oui| G
  E -->|non| H[Message 401 / 403 / 429]
  F -->|non| I[Message 400 / 409 / 403 / 429]
  G --> J[GET /documents]
  J --> K[Espace documentaire]
```

### Inscription

1. saisie de l'e-mail et du mot de passe ;
2. validation HTML (`minLength=10`, `maxLength=128`) puis validation Zod serveur ;
3. création du compte et de la session ;
4. cookie `docagent_session` posé ;
5. `setUser` déclenche le chargement des documents ;
6. le mot de passe est effacé de l'état.

Un doublon renvoie un message générique (`409`). Les erreurs sont affichées dans un `role="alert"`.

### Connexion

1. `POST /auth/login` ;
2. en cas de succès, cookie et `setUser` ;
3. en cas d'échec, `401` générique ;
4. la limite d'authentification (25/15 min/IP) peut renvoyer `429`.

Il n'y a pas de confirmation de mot de passe, de « mot de passe oublié » ni de connexion sociale.

## 3. Création d'un document

### Document vide

- bouton « Nouveau document » ;
- `create()` appelle `mayLeave()` si un document est ouvert avec des modifications ;
- `POST /api/documents` avec un titre généré (`Document sans titre` ou équivalent localisé) et un contenu vide ;
- le document est immédiatement chargé (`load`).

### Document depuis le composeur

- l'utilisateur saisit du texte dans la zone de brouillon ;
- « Commencer » crée le document avec `titleFromContent(draftText, untitled)` ;
- le brouillon est ensuite vidé par `load`.

### Exemple fictif

- le menu « Exemples fictifs » propose français, anglais et arabe ;
- `createSample(lang)` retire la première ligne du fichier d'exemple et l'utilise comme **titre** ;
- le reste devient le contenu ;
- le document est créé côté serveur.

## 4. Import d'un document

```mermaid
sequenceDiagram
  participant U as Utilisateur
  participant F as DocAgent.tsx
  participant E as Express
  participant W as Worker
  participant D as PostgreSQL

  U->>F: choisit un fichier
  F->>F: vérifie 8 Mo
  F->>E: POST /api/import (multipart)
  E->>W: sous-processus + base64
  W->>W: extraction et limites
  W-->>E: ImportedDocument ou code
  E-->>F: {title,content,format,warnings}
  F->>E: POST /api/documents
  E->>D: INSERT document + version 1
  E-->>F: Document
  F->>U: document chargé + avertissements
```

1. `input[type=file]` accepte les 16 extensions.
2. Le client refuse un fichier de plus de 8 Mo avant l'envoi.
3. `mayLeave()` protège les modifications non enregistrées.
4. `POST /api/import` envoie le fichier en multipart.
5. Le backend extrait le texte et renvoie les avertissements.
6. Un **nouveau document** est créé immédiatement via `POST /api/documents`, avec `source_format`.
7. Le document est chargé ; les avertissements sont affichés dans un `role="status"`.
8. Le format d'origine est mémorisé pour l'export.

Un import échoué affiche un message (`INVALID_FILE`, `TEXT_LIMIT`, `IMPORT_BUSY`, etc.) et ne crée pas de document.

## 5. Édition et sauvegarde

### Saisie

- le titre est un champ d'une ligne (Entrée est bloquée) ;
- le contenu est une zone de texte de 40 000 caractères maximum ;
- `dirty` compare le titre et le contenu au document enregistré ;
- `beforeunload` avertit si `dirty` ou si une opération est en cours.

### Titre automatique

- `autoTitle` est actif pour un nouveau document ou un document dont le titre correspond encore au titre généré ;
- chaque modification du contenu met à jour le titre via `titleFromContent` ;
- une modification manuelle du titre désactive `autoTitle` ;
- au rechargement, le titre est conservé s'il diffère du titre généré.

### Enregistrement

- le bouton « Enregistrer » n'apparaît que si `dirty` ;
- `save()` envoie `PUT /api/documents/:id` avec la version courante ;
- le serveur renvoie le document avec `version + 1` ;
- l'état et la liste sont mis à jour ;
- un `409` signifie qu'une autre session a modifié le document : l'utilisateur doit recharger.

## 6. Action IA

```mermaid
sequenceDiagram
  participant U as Utilisateur
  participant F as DocAgent.tsx
  participant E as Express
  participant G as Groq
  participant D as PostgreSQL

  U->>F: clique Analyser / Améliorer / Vérifier / Structurer / Synthétiser
  F->>F: save() si dirty
  F->>E: PUT /documents/:id si nécessaire
  E->>D: UPDATE + snapshot
  F->>E: POST /documents/:id/run
  E->>D: vérifie version et document non vide
  E->>G: prompt + JSON utilisateur
  G-->>E: JSON
  E->>E: Zod, grounding, contrats, réparation éventuelle
  E->>D: INSERT runs
  E-->>F: Run
  F->>U: résultat et suggestions
```

1. Le bouton est désactivé si le contenu est vide ou si `locked` est vrai.
2. `act(action)` vide le résultat courant et active `aiBusy`.
3. `save()` est appelé **avant** l'action : le texte analysé est le texte enregistré.
4. `POST /run` envoie l'action, la langue, la version, la consigne et la sélection.
5. Le backend vérifie la version, refuse un document vide et applique le verrou.
6. Le résultat est inséré dans `runs`.
7. L'interface affiche le résultat, réinitialise les décisions, `manualEdit`, l'undo et la consigne.
8. Le résultat est ajouté en tête de la liste des récents (20 maximum).

Une erreur (`503 GROQ_CONFIG`, `429`, `502`, `422`…) est affichée et aucun run n'est ajouté.

## 7. Validation d'une suggestion

### Accepter

1. le bouton vérifie `stale`, `manualEdit`, `locked` et l'absence de décision ;
2. `uniqueOccurrence(content, original)` vérifie que le passage existe exactement une fois ;
3. le contenu précédent est empilé dans `undo` ;
4. le passage est remplacé par `replacement` ;
5. la sélection est vidée ;
6. la suggestion est marquée `accepted`.

L'acceptation ne sauvegarde pas automatiquement : le bouton « Enregistrer » apparaît et un `PUT` reste nécessaire.

### Refuser

Le refus marque la suggestion `rejected` sans modifier le contenu. Une suggestion déjà traitée ne peut pas être retraitée.

### Résultat obsolète ou modifié

- `stale` : la version du document a changé depuis le run ;
- `manualEdit` : le contenu a été modifié depuis le run ;
- dans les deux cas, l'acceptation et le refus sont bloqués ;
- il faut relancer l'action.

### Restructuration

Pour `structure`, le serveur crée une suggestion globale `original = document entier`. L'acceptation remplace tout le document. Le résultat reste une proposition : rien n'est écrit avant validation et sauvegarde.

## 8. Annulation

- chaque acceptation empile le contenu précédent ;
- le bouton « Annuler la dernière modification » restaure le dernier élément ;
- `manualEdit` passe à `true`, ce qui bloque les suggestions du run courant ;
- la sélection est vidée ;
- la pile `undo` est locale, non persistée, et vidée :
  - au chargement d'un document ;
  - après une nouvelle action IA.

L'annulation ne restaure pas une version serveur ; pour cela, utiliser l'historique.

## 9. Historique et restauration

1. « Historique » charge `GET /documents/:id/versions`.
2. La modale affiche chaque version avec son titre, son contenu et sa date.
3. Le bouton « Restaurer » est désactivé pour la version courante.
4. La restauration demande confirmation, puis appelle `PUT /documents/:id` avec :
   - le titre de l'ancienne version ;
   - son contenu ;
   - la **version courante**.
5. Le serveur crée une **nouvelle** version (par exemple v4 à partir de v2) et un snapshot.
6. Le document restauré est rechargé.

L'historique n'est jamais réécrit : restaurer ajoute une version.

## 10. Export

```mermaid
flowchart TD
  A[Menu Exporter] --> B[Sans fichier]
  A --> C[Télécharger un fichier]
  B --> D[Copier le texte]
  B --> E[Copier en Markdown]
  B --> F[Aperçu PDF]
  B --> G[Copier la synthèse IA]
  C --> H[Format d'origine si présent]
  C --> I[16 formats serveur]
  C --> J[JSON local]
  H --> K[POST /api/export]
  I --> K
  J --> L[Blob navigateur]
```

### Téléchargement d'un fichier

- le menu propose d'abord le format d'origine s'il existe ;
- puis les autres formats serveur ;
- `download(format)` envoie le **titre et le contenu affichés**, y compris les modifications non enregistrées ;
- le backend renvoie un binaire ;
- le navigateur crée un lien temporaire et télécharge le fichier ;
- `.doc` et `.ppt` sont convertis en `.docx`/`.pptx` et signalés dans le menu.

### JSON

- généré localement, sans appel serveur ;
- contient `title`, `content`, `savedVersion`, `hasUnsavedChanges`, `language` ;
- le nom de fichier est dérivé du titre.

### Aperçu PDF

- ouverture synchrone d'un onglet pour éviter le blocage de pop-up ;
- appel `POST /api/export` avec `format: "pdf"` ;
- l'URL blob est chargée dans l'onglet ;
- l'URL est révoquée après 60 secondes ;
- en cas d'erreur, l'onglet est fermé.

### Résultat IA

- export Markdown ou JSON du **résultat**, pas du document ;
- Markdown : mention de proposition et version ;
- JSON : `documentId`, `sourceVersion`, `action`, `status: "proposal"`, `result` ;
- disponible uniquement si un run est affiché.

## 11. Langue

1. le sélecteur propose français, anglais et arabe ;
2. la langue est stockée dans `localStorage` ;
3. `document.documentElement.lang` et `dir` sont mis à jour ;
4. l'arabe passe en RTL ;
5. la langue est envoyée à chaque action IA ;
6. les libellés et les rapports sont localisés ;
7. les remplacements éditoriaux conservent la langue du document, sauf demande de traduction.

Le changement de langue ne recharge pas la page et ne modifie pas le document.

## 12. Sélection de thème

**Il n'y a pas de sélection de thème dans l'implémentation actuelle.**

- `frontend/index.html` fixe `data-theme="4"` ;
- `style.css` définit le design n° 4 ;
- aucun sélecteur, bouton « Designs » ou commande `/n` n'existe ;
- le test e2e vérifie qu'écrire `docagent-design` dans `localStorage` ne change pas `data-theme` ;
- les anciennes mentions de dix designs dans la documentation historique ne décrivent plus le code.

Le design est donc une décision produit figée, pas un choix utilisateur.

## 13. Déconnexion

1. `mayLeave()` demande confirmation si des modifications sont en attente ;
2. `POST /api/auth/logout` ;
3. le serveur supprime la session courante et efface le cookie ;
4. l'état utilisateur, document, liste, runs, versions, undo et consignes est réinitialisé ;
5. l'écran d'authentification réapparaît.

La déconnexion ne supprime ni les documents ni les autres sessions.

## 14. Suppression d'un document

1. confirmation navigateur ;
2. `DELETE /api/documents/:id` ;
3. suppression en cascade des versions et runs ;
4. retrait de la liste et fermeture du document courant.

Il n'y a pas de corbeille ni de restauration après suppression.

## 15. Gestion des erreurs dans les parcours

| Situation | Comportement |
| --- | --- |
| Backend arrêté | Vite renvoie un JSON 503 `BACKEND_UNREACHABLE` ; message affiché |
| Session expirée | `401` ; l'utilisateur doit se reconnecter |
| Origine refusée | `403` ; vérifier `APP_ORIGIN` |
| Version obsolète | `409` ; recharger le document |
| Limite IA | `429` ; attendre ou vérifier le quota |
| Groq non configuré | `503` ; message de configuration |
| Réponse IA invalide | `502` ; réessayer |
| Import invalide | `400` avec code ; message et avertissements |
| Import occupé | `429` `IMPORT_BUSY` ; réessayer |
| Export invalide | `400` ; format non supporté |

## 16. Fichiers sources

- [`../frontend/src/DocAgent.tsx`](../frontend/src/DocAgent.tsx)
- [`../frontend/src/RunResult.tsx`](../frontend/src/RunResult.tsx)
- [`../frontend/src/api.ts`](../frontend/src/api.ts)
- [`../frontend/src/i18n.ts`](../frontend/src/i18n.ts)
- [`../backend/index.ts`](../backend/index.ts)
- [`../e2e/docagent.spec.ts`](../e2e/docagent.spec.ts)

Voir aussi [03-frontend.md](03-frontend.md) et [05-api.md](05-api.md).
