# Frontend DocAgent — site statique indépendant

Prérequis : Node.js ≥ 22.13 pour la compilation. Depuis ce dossier :

```bash
npm ci
npm run build
```

Publier le contenu de **`dist/`** sur un hébergeur statique (répertoire de build : `frontend/` si l'hébergeur part de la racine du dépôt). Configurer :

1. Une réécriture des pages du site vers `index.html` pour l'application React.
2. Un **reverse proxy `/api/*`** vers le service backend, sous le même domaine public que le frontend. Faire passer le chemin `/api` et l'en-tête `Origin` sans les modifier.
3. Sur le backend, `APP_ORIGIN` égal à l'origine HTTPS de ce domaine (sans slash final).

Le navigateur appelle `/api` sur son propre domaine ; il ne stocke **aucune clé Groq**. Un frontend directement relié à une API sur une autre origine n'est pas compatible avec les cookies `SameSite=Strict` actuels. Si votre hébergeur statique ne peut pas faire de proxy, placer un reverse proxy commun devant les deux services.

Pour le développement local, `npm run dev` utilise Vite et transmet `/api` à `http://127.0.0.1:3001`. Si le backend utilise une autre adresse, créer `.env` depuis `.env.example` et définir `DOCAGENT_BACKEND_URL` (variable **serveur Vite seulement**, sans préfixe `VITE_`). Aucune lecture de `backend/.env` n'est nécessaire.
