/* ============================================================
 * scripts/test-notification-service.js
 *
 * Tests du service des notifications.
 * Les notifications temporaires créées sont supprimées
 * à la fin du script.
 * ============================================================ */

require("dotenv").config();

const mongoose = require("mongoose");
const Notification = require("../src/models/Notification");
const Utilisateur = require("../src/models/Utilisateur");
const { TYPE_NOTIFICATION } = require("../src/constants/enums");

const {
  getNotificationsMembre,
  rechercherNotificationsAdmin,
} = require("../src/services/notification.service");

let total = 0;
let reussis = 0;
let echoues = 0;

const notificationsCreees = [];

// Les notifications de test sont placées en 2099
// pour éviter les interférences avec les anciennes données.
const PERIODE_TEST = {
  dateDebut: "2099-01-01",
  dateFin: "2099-12-31",
};

// ------------------------------------------------------------
// Fonction pour afficher le résultat d'un test.
// ------------------------------------------------------------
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

// ------------------------------------------------------------
// Tester qu'une fonction déclenche une erreur.
// ------------------------------------------------------------
async function testerErreur(nom, fonction) {
  let erreurDetectee = false;

  try {
    await fonction();
  } catch (erreur) {
    erreurDetectee = true;
  }

  tester(nom, erreurDetectee);
}

// ------------------------------------------------------------
// Récupérer la liste des notifications.
// ------------------------------------------------------------
function extraireListe(resultat) {
  return resultat.data;
}

// Ajouter automatiquement la période de test aux filtres.
function creerFiltresTest(filtres = {}) {
  return { ...PERIODE_TEST, ...filtres };
}

