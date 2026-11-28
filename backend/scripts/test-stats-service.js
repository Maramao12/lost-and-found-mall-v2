/* =====================================================================
   scripts/test-stats-service.js

   Tests du service de pagination des statistiques.

   IMPORTANT :
   Les tests utilisent une base séparée :
   lostfound_stats_test

   La base habituelle lostfound n'est pas modifiée.
   ===================================================================== */

require("dotenv").config();

const mongoose = require("mongoose");

const {
  getStatsParZone,
  getStatsParCategorie,
} = require("../src/services/stats.service");

const token = `TEST_STATS_${Date.now()}`;

let idsZones = [];
let idsCategories = [];
let idsDeclarations = [];

let totalTests = 0;
let reussis = 0;
let echoues = 0;

function tester(nom, condition) {
  totalTests++;

  if (condition) {
    reussis++;
    console.log(`[OK] ${nom}`);
  } else {
    echoues++;
    console.log(`[ECHEC] ${nom}`);
  }
}

async function testerErreur(nom, fonction) {
  totalTests++;

  try {
    await fonction();
    echoues++;
    console.log(`[ECHEC] ${nom} : aucune erreur déclenchée`);
  } catch (erreur) {
    reussis++;
    console.log(`[OK] ${nom}`);
  }
}

/**
 * Crée les données de test.
 */
async function creerDonneesTemporaires() {
  const db = mongoose.connection.db;

  const zones = [
    { nom: `${token}_Zone1` },
    { nom: `${token}_Zone2` },
    { nom: `${token}_Zone3` },
  ];

  const categories = [
    { nom: `${token}_Categorie1` },
    { nom: `${token}_Categorie2` },
    { nom: `${token}_Categorie3` },
  ];

  const resultatZones = await db.collection("zones").insertMany(zones);

  idsZones = Object.values(resultatZones.insertedIds);

  const resultatCategories = await db
    .collection("categories")
    .insertMany(categories);

  idsCategories = Object.values(resultatCategories.insertedIds);

  const auteurId = new mongoose.Types.ObjectId();

  const declarations = [
    // Zone 1 / Catégorie 1 : 2 déclarations.
    {
      zoneId: idsZones[0],
      categorieId: idsCategories[0],
      type: "PERDU",
      statut: "PUBLIEE",
    },
    {
      zoneId: idsZones[0],
      categorieId: idsCategories[0],
      type: "TROUVE",
      statut: "RESTITUEE",
    },

    // Zone 2 / Catégorie 2 : 2 déclarations.
    {
      zoneId: idsZones[1],
      categorieId: idsCategories[1],
      type: "PERDU",
      statut: "PUBLIEE",
    },
    {
      zoneId: idsZones[1],
      categorieId: idsCategories[1],
      type: "PERDU",
      statut: "PUBLIEE",
    },

    // Zone 3 / Catégorie 3 : 1 déclaration active.
    {
      zoneId: idsZones[2],
      categorieId: idsCategories[2],
      type: "TROUVE",
      statut: "PUBLIEE",
    },

    // Une déclaration supprimée : elle ne doit pas compter.
    {
      zoneId: idsZones[2],
      categorieId: idsCategories[2],
      type: "PERDU",
      statut: "SUPPRIMEE",
    },
  ];

  const documents = declarations.map(function (d) {
    return {
      ...d,
      titre: `${token}_objet`,
      description: `${token}_description`,
      auteurId,
      dateCreation: new Date(),
      dateModification: new Date(),
      dateEvenement: new Date(),
    };
  });

  const resultatDeclarations = await db
    .collection("declarations")
    .insertMany(documents);

  idsDeclarations = Object.values(resultatDeclarations.insertedIds);
}

/**
 * Tests des statistiques par zone.
 */
async function testerStatistiquesZones() {
  console.log("\n--- STATISTIQUES PAR ZONE ---\n");

  const page1 = await getStatsParZone({
    page: 1,
    limit: 2,
  });

  tester("Première page des zones : 2 résultats", page1.data.length === 2);

  tester("Nombre total de zones : 3", page1.pagination.total === 3);

  tester("Nombre total de pages : 2", page1.pagination.pages === 2);

  tester("Numéro de la première page correct", page1.pagination.page === 1);

  tester("Limite de la première page correcte", page1.pagination.limit === 2);

  const page2 = await getStatsParZone({
    page: 2,
    limit: 2,
  });

  tester("Deuxième page des zones : 1 résultat", page2.data.length === 1);

  tester("Numéro de la deuxième page correct", page2.pagination.page === 2);

  const idsPage1 = page1.data.map((item) => item.id.toString());

  const idsPage2 = page2.data.map((item) => item.id.toString());

  tester(
    "Absence de doublons entre les pages des zones",
    idsPage1.every((id) => !idsPage2.includes(id)),
  );

  const toutesZones = await getStatsParZone({
    page: 1,
    limit: 10,
  });

  const zone1 = toutesZones.data.find((item) => item.nom === `${token}_Zone1`);

  const zone3 = toutesZones.data.find((item) => item.nom === `${token}_Zone3`);

  tester("Calcul du total par zone", zone1 && zone1.total === 2);

  tester(
    "Calcul des déclarations perdues par zone",
    zone1 && zone1.perdus === 1,
  );

  tester(
    "Calcul des déclarations trouvées par zone",
    zone1 && zone1.trouves === 1,
  );

  tester(
    "Calcul des déclarations restituées par zone",
    zone1 && zone1.restituees === 1,
  );

  tester(
    "Exclusion de la déclaration supprimée",
    zone3 && zone3.total === 1 && zone3.perdus === 0,
  );
}

