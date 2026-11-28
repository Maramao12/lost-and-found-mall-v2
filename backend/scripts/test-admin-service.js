/* ============================================================
 * scripts/test-admin-users.js
 *
 * Tests de la fonction getUsers du admin.service.js
 *
 * Fonctionnalités testées :
 * - Consultation des utilisateurs
 * - Pagination
 * - Recherche par nom, prénom et email
 * - Filtrage par rôle
 * - Filtrage par état du compte
 * - Tri par date de création
 * - Protection du mot de passe
 *
 * Les utilisateurs temporaires sont supprimés à la fin.
 * ============================================================ */

require("dotenv").config();

const mongoose = require("mongoose");
const Utilisateur = require("../src/models/Utilisateur");
const { getUsers } = require("../src/services/admin.service");

// Identifiant unique pour isoler les données de test
const token = `TESTADMIN${Date.now()}`;

const emailsCrees = [];

let total = 0;
let reussis = 0;
let echoues = 0;

// ============================================================
// OUTIL : afficher le résultat d'un test
// ============================================================

function tester(nom, condition) {
  total++;

  if (condition) {
    reussis++;
    console.log(`[OK] ${nom}`);
  } else {
    echoues++;
    console.log(`[ECHEC] ${nom}`);
  }
}

// ============================================================
// OUTIL : créer les utilisateurs temporaires
// ============================================================

async function creerUtilisateursTemporaires() {
  const utilisateurs = [
    {
      nom: token,
      prenom: `${token}Ahmed`,
      email: `${token.toLowerCase()}1@test.tn`,
      telephone: "22111001",
      motDePasseHash: "hash-test-1",
      role: "MEMBRE",
      actif: true,
      dateCreation: new Date("2026-01-01T10:00:00"),
    },
    {
      nom: token,
      prenom: `${token}Amel`,
      email: `${token.toLowerCase()}2@test.tn`,
      telephone: "22111002",
      motDePasseHash: "hash-test-2",
      role: "MEMBRE",
      actif: false,
      dateCreation: new Date("2026-01-02T10:00:00"),
    },
    {
      nom: token,
      prenom: `${token}Ali`,
      email: `${token.toLowerCase()}3@test.tn`,
      telephone: "22111003",
      motDePasseHash: "hash-test-3",
      role: "ADMIN",
      actif: true,
      dateCreation: new Date("2026-01-03T10:00:00"),
    },
    {
      nom: token,
      prenom: `${token}Sarra`,
      email: `${token.toLowerCase()}4@test.tn`,
      telephone: "22111004",
      motDePasseHash: "hash-test-4",
      role: "MEMBRE",
      actif: true,
      dateCreation: new Date("2026-01-04T10:00:00"),
    },
    {
      nom: token,
      prenom: `${token}Yassine`,
      email: `${token.toLowerCase()}5@test.tn`,
      telephone: "22111005",
      motDePasseHash: "hash-test-5",
      role: "MEMBRE",
      actif: false,
      dateCreation: new Date("2026-01-05T10:00:00"),
    },
  ];

  const resultats = await Utilisateur.insertMany(utilisateurs);

  resultats.forEach((u) => emailsCrees.push(u.email));
}

// ============================================================
// TESTS : CONSULTATION DES UTILISATEURS
// ============================================================

