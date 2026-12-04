# 04 — Base de données

## 1. Choix technique

DocAgent utilise **SQLite via `node:sqlite`**, l'API intégrée à Node.js. Il n'y a :

- ni serveur de base de données externe ;
- ni ORM ;
- ni bibliothèque de migration ;
- ni couche repository.

La connexion est ouverte au chargement de `backend/db.ts` :

```ts
const filename = resolve(
  import.meta.dirname,
  process.env.DATABASE_PATH || './data/docagent.sqlite',
);
mkdirSync(dirname(filename), { recursive: true });
export const db = new DatabaseSync(filename);
```

Le chemin est résolu **depuis le dossier `backend/`**, pas depuis le répertoire courant. Avec la valeur par défaut, le fichier est donc `backend/data/docagent.sqlite`.

`DATABASE_PATH` peut être relatif au dossier `backend/` ou absolu. Le dossier parent est créé automatiquement.

## 2. Configuration

```sql
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
```

- **Clés étrangères** : activées explicitement sur la connexion. SQLite ne les active pas par défaut.
- **WAL** (*Write-Ahead Logging*) : améliore la concurrence lecture/écriture et produit des fichiers annexes `-wal` et `-shm`.

La connexion est **synchrone** (`DatabaseSync`). Les requêtes bloquent la boucle d'événements pendant leur exécution. C'est acceptable pour un prototype local, mais à surveiller si les volumes augmentent.

## 3. Schéma

```mermaid
erDiagram
  USERS ||--o{ SESSIONS : possede
  USERS ||--o{ DOCUMENTS : possede
  DOCUMENTS ||--o{ VERSIONS : historise
  DOCUMENTS ||--o{ RUNS : produit

  USERS {
    TEXT id PK
    TEXT email UK
    TEXT password
  }

  SESSIONS {
    TEXT token PK
    TEXT user_id FK
    INTEGER expires
  }

  DOCUMENTS {
    TEXT id PK
    TEXT user_id FK
    TEXT title
    TEXT content
    INTEGER version
    TEXT updated_at
    TEXT source_format
  }

  VERSIONS {
    TEXT document_id PK
    INTEGER version PK
    TEXT title
    TEXT content
    TEXT created_at
  }

  RUNS {
    TEXT id PK
    TEXT document_id FK
    TEXT action
    INTEGER document_version
    TEXT result
    TEXT created_at
  }
```

### `users`

| Colonne | Type | Contraintes | Rôle |
| --- | --- | --- | --- |
| `id` | `TEXT` | clé primaire | UUID généré par `randomUUID()` |
| `email` | `TEXT` | `NOT NULL`, `UNIQUE` | Identifiant de connexion, normalisé en minuscules |
| `password` | `TEXT` | `NOT NULL` | Hash bcrypt (coût 12) |

### `sessions`

| Colonne | Type | Contraintes | Rôle |
| --- | --- | --- | --- |
| `token` | `TEXT` | clé primaire | Hash SHA-256 du token de cookie |
| `user_id` | `TEXT` | `NOT NULL`, FK `users(id)` `ON DELETE CASCADE` | Propriétaire de la session |
| `expires` | `INTEGER` | `NOT NULL` | Date d'expiration en millisecondes epoch |

Le token brut n'est jamais stocké. La session dure sept jours. Les sessions expirées sont purgées lors de la création d'une nouvelle session :

```sql
DELETE FROM sessions WHERE expires < ?
```

### `documents`

| Colonne | Type | Contraintes | Rôle |
| --- | --- | --- | --- |
| `id` | `TEXT` | clé primaire | UUID |
| `user_id` | `TEXT` | `NOT NULL`, FK `users(id)` `ON DELETE CASCADE` | Propriétaire |
| `title` | `TEXT` | `NOT NULL` | Titre courant (≤ 160 caractères côté API) |
| `content` | `TEXT` | `NOT NULL` | Texte courant (≤ 40 000 caractères côté API) |
| `version` | `INTEGER` | `NOT NULL`, défaut `1` | Numéro de version courant |
| `updated_at` | `TEXT` | `NOT NULL` | Date ISO 8601 de dernière mise à jour |
| `source_format` | `TEXT` | nullable | Extension d'origine sans point (`pdf`, `docx`, etc.) |

`source_format` a été ajouté après la création initiale du schéma. La migration est additive :

```ts
const documentColumns = db.prepare('PRAGMA table_info(documents)').all() as { name: string }[];
if (!documentColumns.some(column => column.name === 'source_format')) {
  db.exec('ALTER TABLE documents ADD COLUMN source_format TEXT');
}
```

Il n'y a **pas de table de migrations**. Le schéma est créé avec `CREATE TABLE IF NOT EXISTS`, puis une vérification manuelle ajoute la colonne si nécessaire. Les évolutions futures devront suivre ce mécanisme ou introduire un vrai versionnement.

### `versions`

| Colonne | Type | Contraintes | Rôle |
| --- | --- | --- | --- |
| `document_id` | `TEXT` | PK composite, FK `documents(id)` `ON DELETE CASCADE` | Document historisé |
| `version` | `INTEGER` | PK composite | Numéro de version |
| `title` | `TEXT` | `NOT NULL` | Titre au moment du snapshot |
| `content` | `TEXT` | `NOT NULL` | Contenu au moment du snapshot |
| `created_at` | `TEXT` | `NOT NULL` | Date ISO 8601 du snapshot |

La clé primaire est `(document_id, version)`.

### `runs`

