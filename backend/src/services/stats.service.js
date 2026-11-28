/* =====================================================================
   src/services/stats.service.js

   Pagination des statistiques par zone et par catégorie.

   Les calculs existants sont conservés :
   - total des déclarations ;
   - déclarations PERDU ;
   - déclarations TROUVE ;
   - déclarations RESTITUEE.

   La pagination est réalisée directement dans MongoDB.
   ===================================================================== */

const Declaration = require("../models/Declaration");

const LIMITE_MAX = 100;

/**
 * Vérifie et normalise les paramètres de pagination.
 */
function normaliserPagination(options = {}) {
  const page = Number(options.page ?? 1);
  const limit = Number(options.limit ?? 10);

  if (!Number.isInteger(page) || page < 1) {
    throw new TypeError(
      "Le numéro de page doit être un entier supérieur ou égal à 1.",
    );
  }

  if (!Number.isInteger(limit) || limit < 1 || limit > LIMITE_MAX) {
    throw new TypeError(
      `La limite doit être comprise entre 1 et ${LIMITE_MAX}.`,
    );
  }

  return { page, limit };
}

/**
 * Calcule et pagine les statistiques par zone ou par catégorie.
 *
 * @param {string} champId - zoneId ou categorieId
 * @param {string} collection - zones ou categories
 * @param {object} options - page et limit
 */
async function getRepartitionPaginee(champId, collection, options = {}) {
  // Autoriser uniquement les deux répartitions prévues.
  const configurationsAutorisees = [
    { champId: "zoneId", collection: "zones" },
    { champId: "categorieId", collection: "categories" },
  ];

  const configurationValide = configurationsAutorisees.some(
    (configuration) =>
      configuration.champId === champId &&
      configuration.collection === collection,
  );

  if (!configurationValide) {
    throw new TypeError("Configuration de statistiques non autorisée.");
  }

  const { page, limit } = normaliserPagination(options);
  const skip = (page - 1) * limit;

  const resultat = await Declaration.aggregate([
    // Exclure les déclarations supprimées.
    {
      $match: {
        statut: { $ne: "SUPPRIMEE" },
      },
    },

    // Conserver les calculs statistiques existants.
    {
      $group: {
        _id: `$${champId}`,

        total: {
          $sum: 1,
        },

        perdus: {
          $sum: {
            $cond: [{ $eq: ["$type", "PERDU"] }, 1, 0],
          },
        },

        trouves: {
          $sum: {
            $cond: [{ $eq: ["$type", "TROUVE"] }, 1, 0],
          },
        },

        restituees: {
          $sum: {
            $cond: [{ $eq: ["$statut", "RESTITUEE"] }, 1, 0],
          },
        },
      },
    },

    // Récupérer le nom de la zone ou de la catégorie.
    {
      $lookup: {
        from: collection,
        localField: "_id",
        foreignField: "_id",
        as: "ref",
      },
    },

    {
      $unwind: {
        path: "$ref",
        preserveNullAndEmptyArrays: true,
      },
    },

    // Conserver la structure de résultat existante.
    {
      $project: {
        _id: 0,
        id: "$_id",
        nom: {
          $ifNull: ["$ref.nom", "(introuvable)"],
        },
        total: 1,
        perdus: 1,
        trouves: 1,
        restituees: 1,
      },
    },

    // Tri décroissant, avec un second critère stable.
    {
      $sort: {
        total: -1,
        id: 1,
      },
    },

    // Pagination et comptage des groupes.
    {
      $facet: {
        data: [{ $skip: skip }, { $limit: limit }],

        metadata: [{ $count: "total" }],
      },
    },
  ]);

  const data = resultat[0]?.data || [];
  const total = resultat[0]?.metadata[0]?.total || 0;

  return {
    data: data,

    pagination: {
      page: page,
      limit: limit,
      total: total,
      pages: Math.ceil(total / limit),
    },
  };
}

/**
 * Statistiques paginées par zone.
 */
async function getStatsParZone(options = {}) {
  return getRepartitionPaginee("zoneId", "zones", options);
}

/**
 * Statistiques paginées par catégorie.
 */
async function getStatsParCategorie(options = {}) {
  return getRepartitionPaginee("categorieId", "categories", options);
}

module.exports = {
  getStatsParZone,
  getStatsParCategorie,
};
