# Backend DocAgent — service indépendant

Prérequis : Node.js ≥ 22.13. Installer et lancer **depuis ce dossier** :

```bash
npm ci
cp .env.example .env
npm start
```

Configurer `GROQ_API_KEY` et `GROQ_MODEL` dans les secrets de l'hébergeur (ou `.env` en local), **jamais dans Git ni dans le frontend**. Définir aussi `NODE_ENV=production` et `APP_ORIGIN=https://votre-site.example` (origine publique exacte). Le serveur expose `/api/health` et les routes `/api/*` sur `PORT` (3001 par défaut), et écoute sur `0.0.0.0` en production ; `HOST` permet de le modifier.

Le backend ne sert pas le frontend : faire router `/api/*` par l'hébergement du site vers ce service sous **la même origine publique**. Les sessions reposent sur des cookies `SameSite=Strict` et `Secure` en production ; utiliser HTTPS. Ne pas contourner le contrôle `APP_ORIGIN`.

La base `data/docagent.sqlite` est créée automatiquement. Pour conserver les comptes et documents après redéploiement, monter un volume persistant sur `data/` (y compris les fichiers SQLite WAL). On peut définir `DATABASE_PATH` avec un chemin absolu vers un autre volume. Les bases et `.env` sont ignorés par Git.

`npm run build` vérifie les types ; `npm test` exécute les tests locaux. Le lancement `npm start` utilise `tsx` installé comme dépendance de production, même avec `npm ci --omit=dev`.
