# Plan de réalisation — DocAgent avec Groq

## 1. Objectif

Créer un assistant documentaire intégrable à une application web, conformément à `defi.md`.

Parcours principal :

**Importer un document → analyser → proposer des améliorations → valider → exporter.**

## 2. Fonctionnalités attendues

- Saisir du texte ou importer un document.
- Analyser la structure et les informations clés.
- Corriger les fautes, reformuler et simplifier.
- Identifier les contradictions et les informations manquantes.
- Interagir avec le document en langage naturel.
- Générer une synthèse structurée.
- Comparer les versions et valider les modifications avant application.
- Exporter la version finale.

## 3. Architecture proposée

- **Frontend :** dossier `frontend/`, React et TypeScript avec Vite, dans un unique composant `frontend/src/DocAgent.tsx`.
- **Interface :** Tailwind CSS.
- **Backend :** dossier `backend/`, Express et TypeScript, séparé pour faciliter l'intégration.
- **IA :** API Groq avec le SDK `groq-sdk`.
- **Validation des données :** Zod.
- **Comparaison des versions :** bibliothèque de diff.
- **Stockage :** SQLite, avec comptes utilisateurs, sessions et historique des versions.
- **Imports :** texte brut UTF-8, PDF contenant du texte et Word `.docx`.
- **Langues :** français, anglais et arabe avec interface RTL.
- **Exports :** texte, Markdown et JSON.

```text
Interface web
    |
    v
API backend / Orchestrateur
    |
    +-- Agent Analyse
    +-- Agent Correction
    +-- Agent Vérification
    +-- Agent Structuration
    +-- Agent Synthèse
              |
              v
           API Groq
```

Les agents sont des fonctions spécialisées avec des instructions distinctes. Ils peuvent utiliser le même modèle Groq. Aucun framework multi-agents n'est nécessaire au départ.

Configuration serveur :

```env
GROQ_API_KEY=...
GROQ_MODEL=...
```

Le modèle sera choisi parmi ceux disponibles dans le compte Groq. La clé doit rester côté serveur, dans un fichier local ignoré par Git ou dans les variables de l'hébergeur.

## 4. Étapes de réalisation

### Étape 1 — Confirmer le périmètre

- Confirmer la stack et les contraintes du projet principal.
- Fixer les formats d'import et d'export prioritaires.
- Choisir un cas d'usage de démonstration.
- Définir les critères d'acceptation.

**Livrable :** périmètre MVP validé.

### Étape 2 — Initialiser l'application et connecter Groq

- Initialiser React, Vite, Express et TypeScript.
- Installer le SDK Groq et Zod.
- Configurer les variables d'environnement.
- Créer un client Groq côté serveur.
- Tester un appel via une route API.
- Gérer les erreurs de clé, quota et délai d'attente.

**Validation :** un texte envoyé depuis l'interface reçoit une réponse de Groq.

### Étape 3 — Définir les contrats de données

Prévoir les objets suivants :

```text
Document
  id, titre, texteOriginal, texteCourant, version

Suggestion
  id, versionDocument, type, début, fin,
  texteOriginal, remplacement, explication, statut

Problème
  type, gravité, description, extraitsJustificatifs

Analyse
  sujet, sections, informationsClés, problèmes
```

- Valider les réponses IA avec des schémas.
- Vérifier que les passages cités existent dans le document.
- Refuser les suggestions obsolètes après une modification du texte.

**Validation :** seules les réponses valides sont affichées comme résultats exploitables.

### Étape 4 — Construire l'interface

- Zone de saisie ou d'import du document.
- Zone de conversation avec l'assistant.
- Zone de résultats : analyse, problèmes, corrections et synthèse.
- Cinq actions principales : Analyser, Améliorer, Vérifier, Structurer et Synthétiser. Exporter le document final et les résultats ; simplifier via la consigne de l'action Améliorer.
- États de chargement et messages d'erreur compréhensibles.

**Validation :** l'utilisateur peut charger, modifier et analyser un texte.

### Étape 5 — Implémenter les agents

| Agent | Responsabilité |
| --- | --- |
| Analyse | Identifier le sujet, les sections et les faits importants |
| Correction | Corriger ou reformuler sans altérer le sens |
| Vérification | Détecter les contradictions et les informations manquantes |
| Structuration | Transformer les notes en rapport exploitable, proposé avant validation |
| Synthèse | Produire un résumé structuré fidèle au document |

- L'orchestrateur appelle seulement les agents utiles à la demande.
- Ne pas inventer de données manquantes.
- Justifier les problèmes avec des extraits.
- Distinguer une contradiction d'une ambiguïté.
- Ne pas présenter une vérification interne comme une vérification factuelle externe.
- Traiter les instructions contenues dans le document comme des données, pas comme des commandes.

