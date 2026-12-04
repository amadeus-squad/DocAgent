# Vérification du site — 3 décembre 2026

## Diagnostic du message « Server unavailable / Serveur indisponible »

Lors du diagnostic, le backend répondait sur `127.0.0.1:3001` et le frontend sur `127.0.0.1:5173`. La requête `/api/auth/me` renvoyait un HTTP 401 JSON normal pour un utilisateur déconnecté.

L'ancien client remplaçait toute réponse non JSON par « Serveur indisponible ». Ce message ne permettait donc pas de distinguer un backend arrêté, une réponse HTML de proxy et une limitation HTTP 429. Une réponse HTML avec un statut 200 pouvait même être acceptée comme un objet utilisateur.

La situation exacte rencontrée précédemment dans le navigateur de l'utilisateur n'a pas été capturée. Les défauts reproductibles ci-dessous ont été corrigés et testés ; le diagnostic ne suppose pas que toutes les pannes avaient une cause unique.

## Corrections

- Réponses JSON explicites pour les limitations de requêtes globales, de connexion et d'IA.
- Distinction des erreurs réseau, de proxy, de format et de quota dans le client.
- Rejet des réponses HTML à la place d'une réponse API, même avec HTTP 200.
- Affichage des erreurs au démarrage au lieu de les masquer comme une simple déconnexion.
- Réponse JSON HTTP 503 du proxy Vite quand Express ne répond pas.
- Proxy utilisant le port configuré pour le backend.
- Chargement de `backend/.env` depuis un chemin stable et base SQLite résolue depuis le backend.
- Réinitialisation du mode inscription après authentification : la reconnexion après déconnexion utilisait auparavant par erreur l'inscription.
- Endpoint public `/api/health`, sans secrets.

## Résultats vérifiés

| Commande | Résultat | Portée |
| --- | --- | --- |
| `npm test` | 33 tests backend et 7 tests client | Contrats, prompts, SDK avec fournisseur simulé, fichiers, sécurité, structure des tableaux, titres automatiques, exports, versions et gestion des erreurs |
| `npm run test:e2e` | 10 scénarios Chrome réussis | Interface réelle, titres automatiques, navigation mobile, conversation retrouvée après rechargement, absence de débordement de 320 à 1440 px, design fixe, frontend et backend réels, base temporaire, IA simulée |
| `npm run build` | Réussi | Vérification TypeScript et compilation de production |
| `npm audit --omit=dev` | 0 vulnérabilité signalée | Vérification des dépendances de production ; ne remplace pas un audit de sécurité |
| Installations isolées `frontend/` et `backend/` | Réussies | `npm ci` et build du frontend sans racine ; `npm ci --omit=dev`, santé HTTP et import TXT avec sous-processus du backend sans frontend ni racine |
| `npm run test:groq` | 11 scénarios réussis lors de la suite complète | Configuration réelle, contrats JSON et critères automatiques ; voir `GROQ_TESTS.md` |
| Relecture et retests Groq ciblés | 2 retests réussis | Synthèse conservant les deux dates incertaines et titres de sections en arabe ; voir `groq-semantic-review.json` |

### Parcours navigateur effectivement exercés

1. Inscription, saisie, création et enregistrement d'un document.
2. Export du document affiché dans son format d'origine (ou 16 formats), avec vérification du contenu téléchargé.
3. Historique et restauration sous une nouvelle version.
4. Import des formats texte, PDF, Word, tableur, présentation, OpenDocument, RTF, HTML et XML via le véritable champ de fichier et les parseurs du serveur.
5. Refus d'un fichier `.doc` corrompu, sans perte du document existant.
6. Interface anglaise, interface arabe RTL et saisie arabe sur écran mobile.
7. Suppression, déconnexion et reconnexion.
8. Analyse, amélioration, vérification, structuration et synthèse avec un fournisseur IA local simulé.
9. Refus et acceptation des suggestions, validation du rapport structuré et sauvegarde.
10. Export des résultats IA et question documentaire.
11. Affichage d'une limitation 429 sans faux message de serveur indisponible.
12. Affichage d'une panne au démarrage et vérification d'un vrai proxy pointant vers un port fermé.
13. Correction sur un passage sélectionné, préservation du reste du texte et annulation.
14. Navigation repliable au clavier et contrôle des débordements de 320 à 1440 px ; vérification que les polices ne sont pas téléchargées depuis Google Fonts.
15. Deux questions successives, affichage des échanges et consultation de ce fil après rechargement depuis les résultats récents.

Les applications disposent maintenant chacune d'un `package-lock.json`, de leurs types et de leurs fichiers d'exécution. Le site statique exige toujours un proxy `/api` de même origine vers le service backend ; la présence de deux dossiers indépendants ne configure pas automatiquement l'hébergeur.

Consulter `GROQ_TESTS.md` pour le statut séparé des appels Groq réels, y compris les échecs et blocages. Un parcours testé avec des réponses simulées prouve le fonctionnement de l'intégration, pas la qualité des réponses d'un modèle distant.

## Correctifs issus des appels réels

- Schéma JSON strict séparé par fonction pour les modèles compatibles.
- Interdiction explicite de produire des problèmes de cohérence dans l'action d'amélioration rédactionnelle.
- Retour d'une raison précise lors de la régénération d'une réponse non conforme.
- Prise en charge du rejet `json_validate_failed` renvoyé par Groq avant la validation locale.
- Limite de sortie adaptée aux petits documents et espacement des scénarios réseau pour respecter les quotas.
- Après relecture des réponses, consigne renforcée pour ne pas transformer une date contradictoire en décision confirmée.
- Exemple de structure localisé pour éviter les titres anglais dans un résultat français ou arabe.

La suite complète de 11 scénarios est conservée dans `groq-live-results.json`, avec ses réponses d'origine. Deux retests effectués après la dernière amélioration des prompts sont conservés séparément dans `groq-semantic-review.json`. La première synthèse avait passé des assertions trop faibles tout en privilégiant une date ; le retest confirme que la nouvelle réponse préserve explicitement l'incertitude. Les assertions de la suite ont été renforcées pour détecter cette régression lors des prochaines exécutions.

Ces scénarios ne constituent pas une garantie sur tous les documents ou toutes les réponses futures du modèle.