| Colonne | Type | Contraintes | Rôle |
| --- | --- | --- | --- |
| `id` | `TEXT` | clé primaire | UUID du résultat |
| `document_id` | `TEXT` | `NOT NULL`, FK `documents(id)` `ON DELETE CASCADE` | Document analysé |
| `action` | `TEXT` | `NOT NULL` | `analyze`, `correct`, `verify`, `structure`, `simplify`, `summarize`, `chat` |
| `document_version` | `INTEGER` | `NOT NULL` | Version du document au moment de l'analyse |
| `result` | `TEXT` | `NOT NULL` | JSON sérialisé de l'`AgentResult` |
| `created_at` | `TEXT` | `NOT NULL` | Date ISO 8601 |

`result` contient le résultat validé, plus un champ interne `userRequest` ajouté à l'insertion :

```ts
db.prepare('INSERT INTO runs VALUES (?, ?, ?, ?, ?, ?)').run(
  run.id,
  doc.id,
  run.action,
  run.document_version,
  JSON.stringify({ ...result, userRequest: data.request }),
  run.created_at,
);
```

`GET /api/documents/:id/runs` retire `userRequest` du résultat et le renvoie séparément sous le nom `request`.

## 4. Relations et suppression

Toutes les relations utilisent `ON DELETE CASCADE` :

- supprimer un utilisateur supprime ses sessions et ses documents ;
- supprimer un document supprime ses versions et ses résultats IA.

La suppression d'un document est une seule instruction `DELETE FROM documents WHERE id = ?` ; SQLite applique les cascades.

## 5. Transactions

Les créations et mises à jour de documents sont transactionnelles :

```ts
db.exec('BEGIN');
try {
  db.prepare('UPDATE documents ...').run(...);
  snapshot(updated);
  db.exec('COMMIT');
} catch (error) {
  db.exec('ROLLBACK');
  throw error;
}
```

- `POST /api/documents` insère le document puis le snapshot de version 1.
- `PUT /api/documents/:id` met à jour le document puis insère le snapshot de la nouvelle version.
- En cas d'erreur, la transaction est annulée.

Les autres opérations sont des instructions uniques (insertion d'un run, suppression, lecture) et ne nécessitent pas de transaction explicite.

## 6. Gestion des versions

Le versionnement est **optimiste** :

1. le client envoie la version qu'il a chargée ;
2. le serveur compare avec la version en base ;
3. si elles diffèrent, il renvoie `409` ;
4. sinon, il incrémente la version, met à jour `documents` et crée un snapshot.

À la création, la version 1 est immédiatement historisée. À chaque mise à jour, la **nouvelle** version est historisée. L'historique contient donc aussi la version courante.

La restauration ne réécrit pas l'historique : l'interface envoie un `PUT` avec le titre et le contenu de l'ancienne version, en utilisant la version **courante**. Cela crée une nouvelle version et un nouveau snapshot. L'ancienne version reste consultable.

### Limite de concurrence

La vérification de version et l'écriture se font dans le même handler synchrone, ce qui les sérialise pratiquement dans un processus Node unique. Il n'existe toutefois pas de contrainte SQL `WHERE version = ?` atomique : plusieurs processus backend pourraient produire une écriture perdue. Le déploiement actuel est mono-processus.

## 7. Historique IA

- Chaque action crée un `run` lié au document et à la version analysée.
- L'API expose les **20 derniers** résultats, triés par date décroissante.
- L'interface affiche ces résultats dans l'onglet « Récents ».
- Le chat utilise les **quatre derniers** échanges de la même version pour construire son contexte.
- Les runs ne sont jamais purgés automatiquement : la table peut croître indéfiniment.

## 8. Requêtes et index

Index présents :

- clés primaires (`users.id`, `sessions.token`, `documents.id`, `runs.id`, composite `versions(document_id, version)`) ;
- contrainte unique (`users.email`).

Index absents, susceptibles de poser problème à volume :

- `documents(user_id)` pour la liste par utilisateur ;
- `documents(user_id, updated_at)` pour le tri ;
- `sessions(expires)` pour la purge ;
- `runs(document_id, created_at)` pour l'historique ;
- `runs(document_id, action, document_version)` pour le contexte de chat.

Avec quelques documents, l'impact est négligeable. Il faudra les ajouter si l'usage augmente.

## 9. Sauvegarde et intégrité

- Le fichier SQLite est local et **non chiffré**.
- Les fichiers `-wal` et `-shm` doivent être sauvegardés avec la base ou consolidés par un checkpoint.
- Aucune sauvegarde automatique n'est fournie.
- Aucune vérification d'intégrité (`PRAGMA integrity_check`) n'est planifiée.
- La suppression d'un document est logique du point de vue applicatif, mais physique en base : aucune corbeille.

## 10. Limites

- `node:sqlite` est marqué **expérimental** par Node.js.
- Accès synchrone bloquant.
- Pas de migrations versionnées ni de rollback de schéma.
- Pas de chiffrement applicatif.
- Pas de pool de connexions ni de réplication.
- Pas d'index secondaires.
- Croissance non bornée de `runs` et des sessions expirées entre deux créations de session.
- Plusieurs instances backend ne partageraient ni le verrou d'analyse ni les limitations en mémoire, et écriraient dans le même fichier SQLite.
- La liste des documents renvoie le contenu complet, ce qui peut devenir coûteux.

## 11. Fichiers sources

- [`../backend/db.ts`](../backend/db.ts)
- [`../backend/index.ts`](../backend/index.ts)
- [`../shared/types.ts`](../shared/types.ts)
