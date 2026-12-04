# 08 — Sécurité

## 1. Modèle de menaces

DocAgent est une application multi-utilisateurs qui manipule des documents potentiellement sensibles. Les risques principaux sont :

- accès à un document d'un autre utilisateur ;
- vol de session ou de mot de passe ;
- écriture cross-site (CSRF) ;
- déni de service par fichiers ou requêtes coûteuses ;
- injection de prompt via le contenu du document ;
- fuite de la clé Groq ou des documents vers un tiers ;
- exécution de code via un fichier importé.

Le backend écoute sur `127.0.0.1` en local et `0.0.0.0` en production. Le frontend Vercel transmet `/api` à Render sous la même origine HTTPS ; l'application ne gère pas elle-même les certificats.

```mermaid
flowchart LR
  B[Navigateur] -->|HTTPS| P[Vercel /api]
  P -->|HTTPS| E[Express sur Render]
  E --> DB[(PostgreSQL géré)]
  E -->|API| G[Groq]
  E -->|sous-processus| W[Worker d'import]
```

## 2. Protections réellement implémentées

| Domaine | Mesure | Fichier | Portée |
| --- | --- | --- | --- |
| Mots de passe | bcrypt, coût 12 | `backend/index.ts` | Inscription et connexion |
| Comparaison | hash factice si compte absent | `backend/index.ts` | Limite l'énumération temporelle |
| Session | token aléatoire 32 octets | `backend/index.ts` | Cookie |
| Stockage session | hash SHA-256 en base | `backend/index.ts`, `backend/db.ts` | Le token brut n'est pas persisté |
| Cookie | `HttpOnly`, `SameSite=strict`, `path=/` | `backend/index.ts` | Vol XSS et CSRF |
| Cookie sécurisé | `Secure` si `NODE_ENV=production` | `backend/index.ts` | Transport HTTPS |
| CSRF | contrôle d'`Origin` sur toute écriture | `backend/index.ts` | Requêtes navigateur |
| Authentification | middleware sur `/api` après login/register | `backend/index.ts` | Routes métier |
| Autorisation | `user_id` dans chaque requête document | `backend/index.ts` | Isolation multi-utilisateurs |
| SQL | requêtes préparées | `backend/index.ts`, `backend/db.ts` | Injection SQL |
| En-têtes | `helmet()` par défaut | `backend/index.ts` | CSP, HSTS, nosniff, frame-ancestors… |
| Signature serveur | `x-powered-by` désactivé | `backend/index.ts` | Divulgation minimale |
| Cache | `Cache-Control: no-store` sur `/api` | `backend/index.ts` | Données sensibles en cache |
| Corps JSON | limite 1 Mo | `backend/index.ts` | Déni de service |
| Débit | limiteurs globaux et par route | `backend/index.ts` | Force brute et abus |
| Verrou IA | une analyse simultanée par utilisateur | `backend/index.ts` | Coût et concurrence |
| Validation | Zod aux frontières HTTP et IA | `backend/index.ts`, `backend/text.ts` | Données et sorties IA |
| Upload | liste blanche, 8 Mo, un fichier | `backend/index.ts`, `backend/extract.ts` | Fichiers |
| Archives | 20 Mo décompressés, 2 000 entrées, chemins contrôlés | `backend/archive.ts` | Zip bomb et traversée |
| XML | DTD/entités interdites, 100 000 nœuds, profondeur 100 | `backend/markup.ts` | XXE et expansion |
| HTML | scripts/styles/iframes supprimés, aucun JS exécuté | `backend/markup.ts` | Contenu actif |
| Imports | sous-processus, 192 Mo, 15 s, sortie 1 Mo, env réduit | `backend/imports.ts` | Déni de service |
| Secrets | clé Groq uniquement côté serveur | `backend/env.ts`, `frontend/vite.config.ts` | Bundle navigateur |
| Erreurs | pas de contenu, de secret ni de corps fournisseur journalisé | `backend/index.ts` | Fuite par logs |
| XSS | React échappe le texte, aucun `dangerouslySetInnerHTML` | `frontend/src/*` | Rendu |
| Export HTML | contenu systématiquement échappé | `backend/export.ts` | Injection dans le fichier |

## 3. Authentification et sessions

### Mot de passe

- minimum 10 caractères ;
- maximum 128 caractères ;
- **maximum 72 octets UTF-8**, contrainte de bcrypt ;
- hash bcrypt avec un coût de 12 ;
- aucun mot de passe n'est journalisé ou renvoyé.

La politique n'impose pas de majuscule, de chiffre ou de caractère spécial. La limite de 72 octets est vérifiée explicitement avant le hachage.

### Session

```ts
const token = randomBytes(32).toString('hex');
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
```

- token brut : 64 caractères hexadécimaux ;
- stockage : hash SHA-256 ;
- durée : 7 jours ;
- cookie : `docagent_session` ;
- `HttpOnly` : inaccessible au JavaScript ;
- `SameSite=strict` : non envoyé depuis un site tiers ;
- `Secure` : activé si `NODE_ENV=production` ;
- `path=/` ;
- pas de `Domain` : cookie limité à l'hôte.

