# Backend DocAgent — service indépendant

Prérequis : Node.js ≥ 22.13 et PostgreSQL. En local, démarrer la base de démonstration avec `docker compose up -d --wait`. Installer et lancer **depuis ce dossier** :

```bash
npm ci
cp .env.example .env
npm start
```

Configurer `DATABASE_URL` avec l'URL PostgreSQL **interne** fournie par Render, `GROQ_API_KEY` et `GROQ_MODEL` dans les secrets de l'hébergeur (ou `.env` en local), **jamais dans Git ni dans le frontend**. Définir aussi `NODE_ENV=production` et `APP_ORIGIN=https://votre-site.example` (origine publique exacte). Le serveur initialise ses tables PostgreSQL au démarrage et ne démarre pas si la base est inaccessible. Il expose `/api/health` et les routes `/api/*` sur `PORT` (3001 par défaut), et écoute sur `0.0.0.0` en production ; `HOST` permet de le modifier.

Le backend ne sert pas le frontend : faire router `/api/*` par l'hébergement du site vers ce service sous **la même origine publique**. Les sessions reposent sur des cookies `SameSite=Strict` et `Secure` en production ; utiliser HTTPS. Ne pas contourner le contrôle `APP_ORIGIN`.

Le service Node n'a plus besoin de disque persistant ; **la base PostgreSQL hébergée doit être durable et sauvegardée**. L'ancien fichier SQLite reste intact. Pour migrer une sauvegarde SQLite vers une base PostgreSQL vide, lancer `npm run migrate:sqlite -- /chemin/absolu/docagent.sqlite` après avoir défini `DATABASE_URL` ; la migration refuse de fusionner avec une base non vide.

`npm run build` vérifie les types ; `npm test` exécute les tests locaux sur PostgreSQL (base locale du `compose.yaml` ou `TEST_DATABASE_URL`). Le lancement `npm start` utilise `tsx` installé comme dépendance de production, même avec `npm ci --omit=dev`.
