/* =====================================================================
   src/controllers/declarationController.js
   ---------------------------------------------------------------------
   Cycle de vie des déclarations (binôme 1).

   RÈGLES MÉTIER (à justifier à la soutenance)
   -------------------------------------------
   Création       : tout utilisateur connecté. auteurId = utilisateur du
                    jeton, statut = PUBLIEE (jamais choisis par le client).
                    dateEvenement (date de perte / de découverte) est
                    obligatoire et ne peut pas être dans le futur.
   Consultation   : un MEMBRE ne consulte que SES déclarations (règle
                    anti-fraude, validée avec l'enseignant : personne ne
                    peut lire la déclaration d'un autre pour la revendiquer).
                    Un ADMIN consulte tout, y compris les déclarations
                    masquées ou supprimées. Seuls nom/prénom de l'auteur
                    sont exposés (jamais email ni téléphone).
   Déclaration    : pour ne pas révéler l'existence d'une déclaration
   d'autrui         d'autrui, un membre reçoit 404 (et non 403) sur TOUTES
                    les routes (consultation, modification, statut,
                    suppression). Seul l'admin qui tente de modifier une
                    déclaration reçoit 403 : il la voit, mais la
                    modification est réservée à l'auteur.
   Modification   : AUTEUR SEULEMENT (l'admin modère par suppression ou
                    masquage).
                    - PUBLIEE   : titre, description, dateEvenement, photo,
                                  catégorie, zone
                    - EN_COURS  : description et photo seulement (une
                                  correspondance est en cours, on ne change
                                  plus ce qui sert au matching : titre,
                                  date, catégorie, zone)
                    - RESTITUEE / SUPPRIMEE : plus modifiable
                    - MASQUÉE par l'administration : plus modifiable par
                      l'auteur (409), pour qu'il ne contourne pas la
                      modération en retouchant le contenu.
                    Le type (PERDU/TROUVE) n'est jamais modifiable.
   Suppression    : auteur ou admin, LOGIQUE (statut SUPPRIMEE).
                    Refusée si EN_COURS (remise en cours) ou RESTITUEE
                    (historique à conserver). Admin : motif obligatoire.
                    Les correspondances ouvertes liées sont annulées.
   Changement de  : auteur ou admin. Transitions permises :
   statut           PUBLIEE  -> EN_COURS | RESTITUEE
                    EN_COURS -> PUBLIEE  | RESTITUEE
                    RESTITUEE et SUPPRIMEE sont des états finaux.
                    Sur une déclaration masquée, seul l'admin peut changer
                    le statut.
   Notifications  : l'auteur est notifié quand un ADMIN change le statut
                    de sa déclaration ou la supprime (avec le motif).
                    Jamais de notification pour sa propre action. Une
                    notification en échec ne fait pas échouer l'action.
   Compte         : la désactivation d'un compte ne touche pas ses
   désactivé        déclarations (elles gardent l'historique et les
                    correspondances).
   ===================================================================== */

const Declaration = require("../models/Declaration");
const Categorie = require("../models/Categorie");
const Zone = require("../models/Zone");
const AppError = require("../utils/AppError");
const Notification = require("../models/Notification");
const {
  annulerCorrespondancesOuvertes,
} = require("./correspondance.controller");

// ---------------------------------------------------------------------
// Outils internes
// ---------------------------------------------------------------------

const TRANSITIONS = {
  PUBLIEE: ["EN_COURS", "RESTITUEE"],
  EN_COURS: ["PUBLIEE", "RESTITUEE"],
  RESTITUEE: [],
  SUPPRIMEE: [],
};

// Champs modifiables selon le statut courant
const CHAMPS_MODIFIABLES = {
  PUBLIEE: [
    "titre",
    "description",
    "dateEvenement",
    "photoUrl",
    "categorieId",
    "zoneId",
  ],
  EN_COURS: ["description", "photoUrl"],
};

function estAuteur(declaration, utilisateur) {
  return String(declaration.auteurId) === String(utilisateur._id);
}

function estAdmin(utilisateur) {
  return utilisateur.role === "ADMIN";
}

