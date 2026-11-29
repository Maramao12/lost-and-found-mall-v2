# 🧳 Lost & Found – Centre commercial

Application web (API REST) permettant à des visiteurs d'un **centre commercial** de déclarer des objets perdus ou trouvés, de les rapprocher automatiquement, de vérifier la propriété de l'objet puis d'organiser sa restitution. Une interface d'administration (modération, statistiques) complète le dispositif.

**Stack :** Node.js / Express, MongoDB (Mongoose), validation Zod, authentification JWT.
**Périmètre livré :** le backend (API, base de données, collections Postman, documentation Swagger). Le frontend React n'est pas réalisé.

### En un coup d'œil

|          🔐 Sécurité          |                        🤖 Matching                         |           🛡️ Modération            |             📊 Pilotage             |
| :---------------------------: | :--------------------------------------------------------: | :--------------------------------: | :---------------------------------: |
| JWT, bcrypt, Helmet, limiteur | Score multi-critères (texte, lieu, date, catégorie, photo) | Signalements, masquage, suspension | Statistiques, export CSV, anomalies |

**Parcours en bref :** Déclaration → Matching → Notifications → Vérification de propriété → Acceptation → Restitution

---

## Sommaire

1. [Contexte et choix du centre commercial](#1-contexte-et-choix-du-centre-commercial)
2. [Fonctionnalités](#2-fonctionnalités)
3. [Architecture du dépôt](#3-architecture-du-dépôt)
4. [Installation et lancement](#4-installation-et-lancement)
5. [Rôles et permissions](#5-rôles-et-permissions)
6. [Cycle de vie d'un objet perdu](#6-cycle-de-vie-dun-objet-perdu)
7. [Liste des endpoints](#7-liste-des-endpoints)
8. [Choix techniques et justifications](#8-choix-techniques-et-justifications)
9. [Cas particuliers et cas imprévus](#9-cas-particuliers-et-cas-imprévus)
10. [Tests et documentation](#10-tests-et-documentation)
11. [Documentation Swagger (OpenAPI)](#11-documentation-swagger-openapi)
12. [Limites connues et évolutions](#12-limites-connues-et-évolutions)
13. [Équipe et organisation du travail](#13-équipe-et-organisation-du-travail)

---

## 1. Contexte et choix du centre commercial

Nous avons choisi un **centre commercial** car c'est un lieu très fréquenté où les pertes d'objets sont quotidiennes, où les objets sont souvent remis à un accueil ou à un commerçant, et où plusieurs personnes peuvent retrouver le même objet. Ce contexte influence directement la conception :

| Élément                 | Adaptation au centre commercial                                                                                                                                                        |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Utilisateurs**        | Visiteurs (rôle `MEMBRE`) et équipe de gestion du centre (rôle `ADMIN`)                                                                                                                |
| **Catégories d'objets** | Sacs, téléphones, clés, vêtements… gérées par l'administrateur                                                                                                                         |
| **Lieux (zones)**       | Food court, entrée principale, parking, cinéma… avec un emplacement (niveau, aile)                                                                                                     |
| **Règles métier**       | Un visiteur ne peut pas parcourir les objets trouvés par les autres : il déclare son objet et le système lui propose des correspondances. La propriété est vérifiée avant toute remise |
| **Notifications**       | Nouvelle correspondance, demande de vérification, acceptation, restitution, signalement traité                                                                                         |
| **Modération**          | Signalement de contenus, masquage de déclarations, suspension de comptes, détection d'anomalies                                                                                        |
| **Vocabulaire**         | « déclaration », « zone », « restitution », « membre »                                                                                                                                 |

> [!IMPORTANT]
> **Principe de sécurité central :** la liste des objets trouvés est un secret. Si tout le monde pouvait la consulter, n'importe qui pourrait revendiquer un objet en recopiant sa description. C'est pourquoi aucune route ne permet à un membre de parcourir toutes les déclarations (voir [§8.5](#85-recherche-et-exploration-binôme-2)).

---

## 2. Fonctionnalités

| Domaine                             | Fonctionnalités                                                                                                                                                                                                                    |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 🔐 **Comptes et sécurité**          | inscription, connexion JWT, profil, changement de mot de passe, désactivation de compte, gestion des utilisateurs par l'administrateur                                                                                             |
| 📝 **Déclarations**                 | déclaration d'un objet perdu ou trouvé (catégorie, zone, date de l'événement, photo facultative), consultation et modification encadrées par le statut, suppression logique, historique personnel                                  |
| 🔍 **Recherche et exploration**     | moteur de recherche combinant mot-clé, type, catégorie, zone, période et statut, avec tri et pagination ; recherche des catégories et des zones ; historique filtrable d'un membre ; consultation et lecture des notifications     |
| 🤝 **Matching et restitution**      | rapprochement automatique d'un objet perdu et d'un objet trouvé par un score multi-critères (texte, lieu, date, catégorie, photo), vérification de propriété (preuve privée, question et réponse), acceptation, refus, restitution |
| 🔔 **Notifications**                | création automatique à chaque événement important, consultation filtrée et paginée, marquage comme lue                                                                                                                             |
| 🛡️ **Administration et modération** | signalements (création par les membres, traitement par l'administrateur), masquage et restauration de déclarations, suspension de comptes, statistiques et export CSV, détection d'anomalies sur les comptes                       |

---

## 3. Architecture du dépôt

### 3.1 Arborescence

```
lost-and-found-mall-v2/
├── backend/
│   ├── package.json
│   ├── .env.example               (modèle de configuration, sans secret)
│   ├── swagger.js                 (génération automatique de la documentation Swagger)
│   ├── docs/
│   │   └── swagger-output.json    (fichier généré par `npm run swagger`, lu par app.js)
│   ├── scripts/                   (création d'utilisateur, jeux de données, scripts de test)
│   └── src/
│       ├── server.js              (point d'entrée : connexion MongoDB puis démarrage)
│       ├── app.js                 (application Express : helmet, cors, limiteur, routes, erreurs)
│       ├── config/                (connexion MongoDB)
│       ├── constants/             (énumérations partagées : statuts, types, rôles)
│       ├── models/                (10 modèles Mongoose)
│       ├── controllers/           (logique des routes)
│       ├── services/              (logique métier réutilisable : recherche, matching, stats…)
│       ├── validators/            (schémas Zod)
│       ├── routes/                (index.js + un fichier de routes par domaine)
│       ├── middlewares/           (authentification, validation, erreurs, limiteur)
│       └── utils/                 (AppError, asyncHandler, jwt)
├── database/lostfound_mongo.js    (création de la base, validateurs, index, données de démonstration)
├── docs/                          (documentation complémentaire)
└── postman/                       (collections Postman exportées)
```

### 3.2 Modèle de données

**Les 10 collections MongoDB** : `utilisateurs`, `declarations`, `categories`, `zones`, `correspondances`, `analyses_matching`, `conversations`, `messages`, `signalements`, `notifications`.

L'héritage du diagramme de classes (Utilisateur, Membre, Administrateur) est représenté par **une seule collection `utilisateurs`** avec un champ `role` (`MEMBRE` ou `ADMIN`). Les énumérations du diagramme deviennent des `enum` partagés (`constants/enums.js`) utilisés à la fois par Mongoose, par Zod et par les validateurs MongoDB.

---

## 4. Installation et lancement

### Prérequis

- Node.js 18 ou supérieur (testé avec Node 22 et 24)
- MongoDB en local (service démarré) et, si possible, MongoDB Compass
- Une connexion internet au premier lancement du matching (téléchargement des modèles IA, voir [§8.6](#86-matching-binôme-3)) ; sans connexion, le matching bascule automatiquement sur une comparaison par mots-clés

### Étapes

1. Cloner le dépôt : `git clone <adresse du dépôt>`
2. Installer les dépendances :
   ```bash
   cd backend
   npm install
   ```
3. Créer le fichier de configuration : copier `backend/.env.example` en `backend/.env`, puis adapter les valeurs :

   | Variable                     | Rôle                                                                                                                                                                                                       |
   | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | `MONGODB_URI`                | Adresse de la base (par défaut `mongodb://127.0.0.1:27017/lostfound`)                                                                                                                                      |
   | `JWT_SECRET`                 | Secret de signature des jetons, **16 caractères minimum** (le serveur refuse de démarrer sinon). Générer une valeur aléatoire : `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"` |
   | `JWT_EXPIRES_IN`             | Durée de validité d'un jeton (par défaut `1d`)                                                                                                                                                             |
   | `PORT`                       | Port du serveur (`3000` dans notre configuration, utilisé par les collections Postman)                                                                                                                     |
   | `SEUIL_DECLARATIONS_SEMAINE` | Seuil de déclarations par semaine pour la détection d'anomalies                                                                                                                                            |

4. Créer la base : exécuter le contenu de `database/lostfound_mongo.js` dans la console **MONGOSH** de MongoDB Compass. Le script crée les 10 collections avec leurs validateurs, les index et un jeu de données de démonstration.
   > [!WARNING]
   > Le script commence par **supprimer** les collections existantes (`RESET = true`). Ne pas le relancer sur une base dont on veut garder les données.
5. Créer les comptes de test (les comptes du jeu de démonstration ont de faux mots de passe) :
   ```bash
   npm run create-user -- admin@lostfound.tn Admin12345 ADMIN BenAli Karim
   npm run create-user -- amine@mail.tn Membre12345 MEMBRE Trabelsi Amine
   ```
6. Lancer le serveur :
   ```bash
   npm run dev      # développement (redémarrage automatique)
   npm start        # production
   ```
7. Vérifier : `http://localhost:3000/api/health` doit répondre `{"success":true,"status":"ok","db":"connected"}`.

### Scripts utiles (dossier `backend/scripts`)

| Script              | Usage                                                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `create-user.js`    | `npm run create-user -- <email> <motDePasse> [ADMIN\|MEMBRE] [nom] [prenom]` : crée ou met à jour un compte                                      |
| `seed-perf.js`      | `node scripts/seed-perf.js 20000` génère des déclarations de test pour mesurer les performances ; `node scripts/seed-perf.js clean` les supprime |
| `seed-anomalies.js` | Génère des données pour la détection d'anomalies                                                                                                 |
| `test-*.js`         | Scripts de test des services (recherche, notifications, signalements, statistiques, administration)                                              |

Commande de documentation (dossier `backend`) :

| Commande          | Usage                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------- |
| `npm run swagger` | Régénère `docs/swagger-output.json` à partir des routes (voir [§11](#11-documentation-swagger-openapi)) |

---

## 5. Rôles et permissions

| Action                                                                   | Visiteur non connecté |     Membre     |       Administrateur        |
| ------------------------------------------------------------------------ | :-------------------: | :------------: | :-------------------------: |
| Inscription, connexion                                                   |          oui          |      oui       |             oui             |
| Déclarer un objet, consulter / modifier / supprimer **ses** déclarations |          non          |      oui       |        oui (toutes)         |
| Voir la déclaration d'un autre membre                                    |          non          | **non** (404)  |             oui             |
| Consulter **son** historique et **ses** notifications                    |          non          |      oui       |             oui             |
| Agir sur une correspondance (preuve, question, acceptation…)             |          non          | si participant | restitution et consultation |
| Signaler une déclaration                                                 |          non          |      oui       |             oui             |
| Recherche globale des déclarations, des catégories et des zones          |          non          | **non** (403)  |             oui             |
| Gérer catégories et zones (création, modification, suppression)          |          non          |      non       |             oui             |
| Traiter les signalements, masquer / restaurer une déclaration            |          non          |      non       |             oui             |
| Gérer les comptes (suspendre, réactiver, modifier)                       |          non          |      non       |             oui             |
| Statistiques, anomalies                                                  |          non          |      non       |             oui             |

> [!NOTE]
> Règles transversales : le rôle n'est jamais choisi par le client (toujours `MEMBRE` à l'inscription), le dernier administrateur ne peut pas être supprimé ni désactivé, et l'identifiant de l'auteur d'une déclaration vient toujours du jeton, jamais de la requête.

---

## 6. Cycle de vie d'un objet perdu

### 6.1 Scénario type

![Processus de retour d'un objet perdu et trouvé, jours 1 à 3](backend/docs/images/cycle-de-vie.jpeg)

### 6.2 Statuts d'une déclaration

**Statuts d'une déclaration** : `PUBLIEE` → `EN_COURS` (remise en cours) → `RESTITUEE` ; `SUPPRIMEE` (suppression logique). `RESTITUEE` et `SUPPRIMEE` sont des états finaux.

| De         | Vers        | Déclencheur                        |
| ---------- | ----------- | ---------------------------------- |
| –          | `PUBLIEE`   | création de la déclaration         |
| `PUBLIEE`  | `EN_COURS`  | correspondance acceptée            |
| `EN_COURS` | `RESTITUEE` | restitution confirmée (état final) |
| `PUBLIEE`  | `SUPPRIMEE` | suppression logique (état final)   |

### 6.3 Statuts d'une correspondance

**Statuts d'une correspondance** : `PROPOSEE`, `A_VERIFIER`, `ACCEPTEE`, `REFUSEE`.

| De                         | Vers         | Déclencheur                               |
| -------------------------- | ------------ | ----------------------------------------- |
| –                          | `PROPOSEE`   | matching (score d'au moins 50 %)          |
| `PROPOSEE`                 | `A_VERIFIER` | preuve privée envoyée par le propriétaire |
| `A_VERIFIER`               | `ACCEPTEE`   | le trouveur accepte                       |
| `PROPOSEE` ou `A_VERIFIER` | `REFUSEE`    | le trouveur refuse                        |

> [!NOTE]
> L'acceptation est impossible sans preuve. Dès qu'une correspondance est acceptée, les autres correspondances ouvertes sont annulées.

### 6.4 Règles de modification d'une déclaration

| Statut      | Ce qui est modifiable                                                      | Suppression |
| ----------- | -------------------------------------------------------------------------- | :---------: |
| `PUBLIEE`   | tous les champs **sauf le type** (PERDU / TROUVE), jamais modifiable       |     ✅      |
| `EN_COURS`  | description et photo seulement (on ne change plus ce qui sert au matching) |     ❌      |
| `RESTITUEE` | rien (état final)                                                          |     ❌      |
| `SUPPRIMEE` | rien (état final)                                                          |      –      |

La suppression est refusée si la déclaration est `EN_COURS` ou `RESTITUEE` (historique conservé).

---

## 7. Liste des endpoints

Toutes les routes sont préfixées par `/api`. « Connecté » signifie qu'un jeton `Authorization: Bearer <jeton>` est exigé.

> [!TIP]
> Chaque route peut aussi être explorée et testée directement depuis l'interface Swagger : voir [§11](#11-documentation-swagger-openapi).

<details>
<summary><b>🔐 Authentification et comptes</b></summary>

| Méthode              | Route                | Accès                                                      |
| -------------------- | -------------------- | ---------------------------------------------------------- |
| POST                 | `/auth/register`     | public                                                     |
| POST                 | `/auth/login`        | public                                                     |
| GET                  | `/auth/me`           | connecté                                                   |
| GET / PATCH          | `/users/me`          | connecté                                                   |
| PATCH                | `/users/me/password` | connecté                                                   |
| DELETE               | `/users/me`          | connecté (mot de passe redemandé, désactivation du compte) |
| GET / POST           | `/users`             | admin                                                      |
| GET / PATCH / DELETE | `/users/:id`         | admin                                                      |

</details>

<details>
<summary><b>📝 Déclarations, catégories, zones</b></summary>

| Méthode               | Route                                                    | Accès                       |
| --------------------- | -------------------------------------------------------- | --------------------------- |
| POST                  | `/declarations`                                          | connecté                    |
| GET                   | `/declarations/me`                                       | connecté (ses déclarations) |
| GET / PATCH / DELETE  | `/declarations/:id`                                      | auteur ou admin             |
| PATCH                 | `/declarations/:id/statut`                               | auteur ou admin             |
| GET                   | `/categories`, `/categories/:id`, `/zones`, `/zones/:id` | connecté                    |
| POST / PATCH / DELETE | `/categories`, `/zones` (et `/:id`)                      | admin                       |

</details>

<details>
<summary><b>🔍 Recherche et notifications</b></summary>

| Méthode | Route                                                | Accès                               |
| ------- | ---------------------------------------------------- | ----------------------------------- |
| GET     | `/search`                                            | admin                               |
| GET     | `/search/categories`, `/search/zones`                | admin                               |
| GET     | `/search/me/declarations`                            | connecté (ses propres déclarations) |
| GET     | `/notifications`                                     | connecté (les siennes)              |
| PATCH   | `/notifications/read-all`, `/notifications/:id/read` | connecté                            |

</details>

<details>
<summary><b>🤝 Matching et correspondances</b></summary>

| Méthode | Route                                         | Accès                                   |
| ------- | --------------------------------------------- | --------------------------------------- |
| POST    | `/correspondances/analyser/:declarationId`    | connecté (relance manuelle du matching) |
| GET     | `/correspondances/declaration/:declarationId` | auteur de la déclaration ou admin       |
| GET     | `/correspondances/:id`                        | participant ou admin                    |
| PATCH   | `/correspondances/:id/preuve`                 | propriétaire de l'objet perdu           |
| PATCH   | `/correspondances/:id/demander-verification`  | celui qui a trouvé l'objet              |
| PATCH   | `/correspondances/:id/repondre`               | propriétaire de l'objet perdu           |
| PATCH   | `/correspondances/:id/accepter`, `/refuser`   | celui qui a trouvé l'objet              |
| PATCH   | `/correspondances/:id/restituer`              | participant ou admin                    |

</details>

<details>
<summary><b>🛡️ Administration</b></summary>

| Méthode | Route                                                                           | Accès                         |
| ------- | ------------------------------------------------------------------------------- | ----------------------------- |
| POST    | `/signalements`                                                                 | connecté                      |
| GET     | `/admin/reports`, `/admin/reports/:id`                                          | admin                         |
| PATCH   | `/admin/reports/:id/resolve`                                                    | admin                         |
| GET     | `/admin/declarations`                                                           | admin                         |
| PATCH   | `/admin/declarations/:id/moderation`                                            | admin (masquer / restaurer)   |
| GET     | `/admin/users`                                                                  | admin                         |
| PATCH   | `/admin/users/:id/status`                                                       | admin (suspendre / réactiver) |
| GET     | `/admin/stats/overview`, `/evolution`, `/par-zone`, `/par-categorie`, `/export` | admin                         |
| GET     | `/admin/anomalies`                                                              | admin                         |
| PATCH   | `/admin/anomalies/:id/bloquer`                                                  | admin                         |
| GET     | `/health`                                                                       | public                        |

</details>

Les paramètres, corps de requête et réponses de chaque route sont illustrés par les [collections Postman](#10-tests-et-documentation) et décrits dans la [documentation Swagger](#11-documentation-swagger-openapi).

---

## 8. Choix techniques et justifications

### 8.1 Modèle de données

- **Une collection par entité du diagramme de classes**, les associations devenant des références `ObjectId`. Les déclarations référencent leur auteur, leur catégorie et leur zone.
- **Suppression logique** : une déclaration supprimée passe au statut `SUPPRIMEE`, un compte supprimé est désactivé (`actif: false`). On conserve ainsi l'historique et les correspondances liées.
- **Deux barrières de validation** : les validateurs `$jsonSchema` de MongoDB (dernier rempart, y compris pour les accès directs à la base) et Zod côté API (première barrière, messages détaillés).
- **Index** : voir [§8.5](#85-recherche-et-exploration-binôme-2).

### 8.2 Validation des données (Zod)

Toutes les données reçues sont considérées comme non fiables et validées par un middleware commun (`validate(schema, "body" | "query" | "params")`) avant d'atteindre le contrôleur.

- Les schémas sont **stricts** (`.strict()`) : un champ inconnu est refusé. Un client ne peut pas imposer `auteurId`, `statut` ou `role`.
- Les valeurs sont normalisées (espaces supprimés, email en minuscules, nombres issus de l'URL convertis) et bornées (longueurs, pages de 50 résultats au maximum, dates non futures).
- Les identifiants sont vérifiés (24 caractères hexadécimaux) avant tout accès à la base.

### 8.3 Gestion des erreurs

Toutes les erreurs de l'API ont **le même format** :

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Données invalides",
    "details": [
      { "champ": "type", "message": "type doit être PERDU ou TROUVE" }
    ]
  }
}
```

- Les erreurs métier sont levées avec `AppError(statut, code, message)`. Les contrôleurs asynchrones sont enveloppés par `asyncHandler` : aucune erreur n'est perdue.
- Un middleware central (`errorHandler`) traduit aussi les erreurs de Zod, de Mongoose (validation, identifiant invalide, doublon), du validateur MongoDB et de JWT.
- Une route inexistante répond `ROUTE_NOT_FOUND` ; une erreur imprévue répond `INTERNAL_ERROR` sans fuite d'information.

Codes fréquents :

| Code HTTP | Code applicatif                        |
| :-------: | -------------------------------------- |
|    400    | `VALIDATION_ERROR`                     |
|    401    | `UNAUTHENTICATED` / `INVALID_TOKEN`    |
|    403    | `FORBIDDEN`                            |
|    404    | `ROUTE_NOT_FOUND`                      |
|    409    | `EMAIL_ALREADY_USED` / `DUPLICATE_KEY` |
|    429    | `TOO_MANY_REQUESTS`                    |

### 8.4 Sécurité

- **Mots de passe** hachés avec bcrypt ; le hash n'est jamais renvoyé par l'API.
- **JWT** relu à chaque requête : un compte désactivé ou un jeton émis avant un changement de mot de passe est refusé immédiatement.
- **Helmet** (en-têtes HTTP), **limiteur de requêtes** (300 par quart d'heure sur l'API, tentatives de connexion échouées limitées), taille des corps JSON limitée à 1 Mo.
- **Anti-fraude** : un membre ne peut lire que ses propres déclarations (réponse 404, pour ne pas révéler l'existence de celles des autres). Dans une correspondance, la déclaration de l'autre personne reste masquée (type, catégorie et zone seulement) tant que la correspondance n'est pas acceptée. Les emails et téléphones ne sont jamais exposés dans les déclarations.
- **Recherche par mot-clé** : les caractères spéciaux sont échappés avant d'être utilisés dans une expression régulière.

### 8.5 Recherche et exploration (binôme 2)

**Principe :** la recherche est un **moteur backend**, pas une liste publique. La route globale est réservée à l'administrateur ; un membre n'a accès qu'à son propre historique et à ses notifications.

**Critères de recherche** (`GET /api/search`, tous facultatifs et combinables par « ET ») :

| Paramètre               | Effet                                                                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `q`                     | Mot-clé dans le titre et la description (index texte en français, le titre pèse 3 fois plus). Plusieurs mots sont combinés par « OU », classés par pertinence |
| `type`                  | `PERDU` ou `TROUVE`                                                                                                                                           |
| `statut`                | `PUBLIEE`, `EN_COURS`, `RESTITUEE`, `SUPPRIMEE`. Aucun statut imposé : l'administrateur voit tout                                                             |
| `categorieId`, `zoneId` | Égalité sur l'identifiant                                                                                                                                     |
| `dateDebut`, `dateFin`  | Période (`AAAA-MM-JJ`, bornes incluses) sur `dateEvenement`                                                                                                   |
| `sort`                  | `recent`, `ancien` (date de publication), `evenement_recent`, `evenement_ancien` (date de l'événement)                                                        |
| `page`, `limit`         | Pagination (10 par défaut, 50 au maximum)                                                                                                                     |

- **Pourquoi la période porte sur `dateEvenement`** (date de la perte ou de la découverte) et non sur la date de saisie : on peut déclarer un objet plusieurs jours après l'avoir perdu. Pour rapprocher deux déclarations, la date réelle est plus pertinente.
- **Tri stable** : chaque tri est départagé par `_id`, pour que deux déclarations de même date ne changent pas de page d'un appel à l'autre.
- **Aucun résultat** : réponse `200` avec `data: []` et `total: 0`. Ce n'est pas une erreur.
- **Catégories et zones** (`/search/categories`, `/search/zones`) : mot-clé insensible à la casse, tri alphabétique français (`collation` `fr`, « Sacs » et « bags » sont comparés sans tenir compte de la casse ni des accents), pagination.
- **Historique du membre** (`/search/me/declarations`) : filtres mot-clé, type, statut, catégorie, zone, périodes, tri, pagination. L'identifiant du membre vient du jeton ; les déclarations supprimées sont exclues.
- **Notifications** (`/notifications`) : filtres `lue`, `type`, période, tri, pagination, et compteur de non lues. Pas de recherche textuelle : les messages sont générés par le système.

**Performances (index MongoDB).** Mesures avec `explain("executionStats")` sur 20 000 déclarations (`limit(10)`) :

| Requête                          | Avant                                             | Après                   |
| -------------------------------- | ------------------------------------------------- | ----------------------- |
| Sans filtre, tri récent          | parcours complet + tri, 20 004 documents examinés | `idx_tri_creation`, 10  |
| Type seul                        | 9 931                                             | 23                      |
| Type + statut                    | 7 031                                             | 29                      |
| Type + statut + zone + catégorie | 819 (tri en mémoire)                              | 10                      |
| Période, tri événement           | parcours complet, 20 004                          | `idx_tri_evenement`, 10 |
| Tout combiné, tri événement      | 819 (tri en mémoire)                              | 10                      |
| Statut rare seul (`RESTITUEE`)   | parcours complet, 20 004                          | 60                      |

Index créés : `idx_texte` (recherche par mot-clé), `idx_recherche_creation` et `idx_recherche_evenement` (filtres par égalité puis champ de tri puis `_id`), `idx_tri_creation` et `idx_tri_evenement` (tri sans filtre, filtre de période). Le détail et la méthode sont dans `docs/search-performance.md`.

Le critère retenu est le nombre de documents examinés, plus fiable que les millisecondes : avec 20 000 documents tout tient en mémoire, alors que le coût d'un parcours complet croît avec la taille de la base.

**Évolution avec beaucoup de données (100 000 déclarations et plus).** Les index évitent de lire la collection et le plafond de 50 résultats limite les données transférées. Pour aller plus loin : pagination par curseur (`dateCreation` et `_id` de la dernière ligne) à la place de `skip`, qui ralentit sur les pages très profondes, et compteur `total` approximatif, car il est recalculé à chaque requête.

### 8.6 Matching (binôme 3)

À chaque publication d'une déclaration, le serveur la compare, en arrière-plan, aux déclarations `PUBLIEE` et non masquées du type opposé, d'un autre auteur.

![Fonctionnement du matching](backend/docs/images/matching.jpeg)

| Critère                     | Poids (sans photo) | Poids (avec photos) | Méthode                                                                                                           |
| --------------------------- | :----------------: | :-----------------: | ----------------------------------------------------------------------------------------------------------------- |
| Texte (titre + description) |        50 %        |        30 %         | similarité sémantique d'un modèle multilingue (MiniLM) ; repli sur les mots communs si le modèle est indisponible |
| Lieu                        |        25 %        |        15 %         | même zone : 1, sinon 0,3                                                                                          |
| Date                        |        15 %        |        10 %         | écart entre la perte et la découverte ; un objet trouvé avant d'avoir été perdu est pénalisé                      |
| Catégorie                   |        10 %        |         5 %         | identique : 1, sinon 0                                                                                            |
| Photo                       |         –          |        40 %         | similarité d'images (modèle CLIP)                                                                                 |

- Seuil minimal de **50 %**, **trois propositions maximum**, triées par score.
- Les 5 scores détaillés sont conservés dans `analyses_matching` (traçabilité du calcul).
- Les URLs de photos sont contrôlées (protection contre les requêtes vers le réseau interne) et le chargement d'image a un délai maximum.
- Une correspondance est une **proposition**, pas une vérité : le trouveur peut l'accepter, la refuser, ou demander une vérification.

#### Vérification de la propriété

![Vérification de la propriété](backend/docs/images/verification-propriete.jpeg)

Le propriétaire envoie une preuve privée (un détail connu de lui seul), le trouveur peut poser une question, le propriétaire répond, puis le trouveur accepte ou refuse. L'acceptation est impossible sans preuve. La déclaration de l'autre personne n'est révélée qu'après acceptation.

### 8.7 Notifications

- **Événements** : nouvelle correspondance (les deux membres), preuve envoyée, question posée, réponse donnée, correspondance acceptée ou refusée, changement de statut, objet restitué, signalement traité, déclaration masquée ou restaurée, nouveau signalement (administrateurs).
- **Destinataire** : toujours un utilisateur précis (`utilisateurId`).
- **Stockage** : collection `notifications` (titre, message, type, date de création, `lue`, `dateLecture`).
- **Lecture** : `PATCH /notifications/:id/read` ou `/read-all`. Seul le destinataire peut marquer une notification comme lue ; la notification d'un autre membre répond 404.
- Une notification qui échoue ne bloque jamais l'action principale.

### 8.8 Administration, modération et statistiques (binôme 4)

- **Signalements** : un membre signale une déclaration (un motif parmi fausse déclaration, contenu inapproprié, doublon, information incorrecte, autre). Un membre ne peut signaler la même déclaration qu'une seule fois. L'administrateur consulte, filtre et traite les signalements.
- **Modération** : masquer ou restaurer une déclaration (champ `moderation.estMasquee`, un motif est exigé), suspendre ou réactiver un compte. Une déclaration masquée sort du matching et bloque les actions sur ses correspondances.
- **Statistiques** calculées dans MongoDB par agrégation : vue d'ensemble (utilisateurs, déclarations par type et statut, correspondances, restitutions, signalements), évolution dans le temps (par jour ou par mois, sur une période), répartition par zone et par catégorie, export CSV.

### 8.9 Détection d'anomalies (binôme 5)

Un graphe reliant utilisateurs, objets et zones est construit à partir des déclarations ; un algorithme d'isolation (Isolation Forest) attribue un score d'anomalie aux comptes au comportement atypique. L'administrateur peut consulter les anomalies et bloquer un compte (`/admin/anomalies`).

---

## 9. Cas particuliers et cas imprévus

### Cas particuliers du cahier des charges

| Cas                                              | Décision                                                                                                                                                                                                                                                                       |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **1. Deux objets similaires**                    | Le score multi-critères ne suffit pas : il faut une preuve privée du propriétaire et l'acceptation du trouveur. La déclaration de l'autre reste masquée avant acceptation, donc impossible de copier une description                                                           |
| **2. Plusieurs correspondances**                 | Trois propositions au maximum, triées par score, consultables par l'auteur ; dès qu'une correspondance est acceptée, les autres sont annulées et leurs auteurs prévenus                                                                                                        |
| **3. Refus puis nouvelle information**           | Une déclaration `PUBLIEE` reste modifiable. Une correspondance refusée reste refusée. Le recalcul n'est pas automatique : il peut être relancé avec `POST /correspondances/analyser/:declarationId` (voir §12)                                                                 |
| **4. Deux personnes revendiquent le même objet** | Chaque propriétaire a sa propre correspondance et doit prouver la propriété. Celui qui a trouvé l'objet décide ; l'acceptation d'une correspondance annule les autres                                                                                                          |
| **5. Correspondance tardive**                    | Chaque nouvelle déclaration est comparée à toutes les déclarations opposées publiées, sans limite d'ancienneté. Le score de date baisse avec l'écart (plus de 90 jours : score minimal), mais un texte, un lieu et une catégorie concordants peuvent encore atteindre le seuil |
| **6. Objet finalement récupéré**                 | Les deux déclarations passent à `RESTITUEE` (état final, ni modifiable ni supprimable), les correspondances encore ouvertes sont annulées avec notification, une seconde confirmation est refusée                                                                              |

### Cas imprévus

| Situation                                                 | Comportement                                                                                                                                                             |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Un utilisateur supprime son compte                        | Le compte est désactivé (le mot de passe est redemandé) ; son jeton et sa connexion sont refusés ; ses déclarations et correspondances sont conservées pour l'historique |
| Déclaration supprimée alors qu'elle a des correspondances | Les correspondances ouvertes sont annulées et les personnes concernées prévenues. La suppression est refusée si la remise est en cours ou terminée                       |
| Déclaration signalée alors qu'elle est légitime           | L'administrateur traite le signalement sans masquer la déclaration ; un membre ne peut signaler qu'une fois la même déclaration                                          |
| Déclaration modifiée fortement                            | Pendant la remise (`EN_COURS`), seuls la description et la photo sont modifiables                                                                                        |
| Information personnelle publiée par erreur                | L'administrateur peut masquer la déclaration ; emails et téléphones ne sont de toute façon jamais exposés par les déclarations                                           |
| Énorme quantité de données                                | Pagination obligatoire (50 maximum), index mesurés, champs limités                                                                                                       |
| Dernier administrateur                                    | Il ne peut être ni supprimé ni désactivé                                                                                                                                 |
| Notification impossible à créer                           | L'action principale réussit quand même                                                                                                                                   |

---

## 10. Tests et documentation

### Collections Postman (dossier `postman/`)

| Collection                         | Contenu                                                                                                                                                                                                                                                        |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LostFound_Scenario_Soutenance`    | **Scénario complet** : inscription de trois membres, déclaration de perte, déclaration d'objet trouvé, matching, notifications, vérification de propriété, acceptation, restitution, vue administrateur, suppression de compte. À lancer avec _Run collection_ |
| `auth-users-security`              | Comptes, authentification, sécurité                                                                                                                                                                                                                            |
| `declarations`                     | Déclarations, catégories, zones                                                                                                                                                                                                                                |
| `search`                           | Recherche administrateur, catégories, zones, historique du membre, notifications (75 requêtes avec tests automatiques)                                                                                                                                         |
| `matching`                         | Matching et correspondances                                                                                                                                                                                                                                    |
| `binome4-admin-referentiels-stats` | Administration, référentiels, statistiques                                                                                                                                                                                                                     |
| `Test_Signalement`                 | Signalements                                                                                                                                                                                                                                                   |

Import : Postman, _Import_, sélectionner les fichiers. Variable à vérifier : `baseUrl` (`http://localhost:3000/api`). Pour le scénario de soutenance, créer au préalable le compte administrateur (voir §4). Les collections peuvent aussi être lancées en ligne de commande avec `newman run <fichier>`.

### Autres éléments

- `docs/search-performance.md` : mesures de performance et justification des index.
- `backend/scripts/test-*.js` : tests des services.
- Validation et erreurs : chaque route est testée dans Postman avec ses cas passants et ses cas d'erreur (paramètres invalides, sans jeton, rôle insuffisant).
- Documentation interactive de l'API : Swagger (voir section suivante).

---

## 11. Documentation Swagger (OpenAPI)

L'API est documentée en **OpenAPI 3** avec Swagger. La documentation est **générée automatiquement** à partir des routes : il n'y a pas de fichier à écrire à la main, il suffit de relancer la génération quand les routes changent.

| Élément                | Valeur                                                                                                    |
| ---------------------- | --------------------------------------------------------------------------------------------------------- |
| Script de génération   | `backend/swagger.js`                                                                                      |
| Commande               | `npm run swagger` (à lancer depuis `backend/`)                                                            |
| Fichier produit        | `backend/docs/swagger-output.json`                                                                        |
| Outil                  | `swagger-autogen` (format OpenAPI `3.0.0`)                                                                |
| Point d'entrée analysé | `src/routes/index.js` (les `router.use(...)` et `require(...)` vers chaque fichier de routes sont suivis) |
| Serveur déclaré        | `http://localhost:<PORT>/api` (valeur de `PORT` du `.env`, `5000` à défaut)                               |

### 11.1 Comment la documentation est produite

1. `swagger-autogen` parcourt les routes et écrit `docs/swagger-output.json`.
2. La fonction `rangerLesRoutes()` relit ce fichier, puis :
   - range chaque route dans son **groupe (tag)** d'après le début de son chemin (`/auth/...` → `Auth`, `/declarations/...` → `Declarations`) ;
   - retire l'exigence de jeton des **routes publiques** ;
   - conserve un tag écrit à la main (`#swagger.tags`) s'il existe déjà sur la route.
3. `app.js` lit le fichier final pour afficher l'interface Swagger.

### 11.2 Utilisation

```bash
cd backend
npm run swagger     # génère / met à jour docs/swagger-output.json
npm run dev         # démarre le serveur
```

Ouvrir ensuite l'interface Swagger dans le navigateur : `http://localhost:3000/api-docs` (le chemin exact est celui défini dans `app.js`).

> [!NOTE]
> La documentation n'est pas mise à jour toute seule : après l'ajout ou la modification d'une route, relancer `npm run swagger`.

### 11.3 S'authentifier dans Swagger

Le schéma de sécurité est un jeton **Bearer JWT** (`bearerAuth`), appliqué par défaut à toutes les routes (cadenas 🔒 dans l'interface).

Étapes :

1. Appeler `POST /auth/login` depuis Swagger (route publique) avec l'email et le mot de passe.
2. Copier le jeton JWT renvoyé dans la réponse.
3. Cliquer sur le bouton **Authorize** et coller le jeton.
4. Appeler les routes protégées : le jeton est envoyé dans l'en-tête `Authorization: Bearer <jeton>`.

Routes **sans jeton** (pas de cadenas) :

| Route            | Usage           |
| ---------------- | --------------- |
| `/health`        | État du serveur |
| `/auth/register` | Inscription     |
| `/auth/login`    | Connexion       |

### 11.4 Groupes (tags) affichés dans Swagger

| Préfixe de route   | Groupe          | Description                      |
| ------------------ | --------------- | -------------------------------- |
| `/health`          | Health          | État du serveur                  |
| `/auth`            | Auth            | Inscription / connexion          |
| `/users`           | Users           | Utilisateurs                     |
| `/declarations`    | Declarations    | Objets perdus / trouvés          |
| `/categories`      | Categories      | Référentiel catégories           |
| `/zones`           | Zones           | Référentiel zones                |
| `/search`          | Search          | Recherche                        |
| `/notifications`   | Notifications   | Notifications                    |
| `/correspondances` | Correspondances | Matching                         |
| `/admin`           | Admin           | Administration, stats, anomalies |
| `/signalements`    | Signalements    | Signalements                     |

### 11.5 Ajouter un nouveau groupe ou une nouvelle route publique

Dans `backend/swagger.js` :

| Besoin                                    | Où modifier                                                                            |
| ----------------------------------------- | -------------------------------------------------------------------------------------- |
| Nouveau groupe (nouveau préfixe de route) | ajouter une ligne dans `TAGS_PAR_PREFIXE` **et** dans la liste `tags` de l'objet `doc` |
| Nouvelle route accessible sans jeton      | ajouter son chemin dans `ROUTES_PUBLIQUES`                                             |
| Forcer le groupe d'une route précise      | annoter la route avec `#swagger.tags = ['NomDuGroupe']`                                |

---

## 12. Limites connues et évolutions

| Limite                                                | Détail                                                                                                                                                                                            |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 🖥️ **Pas de frontend**                                | seul le backend est livré                                                                                                                                                                         |
| 💬 **Messagerie**                                     | les modèles `Conversation` et `Message` existent dans le schéma, mais aucune route ne les utilise. L'échange entre membres passe par la vérification en question et réponse sur la correspondance |
| 🧾 **Historique des événements d'une correspondance** | seuls le statut et les dates sont conservés ; un journal détaillé (qui a fait quoi, quand) serait la prochaine amélioration                                                                       |
| 🔄 **Recalcul après modification**                    | modifier une déclaration ne relance pas automatiquement le matching                                                                                                                               |
| 🔕 **Notifications non envoyées**                     | le type `NOUVEAU_MESSAGE` existe, mais n'est pas utilisé (pas de messagerie)                                                                                                                      |
| 📄 **Pagination**                                     | par `skip`, suffisante jusqu'à plusieurs dizaines de milliers de déclarations ; une pagination par curseur serait préférable au-delà                                                              |
| 🔤 **Tri alphabétique**                               | des catégories et des zones fait en mémoire, ce qui est sans conséquence pour quelques dizaines de lignes                                                                                         |

---

## 13. Équipe et organisation du travail

| Binôme | Domaine                                     | Membres                           |
| ------ | ------------------------------------------- | --------------------------------- |
| 1      | Utilisateurs, déclarations, sécurité        | _Islem Trabelsi & Mouna Zarrouk_  |
| 2      | Recherche et exploration                    | _Amel Bellakoud & Maram Aouini_   |
| 3      | Matching et résolution                      | _Molka Zaki Touati & Islem Naski_ |
| 4      | Administration, modération, statistiques    | _Loujaine Fersi & Eya Houri_      |
| 5      | Détection d'anomalies basée sur les graphes | _Molka Guedri_                    |

**Organisation Git :** chaque fonctionnalité ou tâche est développée dans **sa propre branche**, créée à partir de `main` à jour, testée avec Postman, puis intégrée dans `main` par pull request relue par un autre membre.

Règles suivies :

- `git pull origin main` avant de créer une branche et avant de pousser ;
- jamais de commit direct dans `main`, jamais de `push --force` ;
- en cas de conflit, conserver les deux côtés et vérifier qu'il ne reste aucun marqueur `<<<<<<<` (`git grep -n "<<<<<<<"`) ;
- `package-lock.json` ne change que lorsqu'on ajoute ou retire une dépendance.