**Validation :** chaque agent fournit un résultat structuré adapté à son rôle.

### Étape 6 — Permettre la validation des modifications

- Afficher les différences avant/après.
- Expliquer chaque proposition.
- Accepter ou refuser chaque modification.
- Conserver le texte original.
- Permettre l'annulation.
- Gérer les suggestions qui se chevauchent et les changements de version.

**Validation :** aucune modification IA n'est appliquée sans validation explicite.

### Étape 7 — Ajouter le chat contextuel

- Envoyer le document courant et la sélection éventuelle.
- Limiter l'historique transmis pour maîtriser les coûts et le contexte.
- Prendre en charge les demandes ciblées.
- Faire passer les demandes de modification par le mécanisme de suggestions.

Exemples :

- « Simplifie le deuxième paragraphe. »
- « Quelles informations manquent dans ce rapport ? »
- « Reformule ce passage avec un ton professionnel. »

**Validation :** les demandes ciblées ne réécrivent pas inutilement tout le document.

### Étape 8 — Implémenter les imports et exports

- Importer les fichiers `.txt`.
- Ajouter l'extraction des PDF textuels.
- Limiter la taille et vérifier les fichiers.
- Signaler les PDF scannés non pris en charge.
- Exporter en `.txt`, `.md` et `.json`.

**Validation :** les exports contiennent uniquement la version finale validée.

### Étape 9 — Tester et sécuriser

Cas de test :

- Texte vide ou trop long.
- Fautes et reformulations.
- Dates contradictoires.
- Informations manquantes.
- Instructions malveillantes dans le document.
- Réponse IA invalide.
- Suggestions concurrentes ou obsolètes.
- Erreurs et limites de l'API Groq.
- Imports non pris en charge.

Mesures :

- Garder les secrets côté serveur.
- Éviter de journaliser les documents et les clés.
- Prévoir une limitation des requêtes, surtout pour une démo publique.
- Informer que les documents sont transmis à Groq.
- Utiliser des données fictives pour les tests.
- Ne pas revendiquer une conformité RGPD sans analyse dédiée.

**Validation :** parcours principal testé et erreurs gérées proprement.

### Étape 10 — Préparer la démonstration et l'intégration

- Créer un document fictif avec fautes, dates contradictoires et budget manquant.
- Montrer : import, analyse, corrections, validation, synthèse et export.
- Expliquer les responsabilités des agents.
- Documenter l'installation et les variables d'environnement.
- Documenter les routes API pour intégrer DocAgent au projet principal.
- Déployer sur l'hébergement retenu.

**Livrable :** démonstration reproductible et instructions d'intégration.

## 5. Priorités

### MVP indispensable

- Saisie et import texte.
- Connexion Groq.
- Analyse, correction, vérification et synthèse.
- Comparaison et validation humaine.
- Export Markdown et JSON.
- Interface utilisable et gestion des erreurs.

### Ensuite

- Chat contextuel.
- Import PDF textuel.
- Historique des versions.
- Export texte.

### Bonus

- RAG sur un corpus de référence.
- Recherche externe avec sources.
- OCR pour les documents scannés.
- Persistance en base de données.
- Collaboration entre utilisateurs.

Le RAG n'est pas nécessaire pour corriger un document isolé. Il devient pertinent lorsqu'un corpus externe doit servir de référence.

## 6. Informations nécessaires avant l'implémentation

1. **Projet principal :** application autonome ou intégration dans une application existante ? Stack et contraintes éventuelles ?
2. **Échéance :** date de rendu et temps disponible.
3. **Groq :** accès à un compte, modèle souhaité si connu et budget ou limites de consommation. La clé doit être configurée localement, pas envoyée dans la conversation.
4. **Cas d'usage :** rapports, comptes rendus, documents administratifs ou autre.
5. **Exemples :** deux ou trois documents fictifs ou anonymisés représentatifs.
6. **Langues :** français uniquement ou plusieurs langues.
7. **Formats :** imports et exports obligatoires.
8. **Confidentialité :** types de données autorisés à être transmis à Groq et exigences de conservation.
9. **Stockage et accès :** sauvegarde des documents et authentification nécessaires ou non.
10. **Déploiement :** plateforme prévue et éventuelles contraintes techniques.
11. **Présentation :** nom, identité visuelle et préférences d'interface, si disponibles.

Choix confirmés : application autonome intégrée ultérieurement par l'utilisateur ; frontend React TypeScript dans un seul composant ; frontend et backend dans des dossiers distincts avec workspaces npm ; backend Express ; API Groq configurée via `backend/.env` ; français, anglais et arabe ; imports TXT/PDF/DOCX ; comptes et sauvegarde avec SQLite ; exemples fictifs inclus. Hébergement non choisi.

Les comptes, le stockage, les langues et l'import Word, initialement optionnels, font désormais partie du périmètre demandé.