/**
 * Tests des statistiques par catégorie.
 */
async function testerStatistiquesCategories() {
  console.log("\n--- STATISTIQUES PAR CATÉGORIE ---\n");

  const page1 = await getStatsParCategorie({
    page: 1,
    limit: 2,
  });

  tester("Première page des catégories : 2 résultats", page1.data.length === 2);

  tester("Nombre total de catégories : 3", page1.pagination.total === 3);

  tester(
    "Nombre total de pages des catégories : 2",
    page1.pagination.pages === 2,
  );

  const page2 = await getStatsParCategorie({
    page: 2,
    limit: 2,
  });

  tester("Deuxième page des catégories : 1 résultat", page2.data.length === 1);

  const idsPage1 = page1.data.map((item) => item.id.toString());

  const idsPage2 = page2.data.map((item) => item.id.toString());

  tester(
    "Absence de doublons entre les pages des catégories",
    idsPage1.every((id) => !idsPage2.includes(id)),
  );

  const toutesCategories = await getStatsParCategorie({
    page: 1,
    limit: 10,
  });

  const categorie1 = toutesCategories.data.find(
    (item) => item.nom === `${token}_Categorie1`,
  );

  const categorie3 = toutesCategories.data.find(
    (item) => item.nom === `${token}_Categorie3`,
  );

  tester("Calcul du total par catégorie", categorie1 && categorie1.total === 2);

  tester(
    "Calcul des déclarations perdues par catégorie",
    categorie1 && categorie1.perdus === 1,
  );

  tester(
    "Calcul des déclarations trouvées par catégorie",
    categorie1 && categorie1.trouves === 1,
  );

  tester(
    "Calcul des déclarations restituées par catégorie",
    categorie1 && categorie1.restituees === 1,
  );

  tester(
    "Exclusion de la déclaration supprimée par catégorie",
    categorie3 && categorie3.total === 1 && categorie3.perdus === 0,
  );
}

/**
 * Tests des paramètres de pagination.
 */
async function testerParametres() {
  console.log("\n--- PARAMÈTRES DE PAGINATION ---\n");

  const resultat = await getStatsParZone();

  tester(
    "Paramètres par défaut : page 1 et limite 10",
    resultat.pagination.page === 1 && resultat.pagination.limit === 10,
  );

  await testerErreur("Refus d'une page égale à zéro", () =>
    getStatsParZone({ page: 0, limit: 2 }),
  );

  await testerErreur("Refus d'une limite égale à zéro", () =>
    getStatsParCategorie({ page: 1, limit: 0 }),
  );

  await testerErreur("Refus d'une limite supérieure à 100", () =>
    getStatsParCategorie({ page: 1, limit: 101 }),
  );

  await testerErreur("Refus d'une page non numérique", () =>
    getStatsParZone({ page: "abc", limit: 2 }),
  );
}

/**
 * Supprime uniquement les données créées par ce test.
 */
async function nettoyerDonneesTemporaires() {
  const db = mongoose.connection.db;

  if (idsDeclarations.length > 0) {
    await db.collection("declarations").deleteMany({
      _id: { $in: idsDeclarations },
    });
  }

  if (idsCategories.length > 0) {
    await db.collection("categories").deleteMany({
      _id: { $in: idsCategories },
    });
  }

  if (idsZones.length > 0) {
    await db.collection("zones").deleteMany({
      _id: { $in: idsZones },
    });
  }
}

/**
 * Lance tous les tests.
 */
async function main() {
  let connexionOuverte = false;

  try {
    if (!process.env.MONGODB_URI) {
      throw new Error("MONGODB_URI est absent du fichier .env");
    }

    // Utiliser une base distincte pour protéger lostfound.
    const uriTest = new URL(process.env.MONGODB_URI);
    uriTest.pathname = "/lostfound_stats_test";

    await mongoose.connect(uriTest.toString());
    connexionOuverte = true;

    console.log("Connexion à la base de test réussie !");
    console.log("Base utilisée : lostfound_stats_test");

    console.log("\n==================================");
    console.log("TESTS : SERVICE PAGINATION STATS");
    console.log("==================================");

    await creerDonneesTemporaires();

    console.log("\nDonnées temporaires créées.");

    await testerStatistiquesZones();
    await testerStatistiquesCategories();
    await testerParametres();
  } catch (erreur) {
    console.error("\nErreur pendant les tests :", erreur);
  } finally {
    if (connexionOuverte) {
      try {
        await nettoyerDonneesTemporaires();
        console.log("\nDonnées temporaires supprimées.");
      } catch (erreur) {
        console.error("Erreur pendant le nettoyage :", erreur.message);
      }

      console.log("\n==================================");
      console.log("RÉSUMÉ DES TESTS");
      console.log("==================================");

      console.log(`Total : ${totalTests}`);
      console.log(`Réussis : ${reussis}`);
      console.log(`Échoués : ${echoues}`);

      if (echoues === 0 && totalTests > 0) {
        console.log("\nTous les tests exécutés sont réussis !");
      } else {
        console.log("\nCertains tests nécessitent une vérification.");
      }

      await mongoose.disconnect();
      console.log("Connexion MongoDB fermée.");
    }
  }
}

main();