// Déclaration masquée par l'administration (champ ajouté par le binôme 4)
function estMasquee(declaration) {
  return !!(
    declaration.moderation && declaration.moderation.estMasquee === true
  );
}

function introuvable() {
  return new AppError(404, "DECLARATION_NOT_FOUND", "Déclaration introuvable");
}

async function chargerDeclaration(id) {
  const declaration = await Declaration.findById(id);
  if (!declaration) throw introuvable();
  return declaration;
}

async function verifierCategorieEtZone(categorieId, zoneId) {
  if (
    categorieId !== undefined &&
    !(await Categorie.exists({ _id: categorieId }))
  ) {
    throw new AppError(404, "CATEGORY_NOT_FOUND", "Catégorie introuvable");
  }
  if (zoneId !== undefined && !(await Zone.exists({ _id: zoneId }))) {
    throw new AppError(404, "ZONE_NOT_FOUND", "Zone introuvable");
  }
}

// ---------------------------------------------------------------------
// POST /api/declarations
// ---------------------------------------------------------------------
async function create(req, res) {
  const {
    type,
    titre,
    description,
    dateEvenement,
    categorieId,
    zoneId,
    photoUrl,
  } = req.body;

  await verifierCategorieEtZone(categorieId, zoneId);

  const declaration = await Declaration.create({
    type: type,
    titre: titre,
    description: description,
    dateEvenement: dateEvenement, // déjà converti en Date par Zod
    categorieId: categorieId,
    zoneId: zoneId,
    photoUrl: photoUrl || undefined,
    auteurId: req.user._id, // décidé par le serveur
    statut: "PUBLIEE", // décidé par le serveur
  });

  res.status(201).json({ success: true, data: { declaration: declaration } });
}

// ---------------------------------------------------------------------
// GET /api/declarations/me?page=&limit=&statut=&type=
// "Mes déclarations" (hors supprimées), paginées
// ---------------------------------------------------------------------

