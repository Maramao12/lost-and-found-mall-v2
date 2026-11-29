/* =====================================================================
   src/services/signalement.service.js

   Gestion métier des signalements :
   - Création d'un signalement par un membre
   - Consultation administrative
   - Filtres par état, motif, décision et période
   - Tri et pagination

   IMPORTANT :
   Le statut est déterminé par dateTraitement :
   - null       : EN_ATTENTE
   - renseignée : TRAITE
   ===================================================================== */

const mongoose = require("mongoose");
const Signalement = require("../models/Signalement");
const Declaration = require("../models/Declaration");
const Correspondance = require("../models/Correspondance");
const Notification = require("../models/Notification");
const Utilisateur = require("../models/Utilisateur");
const AppError = require("../utils/AppError");
const { MOTIF_SIGNALEMENT } = require("../constants/enums");

// Les décisions autorisées sont celles du modèle Signalement.
const DECISIONS_AUTORISEES = [
  "NON_JUSTIFIE",
  "JUSTIFIE_MAINTENIR",
  "JUSTIFIE_MASQUER",
];

// ---------------------------------------------------------------------
// 1. Vérifier et convertir un identifiant MongoDB
// ---------------------------------------------------------------------

function convertirObjectId(valeur, nomChamp) {
  if (!valeur || !mongoose.Types.ObjectId.isValid(valeur)) {
    throw new AppError(
      400,
      "INVALID_ID",
      `${nomChamp} doit être un identifiant MongoDB valide.`,
    );
  }

  return new mongoose.Types.ObjectId(valeur);
}

// ---------------------------------------------------------------------
// 2. Vérifier et convertir une date YYYY-MM-DD
// ---------------------------------------------------------------------

function convertirDate(valeur, nomChamp, finDeJournee = false) {
  if (valeur === undefined || valeur === null || valeur === "") {
    return null;
  }

  if (typeof valeur !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valeur)) {
    throw new AppError(
      400,
      "INVALID_DATE",
      `${nomChamp} doit respecter le format YYYY-MM-DD.`,
    );
  }

  const [annee, mois, jour] = valeur.split("-").map(Number);

  const date = finDeJournee
    ? new Date(annee, mois - 1, jour, 23, 59, 59, 999)
    : new Date(annee, mois - 1, jour, 0, 0, 0, 0);

  // Vérifier que la date existe réellement.
  if (
    date.getFullYear() !== annee ||
    date.getMonth() !== mois - 1 ||
    date.getDate() !== jour
  ) {
    throw new AppError(
      400,
      "INVALID_DATE",
      `${nomChamp} n'est pas une date valide.`,
    );
  }

  return date;
}

// ---------------------------------------------------------------------
// 3. Créer un signalement
// ---------------------------------------------------------------------

async function creerSignalement({
  declarationId,
  motif,
  description,
  membreId,
}) {
  // Vérifier les identifiants.
  const declarationObjectId = convertirObjectId(declarationId, "declarationId");

  const membreObjectId = convertirObjectId(membreId, "membreId");

  // Vérifier le motif.
  if (!MOTIF_SIGNALEMENT.includes(motif)) {
    throw new AppError(
      400,
      "INVALID_REPORT_REASON",
      "Le motif du signalement est invalide.",
    );
  }

  // Vérifier que la déclaration existe.
  const declaration = await Declaration.findById(declarationObjectId);

  // Introuvable, supprimée ou masquée : même réponse pour ne rien révéler
  if (
    !declaration ||
    declaration.statut === "SUPPRIMEE" ||
    (declaration.moderation && declaration.moderation.estMasquee === true)
  ) {
    throw new AppError(
      404,
      "DECLARATION_NOT_FOUND",
      "La déclaration signalée est introuvable.",
    );
  }

  // Empêcher un membre de signaler sa propre déclaration.
  if (
    declaration.auteurId &&
    declaration.auteurId.toString() === membreObjectId.toString()
  ) {
    throw new AppError(
      403,
      "OWN_DECLARATION_REPORT",
      "Vous ne pouvez pas signaler votre propre déclaration.",
    );
  }
  // Règle anti-fraude : un membre ne voit que ses propres déclarations.
  // Il ne peut donc signaler que celles liées à l'une de ses correspondances.
  const mesDeclarationsIds = await Declaration.distinct("_id", {
    auteurId: membreObjectId,
  });

  const lien = await Correspondance.exists({
    $or: [
      {
        declarationPerdueId: declarationObjectId,
        declarationTrouveeId: { $in: mesDeclarationsIds },
      },
      {
        declarationTrouveeId: declarationObjectId,
        declarationPerdueId: { $in: mesDeclarationsIds },
      },
    ],
  });

  if (!lien) {
    throw new AppError(
      404,
      "DECLARATION_NOT_FOUND",
      "La déclaration signalée est introuvable.",
    );
  }

  // Vérifier si le membre a déjà signalé cette déclaration.
  const signalementExistant = await Signalement.findOne({
    declarationId: declarationObjectId,
    membreId: membreObjectId,
  });

  if (signalementExistant) {
    throw new AppError(
      409,
      "REPORT_ALREADY_EXISTS",
      "Vous avez déjà signalé cette déclaration.",
    );
  }

  try {
    const nouveauSignalement = await Signalement.create({
      declarationId: declarationObjectId,
      membreId: membreObjectId,
      motif,
      description,
    });

    // Prévenir les administrateurs actifs.
    // Une notification qui échoue ne doit pas annuler le signalement.
    try {
      const admins = await Utilisateur.find({
        role: "ADMIN",
        actif: true,
      }).select("_id");

      if (admins.length > 0) {
        await Notification.insertMany(
          admins.map(function (admin) {
            return {
              utilisateurId: admin._id,
              titre: "Nouveau signalement",
              message:
                'La déclaration "' +
                declaration.titre +
                '" a été signalée. Motif : ' +
                motif +
                ".",
              type: "NOUVEAU_SIGNALEMENT",
            };
          }),
        );
      }
    } catch (e) {
      console.error("Notification des admins non créée :", e.message);
    }

    return nouveauSignalement;
  } catch (erreur) {
    // Protection supplémentaire si un index unique existe.
    if (erreur.code === 11000) {
      throw new AppError(
        409,
        "REPORT_ALREADY_EXISTS",
        "Vous avez déjà signalé cette déclaration.",
      );
    }

    throw erreur;
  }
}

