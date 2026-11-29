/* ============================================================
 * src/services/notification.service.js
 *
 * Consultation des notifications :
 * - Notifications du membre connecté
 * - Toutes les notifications pour l'administrateur
 * - Filtres, tri et pagination
 * ============================================================ */

const mongoose = require("mongoose");
const Notification = require("../models/Notification");
const AppError = require("../utils/AppError");
const { TYPE_NOTIFICATION } = require("../constants/enums");

// ------------------------------------------------------------
// Vérifier et convertir un identifiant MongoDB.
// Accepte une chaîne ou un ObjectId Mongoose.
// ------------------------------------------------------------
function verifierObjectId(valeur, nomChamp) {
  if (
    !valeur ||
    !mongoose.Types.ObjectId.isValid(valeur) ||
    (typeof valeur !== "string" && !(valeur instanceof mongoose.Types.ObjectId))
  ) {
    throw new AppError(
      400,
      "INVALID_ID",
      `${nomChamp} doit être un identifiant MongoDB valide.`,
    );
  }

  return valeur instanceof mongoose.Types.ObjectId
    ? valeur
    : new mongoose.Types.ObjectId(valeur);
}

// ------------------------------------------------------------
// Convertir une date YYYY-MM-DD et inclure toute la journée.
// ------------------------------------------------------------
function convertirDate(valeur, nomChamp, finJournee = false) {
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

  const date = finJournee
    ? new Date(annee, mois - 1, jour, 23, 59, 59, 999)
    : new Date(annee, mois - 1, jour, 0, 0, 0, 0);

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

// ------------------------------------------------------------
// Convertir le filtre lue en booléen.
// Accepte true, false, "true", "false".
// ------------------------------------------------------------
function convertirEtatLecture(valeur) {
  if (valeur === undefined || valeur === null || valeur === "") {
    return undefined;
  }

  if (valeur === true || valeur === "true") return true;
  if (valeur === false || valeur === "false") return false;

  throw new AppError(
    400,
    "INVALID_READ_STATUS",
    "Le filtre lue doit être true ou false.",
  );
}

// ------------------------------------------------------------
// Vérifier la pagination.
// ------------------------------------------------------------
function construirePagination(options = {}) {
  const page = Number(options.page ?? 1);
  const limit = Number(options.limit ?? 10);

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

  return {
    page,
    limit,
    skip: (page - 1) * limit,
  };
}

// ------------------------------------------------------------
// Construire le tri.
// ------------------------------------------------------------
function construireTri(sort = "recent") {
  const tris = {
    recent: { dateCreation: -1, _id: -1 },
    ancien: { dateCreation: 1, _id: 1 },
  };

  if (!Object.prototype.hasOwnProperty.call(tris, sort)) {
    throw new AppError(
      400,
      "INVALID_SORT",
      "Tri invalide. Valeurs acceptées : recent, ancien.",
    );
  }

  return tris[sort];
}

// ------------------------------------------------------------
// Construire les filtres communs.
// ------------------------------------------------------------
function construireFiltresNotifications(filtres = {}) {
  const query = {};

  // Filtre par état de lecture.
  const lue = convertirEtatLecture(filtres.lue);

  if (lue !== undefined) {
    query.lue = lue;
  }

  // Filtre par type.
  if (filtres.type !== undefined && filtres.type !== "") {
    if (!TYPE_NOTIFICATION.includes(filtres.type)) {
      throw new AppError(
        400,
        "INVALID_NOTIFICATION_TYPE",
        "Le type de notification est invalide.",
      );
    }

    query.type = filtres.type;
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

// ------------------------------------------------------------
// Exécuter la recherche et la pagination.
// ------------------------------------------------------------
async function executerRecherche(query, options = {}) {
  const { page, limit, skip } = construirePagination(options);
  const tri = construireTri(options.sort || "recent");

  const [notifications, total] = await Promise.all([
    Notification.find(query).sort(tri).skip(skip).limit(limit).lean(),

    Notification.countDocuments(query),
  ]);

  return {
    success: true,
    data: notifications,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  };
}

// ============================================================
// 1. NOTIFICATIONS DU MEMBRE CONNECTÉ
// ============================================================
// membreId doit provenir de req.user dans le contrôleur.
// Le membre ne peut pas choisir librement le destinataire.

async function getNotificationsMembre(membreId, filtres = {}, options = {}) {
  const id = verifierObjectId(membreId, "membreId");

  const query = construireFiltresNotifications(filtres);

  // Sécurité : le membre consulte uniquement ses notifications.
  query.utilisateurId = id;

  return executerRecherche(query, options);
}

// ============================================================
// 2. TOUTES LES NOTIFICATIONS POUR L'ADMINISTRATEUR
// ============================================================
// L'accès administrateur doit être protégé dans les routes
// et contrôleurs par le middleware de rôle.

async function rechercherNotificationsAdmin(filtres = {}, options = {}) {
  const query = construireFiltresNotifications(filtres);

  // Filtre facultatif par utilisateur.
  if (filtres.utilisateurId) {
    query.utilisateurId = verifierObjectId(
      filtres.utilisateurId,
      "utilisateurId",
    );
  }

  return executerRecherche(query, options);
}

// ============================================================
// 3. COMPTER LES NOTIFICATIONS NON LUES D'UN MEMBRE
// ============================================================
async function compterNotificationsNonLues(membreId) {
  const id = verifierObjectId(membreId, "membreId");
  return Notification.countDocuments({ utilisateurId: id, lue: false });
}

// ============================================================
// 4. MARQUER UNE NOTIFICATION COMME LUE
// Seul le destinataire peut le faire : le propriétaire fait partie du filtre.
// ============================================================
async function marquerCommeLue(notificationId, membreId) {
  const idNotification = verifierObjectId(notificationId, "notificationId");
  const idMembre = verifierObjectId(membreId, "membreId");

  // Mise à jour atomique : modifie seulement si elle est à lui ET non lue
  const modifiee = await Notification.findOneAndUpdate(
    { _id: idNotification, utilisateurId: idMembre, lue: false },
    { $set: { lue: true, dateLecture: new Date() } },
    { new: true },
  ).lean();

  if (modifiee) {
    return modifiee;
  }

  // Pas modifiée : soit déjà lue, soit inexistante, soit à quelqu'un d'autre
  const existante = await Notification.findOne({
    _id: idNotification,
    utilisateurId: idMembre,
  }).lean();

  if (!existante) {
    // 404 aussi pour la notification d'un autre : on ne révèle pas qu'elle existe
    throw new AppError(
      404,
      "NOTIFICATION_NOT_FOUND",
      "Notification introuvable.",
    );
  }

  return existante; // déjà lue : l'opération est répétable sans erreur
}

// ============================================================
// 5. MARQUER TOUTES LES NOTIFICATIONS D'UN MEMBRE COMME LUES
// ============================================================
async function marquerToutesCommeLues(membreId) {
  const id = verifierObjectId(membreId, "membreId");

  const resultat = await Notification.updateMany(
    { utilisateurId: id, lue: false },
    { $set: { lue: true, dateLecture: new Date() } },
  );

  return { modifiees: resultat.modifiedCount };
}

module.exports = {
  getNotificationsMembre,
  rechercherNotificationsAdmin,
  compterNotificationsNonLues,
  marquerCommeLue,
  marquerToutesCommeLues,
  construireFiltresNotifications,
  construirePagination,
  construireTri,
};