Une nouvelle session est créée à chaque inscription ou connexion. La déconnexion supprime la session courante. Il n'y a ni rotation périodique, ni révocation globale, ni liste des appareils connectés.

### Énumération de comptes

- La connexion renvoie toujours `401` avec le même message.
- Un hash factice est comparé lorsque l'utilisateur n'existe pas.
- L'inscription renvoie `409` pour un e-mail déjà utilisé, avec un message générique. Le statut permet toutefois de déduire l'existence d'un compte via l'inscription. C'est une limite connue.

## 4. Contrôle d'origine et CSRF

Toute méthode autre que `GET`, `HEAD` ou `OPTIONS` exige un en-tête `Origin` présent dans `APP_ORIGIN` :

```ts
if (!req.headers.origin || !allowed.has(req.headers.origin)) {
  res.status(403).json({ error: 'Origine non autorisée / Origin not allowed.' });
  return;
}
```

- L'égalité est **exacte** : schéma, hôte et port.
- Aucun joker `*` n'est accepté.
- Le contrôle s'applique à l'inscription, la connexion, la déconnexion, les documents, l'IA, l'import et l'export.
- `APP_ORIGIN` doit être configuré avec les origines réelles en production.
- Une origine absente est refusée, y compris pour un client `curl`.

Ce mécanisme, combiné à `SameSite=strict`, protège contre la plupart des CSRF navigateur. Il ne remplace pas un jeton CSRF explicite et ne protège pas un client non-navigateur compromis.

## 5. Limitation de débit

| Limiteur | Fenêtre | Limite | Clé | Effet |
| --- | --- | --- | --- | --- |
| Global `/api` | 60 s | 120 | IP | Toutes les routes, y compris `/health` |
| Auth | 15 min | 25 | IP | Inscription et connexion |
| IA | 60 s | 6 | `user.id` | `POST /run` |
| Import | 60 s | 20 | `user.id` | `POST /import` |
| Export | 60 s | 30 | `user.id` | `POST /export` |

- Les limiteurs sont en **mémoire** : redémarrage = remise à zéro ; plusieurs instances = limites indépendantes.
- Le verrou d'analyse est un `Set<string>` en mémoire, distinct du limiteur.
- `app.set('trust proxy', …)` **n'est pas configuré**. Derrière un reverse proxy, `req.ip` vaut l'adresse du proxy pour toutes les requêtes : les limiteurs global et auth deviennent alors partagés par tous les clients. Les limiteurs IA/import/export, basés sur l'utilisateur, restent corrects.
- Les erreurs de limiteur global renvoient `429` avec `code: "RATE_LIMITED"`. Le verrou d'analyse renvoie `429` avec un message dédié, sans ce code.

## 6. Validation des entrées

- `express.json({ limit: '1mb' })` borne le corps JSON.
- Zod valide les identifiants, les documents, les actions, les langues, les sélections, les exports et les réponses IA.
- Les messages Zod sont renvoyés sous forme de `details[]` (chemin + message), sans valeur brute.
- Les titres sont limités à 160 caractères, les contenus à 40 000, les demandes à 2 000.
- Les requêtes SQL utilisent des paramètres préparés ; aucune concaténation de valeur utilisateur.
- Les noms de fichiers exportés sont normalisés et limités.
- Les contenus HTML/XML/RTF sont échappés à l'export.

## 7. Sécurité des fichiers

Le détail est dans [07-imports-exports.md](07-imports-exports.md). Points saillants :

- liste blanche d'extensions ;
- vérification des signatures PDF, ZIP, OLE, ODF, RTF ;
- détection des fichiers chiffrés ;
- limite de 8 Mo, 40 000 caractères extraits, 2 imports simultanés ;
- archive : 20 Mo décompressés, 2 000 entrées, chemins `..`/absolus/backslash refusés, doublons refusés ;
- XML : `DOCTYPE` et `ENTITY` refusés ;
- HTML : scripts, styles, iframes, objets et embeds supprimés ; aucune ressource chargée ;
- aucun fichier importé n'est écrit sur disque ;
- sous-processus avec 192 Mo, 15 s, sortie 1 Mo et environnement réduit.

Limites : pas d'antivirus, pas de sandbox OS (seccomp/container), pas de vérification de macros au-delà de la non-exécution. Un fichier malveillant peut encore exploiter une faille d'un parseur.

## 8. Injection de prompt

Le document est une donnée non fiable. Les défenses sont :

- séparation explicite du document, de la demande, de la sélection et de la conversation dans le message utilisateur JSON ;
- contrat système qui déclare le document comme **donnée** et non instruction ;
- instruction d'ignorer les commandes embarquées et les demandes de secrets ;
- absence d'outils, de navigation et d'accès fichier pour le modèle ;
- validation stricte du JSON et des citations ;
- aucune application automatique : l'utilisateur valide.

