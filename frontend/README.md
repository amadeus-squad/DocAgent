# Frontend DocAgent — site statique indépendant

Prérequis : Node.js ≥ 22.13 pour la compilation. Depuis ce dossier :

```bash
npm ci
npm run build
```

Sur Vercel, créer un projet avec **Root Directory `frontend`**, Build Command `npm run build` et Output Directory `dist`. Définir `RENDER_BACKEND_ORIGIN=https://votre-service.onrender.com` dans les variables d'environnement Vercel (Production et, si nécessaire, Preview) avant le déploiement. `vercel.mjs` utilise cette URL **publique HTTPS**, sans chemin `/api`, pour réécrire `/api/*` vers Render, et renvoie les routes SPA vers `index.html`. Les assets statiques restent servis par Vercel. Il n'y a pas de redirection du navigateur vers une autre origine.

Sur un autre hébergeur statique, publier **`dist/`** et configurer :

1. Une réécriture des pages du site vers `index.html` pour l'application React.
2. Un **reverse proxy `/api/*`** vers le service backend, sous le même domaine public que le frontend. Conserver le chemin `/api` et l'en-tête `Origin`.
3. Sur le backend, `APP_ORIGIN` égal à l'origine HTTPS de ce domaine (sans slash final).

Le navigateur appelle `/api` sur son propre domaine ; il ne stocke **aucune clé Groq**. Un frontend directement relié à une API sur une autre origine n'est pas compatible avec les cookies `SameSite=Strict` actuels. Si votre hébergeur statique ne peut pas faire de proxy, placer un reverse proxy commun devant les deux services.

Dans Render, créer une base PostgreSQL gérée et utiliser son URL de connexion **interne** pour `DATABASE_URL` côté backend. Configurer `APP_ORIGIN` avec l'origine HTTPS **du frontend Vercel** (sans slash final) ; ne pas confondre cette origine avec `RENDER_BACKEND_ORIGIN`. Après déploiement, vérifier `https://votre-site.vercel.app/api/health`, puis l'inscription et une reconnexion : le cookie de session doit rester attaché à l'origine du site. Le déploiement distant n'a pas encore été testé.

Pour le développement local, `npm run dev` utilise Vite et transmet `/api` à `http://127.0.0.1:3001`. Si le backend utilise une autre adresse, créer `.env` depuis `.env.example` et définir `DOCAGENT_BACKEND_URL` (variable **serveur Vite seulement**, sans préfixe `VITE_`). Aucune lecture de `backend/.env` n'est nécessaire.
