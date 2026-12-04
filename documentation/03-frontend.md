# 03 — Architecture du frontend

## 1. Stack et principes

Le frontend est une **SPA React 19** construite par **Vite 6**. Il n'utilise :

- ni routeur (React Router ou équivalent) ;
- ni gestionnaire d'état externe (Redux, Zustand, Jotai…) ;
- ni framework CSS (Tailwind, Bootstrap…) ;
- ni bibliothèque de composants.

L'interface est une page unique, découpée en un composant principal et un composant de présentation. Les styles sont écrits en CSS natif dans `frontend/src/style.css`. Les polices **Inter** et **IBM Plex Sans Arabic** sont empaquetées localement via `@fontsource` : aucun chargement depuis Google Fonts.

```text
frontend/
├── index.html
├── vite.config.ts
├── examples/
│   ├── rapport-fr.txt
│   ├── report-en.txt
│   └── rapport-ar.txt
└── src/
    ├── main.tsx
    ├── DocAgent.tsx
    ├── RunResult.tsx
    ├── api.ts
    ├── api.test.ts
    ├── document-title.ts
    ├── document-title.test.ts
    ├── i18n.ts
    ├── style.css
    └── vite-env.d.ts
```

## 2. Point d'entrée

`frontend/src/main.tsx` importe les polices puis monte le composant :

```tsx
import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/inter/latin-400.css';
// …
import DocAgent from './DocAgent';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><DocAgent /></React.StrictMode>,
);
```

`frontend/index.html` :

- déclare `lang="fr"` et `data-theme="4"` ;
- définit `theme-color` à `#2f5d9f` ;
- fournit une favicon SVG en data URI ;
- monte l'application dans `<div id="root">`.

Le design n° 4 est **fixe**. Il n'existe pas de sélecteur de thème, de commande `/n` ni de persistance de design dans le code actuel.

## 3. Composants

### `DocAgent.tsx` — composant principal

633 lignes. Il porte :

- l'état d'authentification et de chargement ;
- la liste des documents ;
- le document courant (titre, contenu, version, format source) ;
- l'état de l'éditeur (`dirty`, `autoTitle`, `manualEdit`, sélection) ;
- l'état des actions IA (`busy`, `aiBusy`, `run`, `runs`, décisions) ;
- l'historique des versions ;
- les exports, la modale, les toasts, le menu mobile.

Il contient aussi les appels API et les effets de bord. C'est le **seul composant connecté** au backend.

### `RunResult.tsx` — rendu des résultats

78 lignes, purement présentationnel. Il reçoit :

- le `Run` courant et la langue ;
- les indicateurs `stale`, `manualEdit`, `locked` ;
- les décisions par index ;
- le fil de conversation ;
- les callbacks `accept`, `reject`, `downloadResult`.

Il n'effectue aucun appel réseau et ne modifie pas le document.

### Utilitaires

- `api.ts` : client HTTP typé et gestion des erreurs.
- `document-title.ts` : proposition de titre à partir de la première ligne significative.
- `i18n.ts` : dictionnaires français, anglais et arabe.
- `style.css` : design n° 4, responsive, RTL, états visuels.

## 4. État local

L'état est réparti dans de nombreux `useState`. Les principaux groupes :

| Groupe | Exemples | Rôle |
| --- | --- | --- |
| Authentification | `user`, `checking`, `register`, `email`, `password` | Connexion, inscription, écran de chargement |
| Documents | `documents`, `doc`, `documentId` | Liste et document courant |
| Éditeur | `title`, `content`, `draftText`, `autoTitle`, `dirty` | Saisie et détection de modifications |
| Actions IA | `run`, `runs`, `aiBusy`, `decisions`, `manualEdit`, `question`, `selection` | Résultat courant, historique, décisions |
| Versions | `versions`, `undo` | Modale d'historique et pile d'annulation locale |
| Interface | `busy`, `error`, `toast`, `importWarnings`, `sourceFormat` | Messages et contexte |
| Menu / export | `exportOpen`, `exportView`, `mobileMenuOpen` | Menus et navigation mobile |

`dirty` est calculé ainsi :

```ts
const dirty = doc
  ? title !== doc.title || content !== doc.content
  : draftText.length > 0;
```

`locked = busy || aiBusy` désactive les contrôles pendant une opération.

### Titre automatique

À la création ou à l'import, le titre est proposé par `titleFromContent(content, fallback)` :

- première ligne non vide ;
- suppression des marqueurs Markdown (`#`, `>`, listes, pipes de tableau) ;
- limite de 80 caractères avec ellipse.

Le titre reste éditable. Dès que l'utilisateur le modifie, `autoTitle` passe à `false` et le titre n'est plus régénéré automatiquement. Au chargement d'un document, `autoTitle` est réactivé si le titre correspond encore au titre généré ou à un libellé « sans titre » localisé.

