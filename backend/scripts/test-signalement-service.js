/* ============================================================
   TESTS : signalement.service.js
   Création, filtres, tri et pagination.
   Le signalement créé par le script est supprimé à la fin.
   ============================================================ */

require("dotenv").config();
const mongoose = require("mongoose");

const Signalement = require("../src/models/Signalement");
const Declaration = require("../src/models/Declaration");
const Utilisateur = require("../src/models/Utilisateur");

const {
  creerSignalement,
  searchSignalements,
} = require("../src/services/signalement.service");

const { MOTIF_SIGNALEMENT } = require("../src/constants/enums");

let signalementTest = null;
let declarationTest = null;
let membreTest = null;

let total = 0;
let reussis = 0;
let echoues = 0;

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

function extraireListe(resultat) {
  if (Array.isArray(resultat)) return resultat;
  if (!resultat || typeof resultat !== "object") return [];

  for (const valeur of Object.values(resultat)) {
    if (Array.isArray(valeur)) return valeur;
  }

  return [];
}

async function executerTests() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);

    console.log("Connexion MongoDB réussie !\n");
    console.log("==================================");
    console.log("TESTS : SERVICE SIGNALEMENT");
    console.log("==================================");

    // 1. Trouver un membre et une déclaration appartenant à un autre membre.
    const membres = await Utilisateur.find({ role: "MEMBRE" }).limit(30);

    for (const membre of membres) {
      const declaration = await Declaration.findOne({
        auteurId: { $ne: membre._id },
      });

      if (!declaration) continue;

      const dejaSignale = await Signalement.findOne({
        declarationId: declaration._id,
        membreId: membre._id,
      });

      if (!dejaSignale) {
        membreTest = membre;
        declarationTest = declaration;
        break;
      }
    }

    if (!membreTest || !declarationTest) {
      throw new Error(
        "Aucune combinaison membre/déclaration disponible pour les tests.",
      );
    }

    // 2. Création d'un signalement valide.
    signalementTest = await creerSignalement({
      declarationId: declarationTest._id,
      membreId: membreTest._id,
      motif: MOTIF_SIGNALEMENT[0],
      description: "Signalement de test automatique",
    });

    tester("Création d'un signalement", !!signalementTest?._id);

    // 3. Refus de signaler sa propre déclaration.
    const declarationPropre = await Declaration.findOne({
      auteurId: membreTest._id,
    });

    if (declarationPropre) {
      let refuse = false;

      try {
        await creerSignalement({
          declarationId: declarationPropre._id,
          membreId: membreTest._id,
          motif: MOTIF_SIGNALEMENT[0],
          description: "Test déclaration personnelle",
        });
      } catch (erreur) {
        refuse = erreur.statusCode === 403;
      }

      tester("Refus de signaler sa propre déclaration", refuse);
    } else {
      console.log("[IGNORÉ] Pas de déclaration personnelle pour ce membre.");
    }

    // 4. Refus d'un doublon.
    let doublonRefuse = false;

    try {
      await creerSignalement({
        declarationId: declarationTest._id,
        membreId: membreTest._id,
        motif: MOTIF_SIGNALEMENT[0],
        description: "Tentative de doublon",
      });
    } catch (erreur) {
      doublonRefuse = erreur.statusCode === 409;
    }

    tester("Refus d'un signalement en doublon", doublonRefuse);

    // 5. Consultation générale.
    const general = await searchSignalements(
      {},
      { page: 1, limit: 10, sort: "recent" },
    );

    tester(
      "Consultation générale des signalements",
      !!general && typeof general === "object",
    );

    // 6. Pagination.
    const pagination = await searchSignalements(
      {},
      { page: 1, limit: 2, sort: "recent" },
    );

    const listePagination = extraireListe(pagination);

    tester("Pagination : maximum 2 résultats", listePagination.length <= 2);

    // 7. Filtre par motif.
    const parMotif = await searchSignalements(
      { motif: MOTIF_SIGNALEMENT[0] },
      { page: 1, limit: 10 },
    );

    const listeMotif = extraireListe(parMotif);

    tester(
      "Filtre par motif",
      listeMotif.every((s) => s.motif === MOTIF_SIGNALEMENT[0]),
    );

    // 8. Filtre des signalements en attente.
    const enAttente = await searchSignalements(
      { statut: "EN_ATTENTE" },
      { page: 1, limit: 10 },
    );

    const listeAttente = extraireListe(enAttente);

    tester(
      "Filtre des signalements en attente",
      listeAttente.every((s) => s.dateTraitement == null),
    );

    // 9. Filtre des signalements traités.
    const traites = await searchSignalements(
      { statut: "TRAITE" },
      { page: 1, limit: 10 },
    );

    const listeTraites = extraireListe(traites);

    tester(
      "Filtre des signalements traités",
      listeTraites.every((s) => s.dateTraitement != null),
    );

    // 10. Filtre par décision, si des signalements traités existent.
    const decisions = [
      "NON_JUSTIFIE",
      "JUSTIFIE_MAINTENIR",
      "JUSTIFIE_MASQUER",
    ];

    const decisionExistante = await Signalement.findOne({
      decision: { $in: decisions },
    });

    if (decisionExistante) {
      const parDecision = await searchSignalements(
        { decision: decisionExistante.decision },
        { page: 1, limit: 10 },
      );

      const listeDecision = extraireListe(parDecision);

      tester(
        "Filtre par décision",
        listeDecision.every((s) => s.decision === decisionExistante.decision),
      );
    } else {
      console.log(
        "[IGNORÉ] Aucun signalement traité disponible pour tester la décision.",
      );
    }

    // 11. Filtre par période.
    const periode = await searchSignalements(
      {
        dateDebut: "2000-01-01",
        dateFin: "2099-12-31",
      },
      { page: 1, limit: 10 },
    );

    tester("Filtre par période", !!periode && typeof periode === "object");

    // 12. Tri récent et ancien.
    const recent = await searchSignalements(
      {},
      { page: 1, limit: 10, sort: "recent" },
    );

    const ancien = await searchSignalements(
      {},
      { page: 1, limit: 10, sort: "ancien" },
    );

    tester("Tri récent et ancien", !!recent && !!ancien);

    // 13. Recherche sans résultat avec un motif valide.
    // La période future garantit normalement l'absence de résultat.
    const sansResultat = await searchSignalements(
      {
        motif: MOTIF_SIGNALEMENT[0],
        dateDebut: "2099-01-01",
        dateFin: "2099-12-31",
      },
      { page: 1, limit: 10 },
    );

    tester("Recherche sans résultat", extraireListe(sansResultat).length === 0);

    // 14. Refus d'un motif invalide.
    let motifInvalideRefuse = false;

    try {
      await searchSignalements(
        { motif: "MOTIF_INEXISTANT" },
        { page: 1, limit: 10 },
      );
    } catch (erreur) {
      motifInvalideRefuse = true;
    }

    tester("Refus d'un motif invalide", motifInvalideRefuse);
  } catch (erreur) {
    console.error("\nErreur pendant les tests :", erreur.message);
    echoues++;
    total++;
  } finally {
    // Supprimer uniquement le signalement créé par ce script.
    if (signalementTest?._id) {
      await Signalement.deleteOne({
        _id: signalementTest._id,
      });
      console.log("\nSignalement de test supprimé.");
    }

    console.log("\n==================================");
    console.log("RÉSUMÉ DES TESTS");
    console.log("==================================");
    console.log("Total :", total);
    console.log("Réussis :", reussis);
    console.log("Échoués :", echoues);

    if (echoues === 0) {
      console.log("\nTous les tests exécutés sont réussis !");
    } else {
      console.log("\nCertains tests nécessitent une correction.");
    }

    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }

    console.log("Connexion MongoDB fermée.");
  }
}

executerTests();