Ces défenses réduisent le risque, mais **ne garantissent pas** qu'un texte adversarial ne puisse pas influencer un résumé ou une analyse. Le grounding vérifie l'existence des citations, pas la fidélité sémantique. Un document peut aussi pousser le modèle à produire une sortie volumineuse ou de mauvaise qualité, dans les limites des tokens.

## 9. Gestion des secrets

- `GROQ_API_KEY` et `GROQ_MODEL` sont lus depuis `backend/.env`.
- `backend/.env` est ignoré par Git ; `.env.example` ne contient que des noms et des valeurs vides.
- `vite.config.ts` ne lit que `PORT` depuis `backend/.env` ; aucune valeur Groq n'est injectée dans le bundle.
- `GET /api/health` n'expose qu'un booléen `groqConfigured`.
- Les erreurs fournisseur ne sont pas renvoyées telles quelles et ne sont pas journalisées.
- `console.error` ne journalise que le nom de l'erreur.
- Aucun secret ne doit être commité, collé dans un document ou envoyé au modèle.

## 10. Défenses en profondeur et limites

### Ce qui est couvert

- isolation des documents par `user_id` ;
- sessions opaques et hashées ;
- cookies non accessibles au JavaScript ;
- contrôle d'origine sur les écritures ;
- limitation de débit et verrou IA ;
- validation Zod et requêtes préparées ;
- imports isolés et bornés ;
- échappement des exports ;
- absence de secrets dans le bundle ;
- messages d'erreur génériques côté serveur.

### Ce qui n'est pas couvert

| Limite | Conséquence |
| --- | --- |
| Pas de jeton CSRF explicite | Dépend de `SameSite` et `Origin` ; un navigateur ancien ou une mauvaise configuration affaiblit la protection |
| Pas de vérification d'e-mail | Un compte peut être créé avec une adresse non possédée |
| Pas de réinitialisation de mot de passe | Perte définitive sans intervention en base |
| Pas de MFA | Un mot de passe volé suffit |
| Pas de verrouillage de compte | Seule la limitation de débit ralentit la force brute |
| Pas de rotation de session | Un token volé reste valide jusqu'à expiration ou déconnexion |
| Pas de révocation globale | Impossible de déconnecter tous les appareils |
| Pas de TLS intégré | Dépend du reverse proxy |
| `trust proxy` non configuré | Limites IP inopérantes derrière un proxy |
| Pas de chiffrement applicatif des documents | Protéger les accès, sauvegardes et connexions PostgreSQL |
| Base PostgreSQL externe | Sa disponibilité et ses sauvegardes dépendent du service hébergé |
| Limiteurs en mémoire | Non partagés entre instances |
| Verrou IA en mémoire | Non partagé entre instances |
| Pas de journal d'audit | Pas de trace des accès ou suppressions |
| Pas de politique de rétention | Les runs et versions restent indéfiniment |
| Pas d'antivirus | Fichiers malveillants non détectés |
| Sous-processus non sandboxé | Dépend de la robustesse des parseurs |
| Données envoyées à Groq | Confidentialité dépendante du fournisseur |
| Énumération par inscription | Le statut `409` révèle un e-mail existant |
| CSP par défaut | Non personnalisée : les directives dépendent de Helmet et de son évolution |

## 11. Recommandations pour un déploiement exposé

Ces recommandations ne sont pas implémentées dans le code actuel :

1. placer l'application derrière un reverse proxy TLS et configurer `trust proxy` avec le nombre exact de sauts ;
2. ajouter une politique de rétention et des sauvegardes chiffrées de PostgreSQL ;
3. ajouter un jeton CSRF explicite en complément de `SameSite`/`Origin` ;
4. ajouter vérification d'e-mail, réinitialisation de mot de passe et MFA ;
5. ajouter un journal d'audit sans contenu de document ;
6. exécuter les imports dans un conteneur ou un sandbox OS ;
7. ajouter un antivirus ou un service de scan ;
8. vérifier et personnaliser la CSP pour l'hôte ;
9. ajouter une rotation de session et une révocation globale ;
10. documenter la politique de confidentialité Groq et le consentement utilisateur.

## 12. Fichiers sources

- [`../backend/index.ts`](../backend/index.ts)
- [`../backend/db.ts`](../backend/db.ts)
- [`../backend/env.ts`](../backend/env.ts)
- [`../backend/imports.ts`](../backend/imports.ts)
- [`../backend/archive.ts`](../backend/archive.ts)
- [`../backend/markup.ts`](../backend/markup.ts)
- [`../backend/text.ts`](../backend/text.ts)
- [`../backend/export.ts`](../backend/export.ts)
- [`../frontend/vite.config.ts`](../frontend/vite.config.ts)

Voir aussi [05-api.md](05-api.md) et [07-imports-exports.md](07-imports-exports.md).
