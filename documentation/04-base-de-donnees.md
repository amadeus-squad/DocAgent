# 04 — Base de données PostgreSQL

## Configuration

`backend/db.ts` utilise `pg.Pool` et la variable obligatoire `DATABASE_URL`. Le backend initialise le schéma **avant** d'écouter sur son port ; une base absente ou inaccessible empêche le démarrage. `/api/health` vérifie aussi la connexion.

En local, `docker compose -f backend/compose.yaml up -d --wait` lance PostgreSQL 17 sur `127.0.0.1:55432`. Copier `backend/.env.example` dans `backend/.env`, puis utiliser son `DATABASE_URL` de développement. Dans Render, créer une base PostgreSQL gérée et configurer sa **chaîne de connexion interne** en secret du service backend. Ne pas mettre cette URL dans le frontend ou dans Git. La durabilité et les sauvegardes dépendent du service PostgreSQL choisi, pas du disque du service Node.

## Schéma

```mermaid
erDiagram
  USERS ||--o{ SESSIONS : possede
  USERS ||--o{ DOCUMENTS : possede
  DOCUMENTS ||--o{ VERSIONS : historise
  DOCUMENTS ||--o{ RUNS : produit
```

| Table | Colonnes essentielles | Relation |
| --- | --- | --- |
| `users` | `id` TEXT PK, `email` TEXT UNIQUE, `password` TEXT | Mots de passe hachés avec bcrypt |
| `sessions` | `token` TEXT PK, `user_id` TEXT FK, `expires` BIGINT | Token haché SHA-256 ; expiration en millisecondes Unix |
| `documents` | `id` TEXT PK, `user_id` TEXT FK, `title`, `content`, `version` INTEGER, `updated_at` TEXT, `source_format` TEXT nullable | Texte courant et format d'import facultatif |
| `versions` | `(document_id, version)` PK, `title`, `content`, `created_at` | Snapshot à chaque création ou sauvegarde |
| `runs` | `id` TEXT PK, `document_id` TEXT FK, `action`, `document_version` INTEGER, `result` TEXT, `created_at` | Résultat IA et demande enregistrés en JSON sérialisé |

Les dates restent des chaînes ISO 8601 pour conserver le contrat HTTP existant. Toutes les clés étrangères utilisent `ON DELETE CASCADE` : supprimer un document supprime ses versions et ses résultats. Les tables sont créées par `CREATE TABLE IF NOT EXISTS` ; `source_format` est ajouté avec `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` pour les anciennes bases PostgreSQL. Il n'y a pas encore de système de migrations de schéma versionnées.

## Transactions et concurrence

La création et la mise à jour d'un document utilisent **une seule connexion du pool** pour `BEGIN`, l'écriture, l'insertion du snapshot et `COMMIT`. Une erreur provoque `ROLLBACK` et la connexion est toujours libérée. La sauvegarde est optimiste : `UPDATE ... WHERE id = $5 AND user_id = $6 AND version = $7`. Si une autre requête a enregistré la même version entre-temps, elle retourne HTTP 409 au lieu d'écraser le travail.

Une restauration reprend une ancienne version dans un nouveau `PUT` ; elle ne supprime pas l'historique. Les résultats IA gardent la version analysée ; l'API renvoie les 20 plus récents. Le chat consulte les quatre échanges les plus récents de la même version. Les sessions expirées sont supprimées lors de la création d'une nouvelle session.

Les requêtes utilisent des paramètres `$1`, `$2`, etc. Les clés primaires et la contrainte unique sur `users.email` sont indexées ; des index secondaires sur les listes et l'historique pourront être ajoutés si le volume augmente.

## Transférer les anciennes données SQLite

Le démarrage PostgreSQL ne lit **jamais automatiquement** `backend/data/docagent.sqlite`. Conserver et sauvegarder ce fichier. Pour importer ses comptes, sessions, documents, versions et résultats dans une base PostgreSQL **vide** :

```bash
cd backend
npm run migrate:sqlite -- /chemin/absolu/docagent.sqlite
```

Définir `DATABASE_URL` avant la commande. `backend/migrate-sqlite.ts` ouvre SQLite **en lecture seule**, vérifie que la destination est vide, puis importe les cinq tables dans une transaction PostgreSQL. En cas d'échec, la transaction est annulée et la source reste inchangée. Faire une sauvegarde avant toute migration et vérifier les comptes et documents après import ; ne pas lancer l'outil sur une base de production non vide.

## Tests et limites

Les tests HTTP et navigateur créent des bases PostgreSQL temporaires indépendantes avec `backend/test-db.ts` ; ils utilisent `TEST_DATABASE_URL` ou la base Docker locale, **jamais `DATABASE_URL` de l'application**. Ils suppriment leurs bases après exécution.

PostgreSQL supprime la dépendance du service backend à un disque SQLite local, mais ne remplace pas les sauvegardes, le chiffrement applicatif des documents ni un audit de sécurité pour les données sensibles. Les limiteurs de débit et le verrou d'analyse restent en mémoire de chaque instance Node.

Sources : [`../backend/db.ts`](../backend/db.ts), [`../backend/index.ts`](../backend/index.ts), [`../backend/migrate-sqlite.ts`](../backend/migrate-sqlite.ts).