async function listMine(req, res) {
  const { page, limit, statut, type } = req.query;

  // Toujours exclure les déclarations supprimées.
  const filtre = {
    auteurId: req.user._id,
    statut: { $ne: "SUPPRIMEE" },
  };

  if (statut) {
    // Protection supplémentaire, même si Zod refuse déjà SUPPRIMEE.
    if (statut === "SUPPRIMEE") {
      throw new AppError(
        400,
        "INVALID_STATUS",
        "Les déclarations supprimées ne sont pas accessibles dans cet historique.",
      );
    }

    filtre.statut = {
      $eq: statut,
      $ne: "SUPPRIMEE",
    };
  }

  if (type) {
    filtre.type = type;
  }

  const [declarations, total] = await Promise.all([
    Declaration.find(filtre)
      .sort({ dateCreation: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate("categorieId", "nom")
      .populate("zoneId", "nom emplacement"),

    Declaration.countDocuments(filtre),
  ]);

  res.json({
    success: true,
    data: declarations,
    pagination: {
      page,
      limit,
      total,
      pages: Math.max(1, Math.ceil(total / limit)),
    },
  });
}

// ---------------------------------------------------------------------
// GET /api/declarations/:id
// ---------------------------------------------------------------------
async function getOne(req, res) {
  const declaration = await Declaration.findById(req.params.id)
    .populate("categorieId", "nom")
    .populate("zoneId", "nom emplacement")
    .populate("auteurId", "nom prenom"); // PAS d'email ni de téléphone

  if (!declaration) throw introuvable();

  // Règle anti-fraude : un membre ne consulte QUE ses propres déclarations.
  // L'administrateur consulte tout (y compris masquées et supprimées).
  // 404 (et non 403) : on ne révèle même pas l'existence de la déclaration.
  const auteurId = declaration.auteurId && declaration.auteurId._id;
  const proprietaire = String(auteurId) === String(req.user._id);
  if (!proprietaire && !estAdmin(req.user)) {
    throw introuvable();
  }
  // Une déclaration masquée est invisible pour les autres membres.
  // Son auteur conserve l'accès à sa propre déclaration.
  // L'administrateur conserve toujours l'accès pour pouvoir la restaurer.
  if (declaration.moderation?.estMasquee === true) {
    const auteurId = declaration.auteurId && declaration.auteurId._id;
    const proprietaire = String(auteurId) === String(req.user._id);

    if (!proprietaire && !estAdmin(req.user)) {
      throw new AppError(
        404,
        "DECLARATION_NOT_FOUND",
        "Déclaration introuvable",
      );
    }
  }

  res.json({ success: true, data: { declaration: declaration } });
}

// ---------------------------------------------------------------------
// PATCH /api/declarations/:id
// ---------------------------------------------------------------------
async function update(req, res) {
  const declaration = await chargerDeclaration(req.params.id);
  if (declaration.moderation?.estMasquee === true) {
    throw new AppError(
      403,
      "DECLARATION_MASKED",
      "Cette déclaration est masquée et ne peut pas être modifiée.",
    );
  }

  // Une déclaration supprimée est introuvable pour tout le monde.
  if (declaration.statut === "SUPPRIMEE") {
    throw introuvable();
  }

  // Pas l'auteur : un membre reçoit 404 (on ne révèle pas l'existence),
  // un admin reçoit 403 (il la voit, mais seul l'auteur peut la modifier).
  if (!estAuteur(declaration, req.user)) {
    if (estAdmin(req.user)) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Seul l'auteur peut modifier cette déclaration",
      );
    }
    throw introuvable();
  }

  // Masquée par l'administration : l'auteur ne peut plus la retoucher.
  if (estMasquee(declaration)) {
    throw new AppError(
      409,
      "DECLARATION_HIDDEN",
      "Déclaration masquée par l'administration : modification impossible",
    );
  }

  const autorises = CHAMPS_MODIFIABLES[declaration.statut];
  if (!autorises) {
    throw new AppError(
      409,
      "DECLARATION_LOCKED",
      "Une déclaration " + declaration.statut + " ne peut plus être modifiée",
    );
  }

  const refuses = Object.keys(req.body).filter(function (c) {
    return autorises.indexOf(c) === -1;
  });
  if (refuses.length > 0) {
    throw new AppError(
      409,
      "FIELD_LOCKED",
      "Champs non modifiables quand la déclaration est " +
        declaration.statut +
        " : " +
        refuses.join(", "),
      { champsRefuses: refuses, champsAutorises: autorises },
    );
  }

  await verifierCategorieEtZone(req.body.categorieId, req.body.zoneId);

  const { titre, description, dateEvenement, photoUrl, categorieId, zoneId } =
    req.body;
  if (titre !== undefined) declaration.titre = titre;
  if (description !== undefined) declaration.description = description;
  if (dateEvenement !== undefined) declaration.dateEvenement = dateEvenement;
  if (photoUrl !== undefined) declaration.photoUrl = photoUrl || undefined; // "" efface la photo
  if (categorieId !== undefined) declaration.categorieId = categorieId;
  if (zoneId !== undefined) declaration.zoneId = zoneId;
  declaration.dateModification = new Date();

  await declaration.save();
  res.json({ success: true, data: { declaration: declaration } });
}