// ============================================================
// EXÉCUTION DES TESTS
// ============================================================
async function executerTests() {
  try {
    const uri = process.env.MONGODB_URI || process.env.MONGO_URI;

    if (!uri) {
      throw new Error(
        "URI MongoDB introuvable. Vérifie MONGODB_URI dans ton fichier .env.",
      );
    }

    await mongoose.connect(uri);

    console.log("Connexion MongoDB réussie !\n");

    console.log("==================================");
    console.log("TESTS : SERVICE NOTIFICATIONS");
    console.log("==================================");

    // --------------------------------------------------------
    // 1. Trouver deux membres existants.
    // --------------------------------------------------------
    const membres = await Utilisateur.find({
      role: "MEMBRE",
    }).limit(2);

    if (membres.length < 2) {
      throw new Error(
        "Il faut au moins deux membres avec role MEMBRE dans la base pour effectuer les tests.",
      );
    }

    const membreA = membres[0];
    const membreB = membres[1];

    // --------------------------------------------------------
    // 2. Créer quatre notifications temporaires.
    // --------------------------------------------------------
    const notificationsTest = [
      {
        utilisateurId: membreA._id,
        titre: "Notification test récente",
        message: "Message de test numéro 1",
        type: TYPE_NOTIFICATION[0],
        lue: false,
        dateCreation: new Date("2099-01-02T12:00:00.000Z"),
      },
      {
        utilisateurId: membreA._id,
        titre: "Notification test ancienne",
        message: "Message de test numéro 2",
        type: TYPE_NOTIFICATION[1] || TYPE_NOTIFICATION[0],
        lue: true,
        dateCreation: new Date("2099-01-01T12:00:00.000Z"),
        dateLecture: new Date("2099-01-01T13:00:00.000Z"),
      },
      {
        utilisateurId: membreA._id,
        titre: "Notification test non lue",
        message: "Message de test numéro 3",
        type: TYPE_NOTIFICATION[0],
        lue: false,
        dateCreation: new Date("2099-01-02T10:00:00.000Z"),
      },
      {
        utilisateurId: membreB._id,
        titre: "Notification autre membre",
        message: "Cette notification appartient au membre B",
        type: TYPE_NOTIFICATION[0],
        lue: false,
        dateCreation: new Date("2099-01-02T11:00:00.000Z"),
      },
    ];

    const documents = await Notification.insertMany(notificationsTest);

    notificationsCreees.push(...documents.map((document) => document._id));

    console.log("Notifications temporaires créées.\n");

    // --------------------------------------------------------
    // TEST 1 : consultation des notifications du membre A.
    // --------------------------------------------------------
    const resultatMembre = await getNotificationsMembre(
      membreA._id,
      creerFiltresTest(),
      { page: 1, limit: 10 },
    );

    const listeMembre = extraireListe(resultatMembre);

    tester(
      "Consultation des notifications du membre",
      listeMembre.length === 3,
    );

    // --------------------------------------------------------
    // TEST 2 : isolation entre deux membres.
    // --------------------------------------------------------
    tester(
      "Un membre ne voit pas les notifications d'un autre",
      listeMembre.every(
        (notification) =>
          notification.utilisateurId.toString() === membreA._id.toString(),
      ) &&
        !listeMembre.some((notification) =>
          notificationsCreees
            .slice(3)
            .some((id) => id.toString() === notification._id.toString()),
        ),
    );

    // --------------------------------------------------------
    // TEST 3 : filtre notifications non lues.
    // --------------------------------------------------------
    const nonLues = await getNotificationsMembre(
      membreA._id,
      creerFiltresTest({ lue: false }),
      { page: 1, limit: 10 },
    );

    tester(
      "Filtre des notifications non lues",
      extraireListe(nonLues).length === 2 &&
        extraireListe(nonLues).every(
          (notification) => notification.lue === false,
        ),
    );

    // --------------------------------------------------------
    // TEST 4 : filtre notifications lues.
    // --------------------------------------------------------
    const lues = await getNotificationsMembre(
      membreA._id,
      creerFiltresTest({ lue: true }),
      { page: 1, limit: 10 },
    );

    tester(
      "Filtre des notifications lues",
      extraireListe(lues).length === 1 &&
        extraireListe(lues).every((notification) => notification.lue === true),
    );

    // --------------------------------------------------------
    // TEST 5 : filtre par type.
    // --------------------------------------------------------
    const typeRecherche = TYPE_NOTIFICATION[0];

    const parType = await getNotificationsMembre(
      membreA._id,
      creerFiltresTest({ type: typeRecherche }),
      { page: 1, limit: 10 },
    );

    tester(
      "Filtre par type de notification",
      extraireListe(parType).length === 2 &&
        extraireListe(parType).every(
          (notification) => notification.type === typeRecherche,
        ),
    );

    // --------------------------------------------------------
    // TEST 6 : filtre par période.
    // --------------------------------------------------------
    const parPeriode = await getNotificationsMembre(membreA._id, PERIODE_TEST, {
      page: 1,
      limit: 10,
    });

    tester("Filtre par période", extraireListe(parPeriode).length === 3);

    // --------------------------------------------------------
    // TEST 7 : pagination.
    // --------------------------------------------------------
    const page1 = await getNotificationsMembre(
      membreA._id,
      creerFiltresTest(),
      { page: 1, limit: 2 },
    );

    const page2 = await getNotificationsMembre(
      membreA._id,
      creerFiltresTest(),
      { page: 2, limit: 2 },
    );

    tester(
      "Pagination des notifications",
      extraireListe(page1).length === 2 &&
        extraireListe(page2).length === 1 &&
        page1.pagination.total === 3 &&
        page1.pagination.pages === 2,
    );

    // --------------------------------------------------------
    // TEST 8 : tri récent et ancien.
    // --------------------------------------------------------
    const recent = await getNotificationsMembre(
      membreA._id,
      creerFiltresTest(),
      { page: 1, limit: 10, sort: "recent" },
    );

    const ancien = await getNotificationsMembre(
      membreA._id,
      creerFiltresTest(),
      { page: 1, limit: 10, sort: "ancien" },
    );

    const listeRecent = extraireListe(recent);
    const listeAncien = extraireListe(ancien);

    tester(
      "Tri récent et ancien",
      listeRecent.length === 3 &&
        listeAncien.length === 3 &&
        new Date(listeRecent[0].dateCreation) >=
          new Date(listeAncien[0].dateCreation),
    );

    // --------------------------------------------------------
    // TEST 9 : consultation administrative.
    // --------------------------------------------------------
    const admin = await rechercherNotificationsAdmin(PERIODE_TEST, {
      page: 1,
      limit: 100,
    });

    const listeAdmin = extraireListe(admin);

    tester(
      "Consultation générale des notifications par l'admin",
      listeAdmin.length === 4 &&
        listeAdmin.some(
          (notification) =>
            notification.utilisateurId.toString() === membreA._id.toString(),
        ) &&
        listeAdmin.some(
          (notification) =>
            notification.utilisateurId.toString() === membreB._id.toString(),
        ),
    );

    // --------------------------------------------------------
    // TEST 10 : pagination administrative.
    // --------------------------------------------------------
    const adminPage = await rechercherNotificationsAdmin(PERIODE_TEST, {
      page: 1,
      limit: 2,
    });

    tester(
      "Pagination des notifications administrateur",
      extraireListe(adminPage).length === 2 &&
        adminPage.pagination.page === 1 &&
        adminPage.pagination.total === 4,
    );

    // --------------------------------------------------------
    // TEST 11 : filtre admin par utilisateur.
    // --------------------------------------------------------
    const adminUtilisateur = await rechercherNotificationsAdmin(
      {
        ...PERIODE_TEST,
        utilisateurId: membreA._id.toString(),
      },
      { page: 1, limit: 10 },
    );

    tester(
      "Filtre admin par utilisateur",
      extraireListe(adminUtilisateur).length === 3 &&
        extraireListe(adminUtilisateur).every(
          (notification) =>
            notification.utilisateurId.toString() === membreA._id.toString(),
        ),
    );

    // --------------------------------------------------------
    // TEST 12 : recherche sans résultat.
    // --------------------------------------------------------
    const sansResultat = await getNotificationsMembre(
      membreA._id,
      {
        dateDebut: "2100-01-01",
        dateFin: "2100-12-31",
      },
      { page: 1, limit: 10 },
    );

    tester(
      "Consultation sans résultat",
      extraireListe(sansResultat).length === 0,
    );

    // --------------------------------------------------------
    // TEST 13 : refus d'un identifiant membre invalide.
    // --------------------------------------------------------
    await testerErreur("Refus d'un identifiant membre invalide", () =>
      getNotificationsMembre("123", {}, {}),
    );

    // --------------------------------------------------------
    // TEST 14 : refus d'un type invalide.
    // --------------------------------------------------------
    await testerErreur("Refus d'un type de notification invalide", () =>
      getNotificationsMembre(membreA._id, { type: "TYPE_INEXISTANT" }, {}),
    );

    // --------------------------------------------------------
    // TEST 15 : refus d'un état de lecture invalide.
    // --------------------------------------------------------
    await testerErreur("Refus d'un état de lecture invalide", () =>
      getNotificationsMembre(membreA._id, { lue: "oui" }, {}),
    );

    // --------------------------------------------------------
    // TEST 16 : refus d'une date invalide.
    // --------------------------------------------------------
    await testerErreur("Refus d'une date invalide", () =>
      getNotificationsMembre(membreA._id, { dateDebut: "2026-02-30" }, {}),
    );

    // --------------------------------------------------------
    // TEST 17 : refus d'une période incohérente.
    // --------------------------------------------------------
    await testerErreur("Refus d'une période incohérente", () =>
      getNotificationsMembre(
        membreA._id,
        {
          dateDebut: "2099-12-20",
          dateFin: "2099-12-01",
        },
        {},
      ),
    );

    // --------------------------------------------------------
    // TEST 18 : refus d'une page invalide.
    // --------------------------------------------------------
    await testerErreur("Refus d'une page invalide", () =>
      getNotificationsMembre(membreA._id, {}, { page: 0 }),
    );

    // --------------------------------------------------------
    // TEST 19 : refus d'une limite trop élevée.
    // --------------------------------------------------------
    await testerErreur("Refus d'une limite supérieure à 100", () =>
      rechercherNotificationsAdmin({}, { page: 1, limit: 101 }),
    );

    // --------------------------------------------------------
    // TEST 20 : refus d'un tri invalide.
    // --------------------------------------------------------
    await testerErreur("Refus d'un tri invalide", () =>
      rechercherNotificationsAdmin({}, { sort: "aleatoire" }),
    );

    // --------------------------------------------------------
    // TEST 21 : refus d'un identifiant admin invalide.
    // --------------------------------------------------------
    await testerErreur(
      "Refus d'un identifiant utilisateur admin invalide",
      () => rechercherNotificationsAdmin({ utilisateurId: "123" }, {}),
    );
  } catch (erreur) {
    console.error("\nErreur pendant les tests :", erreur.message);

    total++;
    echoues++;
  } finally {
    // Supprimer uniquement les notifications créées par ce test.
    if (
      notificationsCreees.length > 0 &&
      mongoose.connection.readyState === 1
    ) {
      try {
        await Notification.deleteMany({
          _id: { $in: notificationsCreees },
        });

        console.log("\nNotifications temporaires supprimées.");
      } catch (erreurNettoyage) {
        console.error(
          "Erreur pendant la suppression des notifications temporaires :",
          erreurNettoyage.message,
        );

        echoues++;
      }
    }

    console.log("\n==================================");
    console.log("RÉSUMÉ DES TESTS");
    console.log("==================================");
    console.log("Total :", total);
    console.log("Réussis :", reussis);
    console.log("Échoués :", echoues);

    if (echoues === 0 && total > 0) {
      console.log("\nTous les tests exécutés sont réussis !");
    } else {
      console.log("\nCertains tests ont échoué.");
    }

    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }

    console.log("Connexion MongoDB fermée.");

    if (echoues > 0) {
      process.exitCode = 1;
    }
  }
}

executerTests();