## 5. Client HTTP

`frontend/src/api.ts` expose deux fonctions :

### `request<T>(path, options, apiBase)`

- `fetch` avec `credentials: 'same-origin'` ;
- ajoute `Content-Type: application/json` sauf pour `FormData` ;
- lit la réponse en texte ;
- refuse une réponse non-objet, même en HTTP 200 (protection contre une page HTML de proxy) ;
- convertit les erreurs en `ApiError` avec `status` et `code`.

### `requestFile(path, options, apiBase)`

- même logique réseau ;
- lit la réponse en `Blob` ;
- extrait le nom de fichier depuis `Content-Disposition` (`filename*=UTF-8''…` puis `filename="…"`) ;
- lit `X-DocAgent-Format`.

### Gestion des erreurs

| Situation | Code / message |
| --- | --- |
| Échec réseau | `NETWORK_ERROR` |
| Backend absent via proxy | `BACKEND_UNREACHABLE` (JSON 503 du proxy) |
| 429 | message de limitation |
| 502/503/504 sans JSON | « Backend inaccessible » |
| JSON applicatif | message `error` et code `code` du serveur |
| Réponse HTML en 200 | `INVALID_RESPONSE` |

Le composant enveloppe les appels dans `perform(task)` ou `act(action)` pour centraliser `busy`, `error` et les messages.

## 6. Internationalisation

`i18n.ts` contient trois dictionnaires complets : `fr`, `en`, `ar`. La langue est stockée dans `localStorage` sous la clé `docagent-language` et appliquée au document :

```ts
document.documentElement.lang = language;
document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
```

La langue sélectionnée est envoyée à l'API lors des actions IA. Les libellés d'interface, les aides, les erreurs et les libellés de rapports sont traduits.

Points importants :

- les **remplacements éditoriaux** conservent la langue du document, sauf demande explicite de traduction ;
- les **rapports** (analyse, structure, synthèse) sont rédigés dans la langue d'interface ;
- `reportLabels` dans `frontend/src/shared/reports.ts` fournit les titres de sections localisés ;
- la mise en page RTL est gérée par `dir` et des classes CSS dédiées (`flip-rtl`).

## 7. Design et RTL

`style.css` définit un jeu de jetons (couleurs, espacements, rayons, ombres, vitesse) pour le design n° 4 :

- primaire `#2F5D9F` ;
- secondaire `#7AA2D6` ;
- texte `#172033` ;
- fond `#EEF1F5` ;
- états succès/erreur/alerte.

Le design est **unique et non paramétrable par l'utilisateur**. Les anciennes mentions de dix designs ou de commande `/n` ne correspondent plus au code.

Le RTL est appliqué globalement via `document.documentElement.dir`. Les zones de texte utilisent `dir="auto"` pour laisser le navigateur choisir la direction selon le contenu. Certaines icônes sont retournées avec `flip-rtl`.

## 8. Workflows portés par le composant

| Fonction | Rôle |
| --- | --- |
| `perform(task)` | Exécute une tâche avec `busy`, capture l'erreur |
| `mayLeave()` | Confirme la perte des modifications non enregistrées |
| `load(item)` | Charge un document, réinitialise les états, récupère ses runs |
| `save()` | `PUT` si `dirty`, met à jour l'état et la liste |
| `create(text, name, fromDraft)` | Crée un document, puis le charge |
| `createSample(lang)` | Crée un document depuis un exemple fictif |
| `act(action)` | Sauvegarde puis lance une action IA |
| `accept(index)` | Remplace un passage après vérification d'unicité |
| `importFile(file)` | Upload, création du document, affichage des avertissements |
| `download(format)` | Export serveur ou JSON local |
| `previewPdf()` | Export PDF puis ouverture dans un onglet |
| `downloadResult(md/json)` | Export local d'un résultat IA |
| `copyToClipboard(text)` | Copie texte, Markdown ou résultat |
| `openHistory()` | Charge l'historique des versions |
| `logout()` | Déconnexion et réinitialisation |

### Sauvegarde et actions IA

`act(action)` :

1. vérifie qu'un document non vide existe et qu'aucun verrou n'est actif ;
2. appelle `save()` — une action IA enregistre d'abord le texte courant ;
3. envoie `POST /documents/:id/run` avec `action`, `language`, `version`, `request`, `selection` ;
4. remplace `run`, ajoute le résultat en tête de `runs` (maximum 20), réinitialise décisions, `manualEdit`, `undo` et la consigne.

### Acceptation et annulation

`accept(index)` :