// ---------------------------------------------------------------------
// PATCH /api/declarations/:id/statut   body : { statut }
// ---------------------------------------------------------------------
async function changeStatus(req, res) {
  const declaration = await chargerDeclaration(req.params.id);

  if (declaration.statut === "SUPPRIMEE") {
    throw introuvable();
  }
  // Ni auteur ni admin : 404 (on ne révèle pas l'existence de la déclaration)
  if (!estAuteur(declaration, req.user) && !estAdmin(req.user)) {
    throw introuvable();
  }

  // Masquée : seul l'admin peut encore agir sur le statut.
  if (estMasquee(declaration) && !estAdmin(req.user)) {
    throw new AppError(
      409,
      "DECLARATION_HIDDEN",
      "Déclaration masquée par l'administration : changement de statut impossible",
    );
  }

  const nouveau = req.body.statut;
  const permis = TRANSITIONS[declaration.statut];

  if (nouveau === declaration.statut) {
    throw new AppError(
      409,
      "SAME_STATUS",
      "La déclaration a déjà le statut " + nouveau,
    );
  }
  if (permis.indexOf(nouveau) === -1) {
    throw new AppError(
      409,
      "INVALID_TRANSITION",
      "Transition interdite : " + declaration.statut + " -> " + nouveau,
      { statutActuel: declaration.statut, transitionsPermises: permis },
    );
  }

  declaration.statut = nouveau;
  declaration.dateModification = new Date();
  await declaration.save();

  // Notification : seulement si c'est un admin (jamais l'auteur de l'action)
  if (!estAuteur(declaration, req.user)) {
    try {
      await Notification.create({
        utilisateurId: declaration.auteurId,
        titre:
          nouveau === "RESTITUEE"
            ? "Objet restitué"
            : "Statut de votre déclaration modifié",
        message:
          'Le statut de votre déclaration "' +
          declaration.titre +
          '" est passé à ' +
          nouveau +
          " (modifié par l'administration).",
        type: nouveau === "RESTITUEE" ? "OBJET_RESTITUE" : "STATUT_MODIFIE",
      });
    } catch (e) {
      // Une notification ratée ne doit pas faire échouer l'action principale
      console.error("Notification non créée :", e.message);
    }
  }

  // TODO (binôme 3) : mise à jour des correspondances liées.
  res.json({ success: true, data: { declaration: declaration } });
}

// ---------------------------------------------------------------------
// DELETE /api/declarations/:id   body (facultatif) : { motif }
// Suppression LOGIQUE : statut SUPPRIMEE
// ---------------------------------------------------------------------
async function remove(req, res) {
  const declaration = await chargerDeclaration(req.params.id);

  if (declaration.statut === "SUPPRIMEE") {
    throw introuvable();
  }

  const auteur = estAuteur(declaration, req.user);
  // Ni auteur ni admin : 404 (on ne révèle pas l'existence de la déclaration)
  if (!auteur && !estAdmin(req.user)) {
    throw introuvable();
  }

  // Un admin qui supprime la déclaration d'un autre doit justifier (diagramme de séquence)
  if (!auteur && !req.body.motif) {
    throw new AppError(
      400,
      "REASON_REQUIRED",
      "Motif de suppression obligatoire (10 caractères minimum)",
    );
  }

  if (declaration.statut === "EN_COURS") {
    throw new AppError(
      409,
      "DECLARATION_IN_PROGRESS",
      "Suppression impossible : remise en cours",
    );
  }
  if (declaration.statut === "RESTITUEE") {
    throw new AppError(
      409,
      "DECLARATION_RESTITUTED",
      "Suppression impossible : objet déjà restitué (historique conservé)",
    );
  }

  declaration.statut = "SUPPRIMEE";
  declaration.dateModification = new Date();
  await declaration.save();

  // Notification : seulement si c'est un admin qui supprime
  if (!auteur) {
    try {
      await Notification.create({
        utilisateurId: declaration.auteurId,
        titre: "Déclaration supprimée par l'administration",
        message:
          'Votre déclaration "' +
          declaration.titre +
          '" a été supprimée. Motif : ' +
          req.body.motif,
        type: "STATUT_MODIFIE",
      });
    } catch (e) {
      // Une notification ratée ne doit pas faire échouer l'action principale
      console.error("Notification non créée :", e.message);
    }
  }

  // Annule les correspondances encore ouvertes (PROPOSEE / A_VERIFIER) liées à
  // cette déclaration et prévient l'auteur de l'autre déclaration.
  try {
    await annulerCorrespondancesOuvertes({
      declarationIds: [declaration._id],
      motif: "Déclaration supprimée",
    });
  } catch (e) {
    console.error("Correspondances non annulées :", e.message);
  }

  res.json({
    success: true,
    data: { message: "Déclaration supprimée", declaration: declaration },
  });
}

module.exports = {
  create,
  listMine,
  getOne,
  update,
  changeStatus,
  remove,
};