// ---------------------------------------------------------------------
// 4. Construire les filtres des signalements
// ---------------------------------------------------------------------

function construireFiltresSignalements(filtres = {}) {
  const query = {};

  // Filtre par état : le modèle utilise dateTraitement,
  // et non un champ statut.
  if (filtres.statut) {
    if (!["EN_ATTENTE", "TRAITE"].includes(filtres.statut)) {
      throw new AppError(
        400,
        "INVALID_REPORT_STATUS",
        "Le statut doit être EN_ATTENTE ou TRAITE.",
      );
    }

    query.dateTraitement =
      filtres.statut === "EN_ATTENTE" ? null : { $ne: null };
  }

  // Filtre par motif.
  if (filtres.motif) {
    if (!MOTIF_SIGNALEMENT.includes(filtres.motif)) {
      throw new AppError(
        400,
        "INVALID_REPORT_REASON",
        "Le motif du signalement est invalide.",
      );
    }

    query.motif = filtres.motif;
  }

  // Filtre par décision.
  if (filtres.decision) {
    if (!DECISIONS_AUTORISEES.includes(filtres.decision)) {
      throw new AppError(
        400,
        "INVALID_REPORT_DECISION",
        "La décision du signalement est invalide.",
      );
    }

    query.decision = filtres.decision;
  }

  // Filtre par période de création.
  const dateDebut = convertirDate(filtres.dateDebut, "dateDebut");

  const dateFin = convertirDate(filtres.dateFin, "dateFin", true);

  if (dateDebut && dateFin && dateDebut > dateFin) {
    throw new AppError(
      400,
      "INVALID_DATE_RANGE",
      "La date de début doit être antérieure ou égale à la date de fin.",
    );
  }

  if (dateDebut || dateFin) {
    query.dateCreation = {};

    if (dateDebut) {
      query.dateCreation.$gte = dateDebut;
    }

    if (dateFin) {
      query.dateCreation.$lte = dateFin;
    }
  }

  return query;
}

// ---------------------------------------------------------------------
// 5. Construire le tri
// ---------------------------------------------------------------------

function construireTriSignalements(sort = "recent") {
  const tris = {
    recent: {
      dateCreation: -1,
      _id: -1,
    },

    ancien: {
      dateCreation: 1,
      _id: 1,
    },
  };

  if (!tris[sort]) {
    throw new AppError(
      400,
      "INVALID_SORT",
      "Tri invalide. Valeurs acceptées : recent, ancien.",
    );
  }

  return tris[sort];
}

// ---------------------------------------------------------------------
// 6. Consulter les signalements avec filtres et pagination
// Fonction destinée à la consultation administrative.
// ---------------------------------------------------------------------

async function searchSignalements(filtres = {}, options = {}) {
  const page = Number(options.page ?? 1);
  const limit = Number(options.limit ?? 10);

  // Vérifier la pagination.
  if (!Number.isInteger(page) || page < 1) {
    throw new AppError(
      400,
      "INVALID_PAGE",
      "La page doit être un entier supérieur ou égal à 1.",
    );
  }

  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new AppError(
      400,
      "INVALID_LIMIT",
      "La limite doit être comprise entre 1 et 100.",
    );
  }

  const skip = (page - 1) * limit;

  const query = construireFiltresSignalements(filtres);
  const tri = construireTriSignalements(options.sort || "recent");

  // Récupérer les résultats et le nombre total en parallèle.
  const [signalements, total] = await Promise.all([
    Signalement.find(query).sort(tri).skip(skip).limit(limit).lean(),

    Signalement.countDocuments(query),
  ]);

  return {
    success: true,
    data: signalements,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  };
}

// ---------------------------------------------------------------------
// 7. Exportation
// ---------------------------------------------------------------------

module.exports = {
  creerSignalement,
  searchSignalements,
  construireFiltresSignalements,
  construireTriSignalements,
};