async function executerTests() {
  // ----------------------------------------------------------
  // TEST 1 : consultation générale avec recherche isolée
  // ----------------------------------------------------------

  const resultat = await getUsers({
    search: token,
    page: 1,
    limit: 10,
  });

  tester(
    "Consultation générale des utilisateurs",
    resultat.data.length === 5 && resultat.pagination.total === 5,
  );

  // ----------------------------------------------------------
  // TEST 2 : pagination première page
  // ----------------------------------------------------------

  const page1 = await getUsers({
    search: token,
    page: 1,
    limit: 2,
  });

  tester(
    "Pagination de la première page",
    page1.data.length === 2 &&
      page1.pagination.page === 1 &&
      page1.pagination.limit === 2,
  );

  // ----------------------------------------------------------
  // TEST 3 : pagination deuxième page
  // ----------------------------------------------------------

  const page2 = await getUsers({
    search: token,
    page: 2,
    limit: 2,
  });

  tester(
    "Pagination de la deuxième page",
    page2.data.length === 2 && page2.pagination.page === 2,
  );

  // ----------------------------------------------------------
  // TEST 4 : pagination troisième page
  // ----------------------------------------------------------

  const page3 = await getUsers({
    search: token,
    page: 3,
    limit: 2,
  });

  tester(
    "Pagination de la troisième page",
    page3.data.length === 1 && page3.pagination.page === 3,
  );

  // ----------------------------------------------------------
  // TEST 5 : nombre total et nombre de pages
  // ----------------------------------------------------------

  tester("Calcul du nombre total d'utilisateurs", page1.pagination.total === 5);

  tester("Calcul du nombre total de pages", page1.pagination.pages === 3);

  // ----------------------------------------------------------
  // TEST 6 : recherche par nom
  // ----------------------------------------------------------

  const parNom = await getUsers({
    search: token,
    page: 1,
    limit: 10,
  });

  tester("Recherche par nom", parNom.data.length === 5);

  // ----------------------------------------------------------
  // TEST 7 : recherche par prénom
  // ----------------------------------------------------------

  const parPrenom = await getUsers({
    search: `${token}Ahmed`,
    page: 1,
    limit: 10,
  });

  tester(
    "Recherche par prénom",
    parPrenom.data.length === 1 && parPrenom.data[0].prenom === `${token}Ahmed`,
  );

  // ----------------------------------------------------------
  // TEST 8 : recherche par email
  // ----------------------------------------------------------

  const parEmail = await getUsers({
    search: `${token.toLowerCase()}1@test.tn`,
    page: 1,
    limit: 10,
  });

  tester("Recherche par email", parEmail.data.length === 1);

  // ----------------------------------------------------------
  // TEST 9 : filtre par rôle MEMBRE
  // ----------------------------------------------------------

  const membres = await getUsers({
    search: token,
    role: "MEMBRE",
    page: 1,
    limit: 10,
  });

  tester(
    "Filtre par rôle MEMBRE",
    membres.data.length === 4 && membres.data.every((u) => u.role === "MEMBRE"),
  );

  // ----------------------------------------------------------
  // TEST 10 : filtre par rôle ADMIN
  // ----------------------------------------------------------

  const admins = await getUsers({
    search: token,
    role: "ADMIN",
    page: 1,
    limit: 10,
  });

  tester(
    "Filtre par rôle ADMIN",
    admins.data.length === 1 && admins.data.every((u) => u.role === "ADMIN"),
  );

  // ----------------------------------------------------------
  // TEST 11 : filtre comptes actifs
  // ----------------------------------------------------------

  const actifs = await getUsers({
    search: token,
    actif: "true",
    page: 1,
    limit: 10,
  });

  tester(
    "Filtre des comptes actifs",
    actifs.data.length === 3 && actifs.data.every((u) => u.actif === true),
  );

  // ----------------------------------------------------------
  // TEST 12 : filtre comptes inactifs
  // ----------------------------------------------------------

  const inactifs = await getUsers({
    search: token,
    actif: "false",
    page: 1,
    limit: 10,
  });

  tester(
    "Filtre des comptes inactifs",
    inactifs.data.length === 2 && inactifs.data.every((u) => u.actif === false),
  );

  // ----------------------------------------------------------
  // TEST 13 : tri par date de création
  // ----------------------------------------------------------

  const tries = await getUsers({
    search: token,
    page: 1,
    limit: 10,
  });

  const dates = tries.data.map((u) => new Date(u.dateCreation).getTime());

  const triCorrect = dates.every(
    (date, index) => index === 0 || dates[index - 1] >= date,
  );

  tester("Tri du plus récent au plus ancien", triCorrect);

  // ----------------------------------------------------------
  // TEST 14 : recherche sans résultat
  // ----------------------------------------------------------

  const vide = await getUsers({
    search: `${token}_INEXISTANT`,
    page: 1,
    limit: 10,
  });

  tester(
    "Recherche sans résultat",
    vide.data.length === 0 && vide.pagination.total === 0,
  );

  // ----------------------------------------------------------
  // TEST 15 : absence du mot de passe
  // ----------------------------------------------------------

  tester(
    "Protection du mot de passe",
    resultat.data.every((u) => !u.motDePasseHash),
  );

  // ----------------------------------------------------------
  // TEST 16 : aucune répétition entre les pages
  // ----------------------------------------------------------

  const idsPage1 = page1.data.map((u) => u._id.toString());
  const idsPage2 = page2.data.map((u) => u._id.toString());

  const sansDoublon = idsPage1.every((id) => !idsPage2.includes(id));

  tester("Absence de doublons entre les pages", sansDoublon);
}

// ============================================================
// EXÉCUTION PRINCIPALE
// ============================================================

async function main() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);

    console.log("Connexion MongoDB réussie !");

    console.log("\n==================================");
    console.log("TESTS : SERVICE ADMIN - UTILISATEURS");
    console.log("==================================\n");

    await creerUtilisateursTemporaires();

    console.log("Utilisateurs temporaires créés.\n");

    await executerTests();
  } catch (erreur) {
    console.error("\nErreur pendant les tests :", erreur);
  } finally {
    // Suppression uniquement des utilisateurs créés par ce test
    if (emailsCrees.length > 0) {
      await Utilisateur.deleteMany({
        email: { $in: emailsCrees },
      });

      console.log("\nUtilisateurs temporaires supprimés.");
    }

    console.log("\n==================================");
    console.log("RÉSUMÉ DES TESTS");
    console.log("==================================");

    console.log(`Total : ${total}`);
    console.log(`Réussis : ${reussis}`);
    console.log(`Échoués : ${echoues}`);

    if (echoues === 0 && total > 0) {
      console.log("\nTous les tests exécutés sont réussis !");
    } else {
      console.log("\nCertains tests nécessitent une vérification.");
    }

    await mongoose.disconnect();

    console.log("Connexion MongoDB fermée.");
  }
}

main();
