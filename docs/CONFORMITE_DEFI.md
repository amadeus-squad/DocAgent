# Correspondance avec `defi.md`

## Les cinq fonctions demandées

La source de vérité est `defi.md`, lignes 22 à 26. L'export est un traitement logiciel, pas une tâche nécessitant un prompt supplémentaire.

| Objectif | Action de l'interface / API | Prompt dédié | Résultat |
| --- | --- | --- | --- |
| Comprendre la structure et le sens | Analyser / `analyze` | `taskPrompts.analyze` | Sujet, intention, langue, sections et faits avec citations |
| Corriger, reformuler, simplifier | Améliorer / `correct` | `taskPrompts.correct` | Suggestions exactes avant/après et explications ; la consigne précise le style ou la simplification |
| Contradictions, manques, incohérences | Vérifier / `verify` | `taskPrompts.verify` | Problèmes classés : contradiction, absence ou ambiguïté, avec gravité et extraits |
| Organiser le contenu non structuré | Structurer / `structure` | `taskPrompts.structure` | Rapport avec sections et informations à compléter ; remplacement soumis à validation |
| Synthèses et exploitation | Synthétiser / `summarize`, puis exporter | `taskPrompts.summarize` | Vue d'ensemble, points clés, décisions, suites et incertitudes ; Markdown/JSON |

Les prompts sont centralisés dans `backend/prompts.ts`. L'API applique les contrats dans `backend/text.ts`. L'interface reste dans un seul composant `frontend/src/DocAgent.tsx`.

## Autres attentes de l'énoncé

| Exigence | Mise en œuvre |
| --- | --- |
| Texte ou import de fichier | Zone de texte, icône d'import PDF, Office, OpenDocument, texte, CSV, RTF, HTML et XML |
| Langage naturel | Consigne attachée à chaque fonction et conversation documentaire |
| Corrections ciblées | Sélection séparée de la consigne ; rejet des changements hors sélection |
| Visualisation avant validation | Avant/après par suggestion ; aucune écriture automatique des résultats IA |
| Résultat final exportable | Document affiché exportable dans son format d'origine ou dans 16 formats (PDF, Word, Excel, PowerPoint, OpenDocument, RTF, HTML, XML, CSV, TXT, Markdown, JSON) ; exports distincts des propositions IA |
| Architecture multi-agents encouragée | Cinq rôles spécialisés sélectionnés par l'orchestrateur, utilisant le même modèle Groq |
| Intégration au projet principal | Frontend et backend séparés, composant React et API documentée |

Le défi n'impose ni recherche Web, ni OCR, ni base vectorielle. Sans sources externes, la vérification ne prétend pas établir la vérité de tous les faits.

## Robustesse des prompts et validation

- Séparation du document, de la demande, de la sélection et du contexte de conversation.
- Les instructions présentes dans les documents sont traitées comme des données non fiables.
- Chaque fonction possède des instructions de tâche et un format de sortie distincts.
- Conservation des faits, nombres, dates, négations et incertitudes explicitement demandée.
- Les informations manquantes ne doivent jamais être inventées.
- Les contradictions doivent citer au moins deux extraits distincts du document.
- Les citations et passages originaux sont contrôlés caractère par caractère.
- Les suggestions identiques au texte original, non uniques ou chevauchantes sont rejetées.
- Une réponse incorrecte peut être régénérée une seule fois ; ensuite une erreur est retournée.
- Les quotas et erreurs de configuration sont des échecs explicites, jamais des réponses fabriquées.

Ces contrôles garantissent des propriétés vérifiables du format et des modifications, **pas l'absence absolue d'erreurs sémantiques**. Une revue humaine reste nécessaire.

## Tests

### Tests locaux : `npm test`

- Un test de contrat pour chacune des cinq fonctions.
- Distinction des prompts et instructions de langue française/anglaise/arabe.
- Corrections ciblées, chevauchements, citations inventées et contrats incorrects.
- Régénération bornée, refus des réponses invalides persistantes et erreurs fournisseur.
- Transmission séparée du contexte de conversation.
- Parcours HTTP des cinq fonctions à travers le SDK vers un fournisseur local simulé.
- Import de véritables fichiers de test pour les 16 extensions, dont `.doc` et `.ppt` binaires réels, générés localement ou issus de jeux de test libres.
- Conservation des titres, listes et tableaux à l'import Word/OpenDocument et reconstruction de vrais tableaux aux exports DOCX, ODT et HTML.
- Absence de modification automatique, sauvegarde après validation et historique.
- Comptes, isolation entre utilisateurs, protection d'origine et conflits de version.

### Tests réels : `npm run test:groq`

Cette suite utilise exclusivement des documents fictifs et une vraie configuration Groq.
Elle vérifie les cinq tâches, une sélection, les langues et un scénario d'instruction malveillante.
Les résultats et réponses sont écrits dans `docs/GROQ_TESTS.md` et `docs/groq-live-results.json`.
Les critères automatiques restent partiels ; les réponses conservées doivent être relues.

Un test bloqué par une clé, un modèle ou un quota n'est pas un succès. Consulter le rapport réel pour connaître le statut actuel, sans le déduire des tests simulés.