- refuse si le résultat est obsolète, si le texte a été modifié manuellement, si un verrou est actif ou si la suggestion a déjà été traitée ;
- vérifie que `original` existe **exactement une fois** dans le contenu courant ;
- empile le contenu précédent dans `undo` ;
- remplace le passage ;
- vide la sélection ;
- marque la suggestion comme acceptée.

L'annulation restaure le dernier contenu empilé et positionne `manualEdit` à `true`. La pile `undo` est locale, non persistée, et vidée au chargement d'un document ou après une nouvelle action IA.

### Cohérence des résultats

- `stale` : la version du résultat diffère de la version du document.
- `manualEdit` : le texte a été modifié depuis le résultat.
- Les boutons Accepter/Refuser sont désactivés dans ces deux cas.
- Un résultat récent est sélectionnable depuis l'onglet « Récents », mais l'onglet est désactivé si le document a des modifications non enregistrées.

## 9. Exports côté navigateur

Le menu d'export propose deux niveaux :

1. **Sans fichier** : copier le texte, copier en Markdown, aperçu PDF, copier la synthèse IA.
2. **Télécharger un fichier** : format d'origine en premier s'il existe, puis les 16 formats serveur et **JSON**.

Le JSON est généré localement :

```ts
JSON.stringify({
  title,
  content,
  savedVersion: doc?.version,
  hasUnsavedChanges: dirty,
  language,
}, null, 2);
```

Il inclut donc le texte affiché, y compris les modifications non enregistrées. Les exports Markdown/JSON d'un résultat IA incluent `documentId`, `sourceVersion`, `action`, `status: 'proposal'` et le résultat.

L'aperçu PDF ouvre un onglet de façon synchrone avant l'appel réseau, afin d'éviter le blocage des pop-ups.

## 10. Accessibilité et responsive

Mécanismes présents :

- libellés ARIA sur les champs, boutons et régions ;
- `role="alert"` pour les erreurs, `role="status"` pour les avertissements et toasts ;
- `aria-live="polite"` sur la zone de résultats ;
- menu d'export avec `role="menu"`, navigation par flèches, fermeture par Échap ou clic extérieur ;
- menu mobile avec `aria-expanded`, `aria-controls`, fermeture par Échap et piège de focus partiel ;
- désactivation des contrôles pendant les opérations ;
- `beforeunload` si des modifications sont non enregistrées ou une opération est en cours ;
- zones de texte `dir="auto"` ;
- confirmation avant suppression, restauration ou changement de document non enregistré.

Le responsive est géré par CSS, avec un point de rupture à `960px` pour la navigation mobile. Les tests Playwright couvrent les largeurs de 320 à 1440 px.

## 11. Intégration dans un projet hôte

Le composant accepte une prop :

```tsx
export interface DocAgentProps {
  /** Same-origin backend path; proxy it to Express in the host application. */
  apiBase?: string;
}
```

```tsx
<DocAgent apiBase="/api" />
```

Contraintes d'intégration :

- conserver `frontend/src/` (dont `frontend/src/shared/`) et `frontend/examples/` ;
- les imports `?raw` des exemples nécessitent Vite ;
- `style.css` contient des règles globales : prévoir une isolation si le projet hôte a déjà son design ;
- le backend doit être proxyfié sur la **même origine** ;
- si `apiBase` change, réécrire ce préfixe vers `/api` côté Express ;
- l'authentification DocAgent est indépendante ; brancher l'authentification du projet hôte demanderait d'adapter le middleware de session.

## 12. Limites du frontend

- Composant principal volumineux, avec de nombreux états indépendants.
- Pas de routeur : impossible de partager un lien vers un document précis.
- Pas de gestion d'état centralisée ni de mémorisation fine.
- `GET /api/documents` charge le contenu complet de tous les documents.
- Pas de glisser-déposer pour l'import.
- Pas de tests de composants ; seuls `api.ts` et `document-title.ts` ont des tests unitaires.
- Design unique non personnalisable.
- La pile d'annulation n'est pas persistée et se limite à la session courante.
- L'aperçu PDF dépend des pop-ups du navigateur.

## 13. Fichiers sources principaux

- [`../frontend/src/DocAgent.tsx`](../frontend/src/DocAgent.tsx)
- [`../frontend/src/RunResult.tsx`](../frontend/src/RunResult.tsx)
- [`../frontend/src/api.ts`](../frontend/src/api.ts)
- [`../frontend/src/document-title.ts`](../frontend/src/document-title.ts)
- [`../frontend/src/i18n.ts`](../frontend/src/i18n.ts)
- [`../frontend/src/main.tsx`](../frontend/src/main.tsx)
- [`../frontend/src/style.css`](../frontend/src/style.css)
- [`../frontend/vite.config.ts`](../frontend/vite.config.ts)
- [`../frontend/index.html`](../frontend/index.html)
