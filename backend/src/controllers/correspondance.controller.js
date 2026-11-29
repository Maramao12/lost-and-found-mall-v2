/* =====================================================================
   Vérification et décision sur une correspondance :
   preuve -> question/réponse -> accepter / refuser -> restitution
   ===================================================================== */

const Correspondance = require("../models/Correspondance");
const Declaration = require("../models/Declaration");
const Utilisateur = require("../models/Utilisateur");
const Notification = require("../models/Notification");

// ---------------------------------------------------------------------
// Fonctions utilitaires
// ---------------------------------------------------------------------
function chargerCorrespondance(id) {
  return Correspondance.findById(id)
    .populate("declarationPerdueId", CHAMPS_DECLARATION + " moderation")
    .populate("declarationTrouveeId", CHAMPS_DECLARATION + " moderation");
}

function estCloturee(corr) {
  return corr.statut === "ACCEPTEE" || corr.statut === "REFUSEE";
}

function estProprietaire(corr, user) {
  const auteurId =
    corr.declarationPerdueId?.auteurId?._id ||
    corr.declarationPerdueId?.auteurId;
  return String(auteurId) === String(user._id);
}

function estTrouveur(corr, user) {
  const auteurId =
    corr.declarationTrouveeId?.auteurId?._id ||
    corr.declarationTrouveeId?.auteurId;
  return String(auteurId) === String(user._id);
}

function estAdmin(user) {
  return user && user.role === "ADMIN";
}

// Vrai si l'utilisateur est le propriétaire OU la personne qui a trouvé
function estParticipant(corr, user) {
  return estProprietaire(corr, user) || estTrouveur(corr, user);
}

// ---------------------------------------------------------------------
// RÈGLE ANTI-FRAUDE : un membre ne doit pas pouvoir lire la déclaration
// de l'autre personne avant l'acceptation (sinon il pourrait recopier la
// description ou la photo comme « preuve »).
// Avant ACCEPTEE, l'autre déclaration ne montre que : type, catégorie, zone.
// Le score reste visible (analyseId).
// ---------------------------------------------------------------------
const CHAMPS_DECLARATION =
  "type titre description photoUrl statut dateEvenement auteurId categorieId zoneId";

// Charge les 2 déclarations avec le nom de leur catégorie et de leur zone
function populerDeclarations(requete) {
  const sousPopulate = [
    { path: "categorieId", select: "nom" },
    { path: "zoneId", select: "nom" },
  ];
  return requete
    .populate({
      path: "declarationPerdueId",
      select: CHAMPS_DECLARATION,
      populate: sousPopulate,
    })
    .populate({
      path: "declarationTrouveeId",
      select: CHAMPS_DECLARATION,
      populate: sousPopulate,
    });
}

// Version complète ou réduite d'une déclaration
function vueDeclaration(declaration, complete) {
  if (!declaration) return null;
  const obj = declaration.toObject ? declaration.toObject() : { ...declaration };
  delete obj.moderation;
  if (complete) return obj;
  return {
    _id: obj._id,
    type: obj.type,
    categorieId: obj.categorieId,
    zoneId: obj.zoneId,
  };
}

// Ce qu'un utilisateur a le droit de voir d'une correspondance :
// - sa propre déclaration : en entier
// - l'autre déclaration : en entier seulement si ACCEPTEE (ou si admin)
function vueCorrespondancePourMembre(corr, user) {
  const obj = corr.toObject();
  const voirTout = estAdmin(user) || corr.statut === "ACCEPTEE";

  obj.declarationPerdueId = vueDeclaration(
    corr.declarationPerdueId,
    voirTout || estProprietaire(corr, user),
  );
  obj.declarationTrouveeId = vueDeclaration(
    corr.declarationTrouveeId,
    voirTout || estTrouveur(corr, user),
  );
  return obj;
}

// Vrai si l'une des 2 déclarations a été masquée par l'administration
function declarationMasquee(corr) {
  return (
    corr.declarationPerdueId?.moderation?.estMasquee === true ||
    corr.declarationTrouveeId?.moderation?.estMasquee === true
  );
}

// ---------------------------------------------------------------------
// Annule les correspondances encore ouvertes (PROPOSEE / A_VERIFIER)
// liées à une ou plusieurs déclarations, et prévient l'autre personne.
//  - declarationIds : déclarations concernées
//  - exclureId      : correspondance à ne pas annuler (celle acceptée)
//  - motif          : raison enregistrée dans motifRefus
// Retourne le nombre de correspondances annulées.
// ---------------------------------------------------------------------
async function annulerCorrespondancesOuvertes({ declarationIds, exclureId, motif }) {
  const ids = declarationIds.map(String);

  const filtre = {
    statut: { $in: ["PROPOSEE", "A_VERIFIER"] },
    $or: [
      { declarationPerdueId: { $in: declarationIds } },
      { declarationTrouveeId: { $in: declarationIds } },
    ],
  };
  if (exclureId) filtre._id = { $ne: exclureId };

  const aAnnuler = await Correspondance.find(filtre)
    .populate("declarationPerdueId", "titre auteurId")
    .populate("declarationTrouveeId", "titre auteurId");

  if (aAnnuler.length === 0) return 0;

  await Correspondance.updateMany(
    { _id: { $in: aAnnuler.map((c) => c._id) } },
    { $set: { statut: "REFUSEE", motifRefus: motif, dateMiseAJour: new Date() } },
  );

  // On prévient l'auteur de l'AUTRE déclaration (celle qui n'est pas concernée)
  const notifications = [];
  for (const c of aAnnuler) {
    const perdue = c.declarationPerdueId;
    const trouvee = c.declarationTrouveeId;
    const autre = perdue && ids.includes(String(perdue._id)) ? trouvee : perdue;
    if (!autre || !autre.auteurId) continue;

    notifications.push({
      utilisateurId: autre.auteurId,
      titre: "Correspondance annulée",
      message: `Une correspondance liée à votre déclaration a été annulée. Motif : ${motif}`,
      type: "CORRESPONDANCE_REFUSEE",
    });
  }
  if (notifications.length > 0) {
    await Notification.insertMany(notifications);
  }

  return aAnnuler.length;
}

// ---------------------------------------------------------------------
// Met à jour les correspondances quand l'auteur (ou l'admin) change le
// statut d'une déclaration avec PATCH /api/declarations/:id/statut
//  - RESTITUEE (objet récupéré) : les correspondances ouvertes sont
//    annulées ; si une remise était en cours, l'autre déclaration
//    passe aussi RESTITUEE
//  - EN_COURS -> PUBLIEE (remise annulée) : la correspondance acceptée
//    devient REFUSEE et l'autre déclaration redevient PUBLIEE
// ---------------------------------------------------------------------
async function mettreAJourApresChangementStatut({
  declaration,
  ancienStatut,
  nouveauStatut,
}) {
  const maintenant = new Date();

  // 1. Objet récupéré : plus aucune correspondance ouverte n'a de sens
  if (nouveauStatut === "RESTITUEE") {
    await annulerCorrespondancesOuvertes({
      declarationIds: [declaration._id],
      motif: "Objet déjà récupéré.",
    });
  }

  // 2. Les cas suivants ne concernent qu'une remise en cours
  if (ancienStatut !== "EN_COURS") return;

  const acceptee = await Correspondance.findOne({
    statut: "ACCEPTEE",
    $or: [
      { declarationPerdueId: declaration._id },
      { declarationTrouveeId: declaration._id },
    ],
  })
    .populate("declarationPerdueId", "titre auteurId statut")
    .populate("declarationTrouveeId", "titre auteurId statut");

  if (!acceptee) return;

  // L'autre déclaration de la correspondance acceptée
  const autre =
    String(acceptee.declarationPerdueId?._id) === String(declaration._id)
      ? acceptee.declarationTrouveeId
      : acceptee.declarationPerdueId;
  if (!autre) return;

  // 3. Remise terminée : l'autre déclaration passe aussi RESTITUEE
  if (nouveauStatut === "RESTITUEE" && autre.statut === "EN_COURS") {
    await Declaration.updateOne(
      { _id: autre._id },
      { $set: { statut: "RESTITUEE", dateModification: maintenant } },
    );
    await Notification.create({
      utilisateurId: autre.auteurId,
      titre: "Objet restitué",
      message: `La remise de l'objet "${autre.titre}" a été confirmée.`,
      type: "OBJET_RESTITUE",
    });
  }

  // 4. Remise annulée : la correspondance est refusée et l'autre
  //    déclaration redevient PUBLIEE (elle peut de nouveau être matchée)
  if (nouveauStatut === "PUBLIEE") {
    acceptee.statut = "REFUSEE";
    acceptee.motifRefus = "Remise annulée.";
    acceptee.dateMiseAJour = maintenant;
    await acceptee.save();

    if (autre.statut === "EN_COURS") {
      await Declaration.updateOne(
        { _id: autre._id },
        { $set: { statut: "PUBLIEE", dateModification: maintenant } },
      );

      // updateOne ne déclenche pas le matching automatique : on le relance
      const {
        executerMatchingPourDeclaration,
      } = require("./matching.controller");
      executerMatchingPourDeclaration(autre._id).catch((err) => {
        console.error("[IA Matching] Erreur :", err.message);
      });
    }

    await Notification.create({
      utilisateurId: autre.auteurId,
      titre: "Remise annulée",
      message: `La remise prévue pour "${autre.titre}" a été annulée. Votre déclaration est de nouveau publiée.`,
      type: "CORRESPONDANCE_REFUSEE",
    });
  }
}

// 1. GET /api/correspondances/:id — Consulter une correspondance
async function getCorrespondanceById(req, res, next) {
  try {
    const corr = await populerDeclarations(
      Correspondance.findById(req.params.id),
    ).populate("analyseId");

    // 404 aussi pour un membre non concerné : on ne révèle pas l'existence
    if (
      !corr ||
      (!estProprietaire(corr, req.user) &&
        !estTrouveur(corr, req.user) &&
        !estAdmin(req.user))
    ) {
      return res
        .status(404)
        .json({ success: false, message: "Correspondance introuvable." });
    }

    return res
      .status(200)
      .json({ success: true, data: vueCorrespondancePourMembre(corr, req.user) });
  } catch (err) {
    next(err);
  }
}

// 2. PATCH /api/correspondances/:id/preuve — Le propriétaire envoie un détail privé
async function envoyerPreuve(req, res, next) {
  try {
    const { preuveProprietaire } = req.body;
    const corr = await chargerCorrespondance(req.params.id);

    if (!corr) {
      return res
        .status(404)
        .json({ success: false, message: "Correspondance introuvable." });
    }
    if (!estParticipant(corr, req.user)) {
      // 404 : on ne révèle pas l'existence à un membre non concerné
      return res
        .status(404)
        .json({ success: false, message: "Correspondance introuvable." });
    }
    if (!estProprietaire(corr, req.user)) {
      return res
        .status(403)
        .json({
          success: false,
          message: "Action réservée au propriétaire de l'objet perdu.",
        });
    }
    if (estCloturee(corr)) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Cette correspondance est déjà clôturée.",
        });
    }
    if (declarationMasquee(corr)) {
      return res.status(409).json({
        success: false,
        message:
          "Action impossible : une des déclarations a été masquée par l'administration.",
      });
    }

    corr.preuveProprietaire = preuveProprietaire;
    corr.statut = "A_VERIFIER";
    corr.dateMiseAJour = new Date();
    await corr.save();

    await Notification.create({
      utilisateurId: corr.declarationTrouveeId.auteurId,
      titre: "Preuve reçue",
      message: `Une preuve a été envoyée pour une correspondance liée à votre déclaration : ${preuveProprietaire}`,
      type: "STATUT_MODIFIE",
    });

    return res
      .status(200)
      .json({
        success: true,
        message: "Preuve envoyée avec succès.",
        data: vueCorrespondancePourMembre(corr, req.user),
      });
  } catch (err) {
    next(err);
  }
}

// 3. PATCH /api/correspondances/:id/demander-verification — Celui qui a trouvé pose une question
async function demanderVerification(req, res, next) {
  try {
    const { questionVerification } = req.body;
    const corr = await chargerCorrespondance(req.params.id);

    if (!corr) {
      return res
        .status(404)
        .json({ success: false, message: "Correspondance introuvable." });
    }
    if (!estParticipant(corr, req.user)) {
      // 404 : on ne révèle pas l'existence à un membre non concerné
      return res
        .status(404)
        .json({ success: false, message: "Correspondance introuvable." });
    }
    if (!estTrouveur(corr, req.user)) {
      return res
        .status(403)
        .json({
          success: false,
          message: "Action réservée à celui qui a trouvé l'objet.",
        });
    }
    if (estCloturee(corr)) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Cette correspondance est déjà clôturée.",
        });
    }
    if (declarationMasquee(corr)) {
      return res.status(409).json({
        success: false,
        message:
          "Action impossible : une des déclarations a été masquée par l'administration.",
      });
    }
    if (!corr.preuveProprietaire) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Le propriétaire n'a pas encore envoyé de preuve.",
        });
    }

    corr.questionVerification = questionVerification;
    corr.reponseVerification = undefined;
    corr.statut = "A_VERIFIER";
    corr.dateMiseAJour = new Date();
    await corr.save();

    await Notification.create({
      utilisateurId: corr.declarationPerdueId.auteurId,
      titre: "Vérification demandée",
      message: `Une question vous a été posée pour une correspondance liée à votre déclaration : ${questionVerification}`,
      type: "STATUT_MODIFIE",
    });

    return res
      .status(200)
      .json({
        success: true,
        message: "Question envoyée au propriétaire.",
        data: vueCorrespondancePourMembre(corr, req.user),
      });
  } catch (err) {
    next(err);
  }
}

// 4. PATCH /api/correspondances/:id/repondre — Le propriétaire répond à la question
async function repondreVerification(req, res, next) {
  try {
    const { reponseVerification } = req.body;
    const corr = await chargerCorrespondance(req.params.id);

    if (!corr) {
      return res
        .status(404)
        .json({ success: false, message: "Correspondance introuvable." });
    }
    if (!estParticipant(corr, req.user)) {
      // 404 : on ne révèle pas l'existence à un membre non concerné
      return res
        .status(404)
        .json({ success: false, message: "Correspondance introuvable." });
    }
    if (!estProprietaire(corr, req.user)) {
      return res
        .status(403)
        .json({
          success: false,
          message: "Action réservée au propriétaire de l'objet perdu.",
        });
    }
    if (estCloturee(corr)) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Cette correspondance est déjà clôturée.",
        });
    }
    if (declarationMasquee(corr)) {
      return res.status(409).json({
        success: false,
        message:
          "Action impossible : une des déclarations a été masquée par l'administration.",
      });
    }
    if (!corr.questionVerification) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Aucune question de vérification n'a été posée.",
        });
    }

    corr.reponseVerification = reponseVerification;
    corr.dateMiseAJour = new Date();
    await corr.save();

    await Notification.create({
      utilisateurId: corr.declarationTrouveeId.auteurId,
      titre: "Réponse reçue",
      message: `Le propriétaire a répondu pour une correspondance liée à votre déclaration : ${reponseVerification}`,
      type: "STATUT_MODIFIE",
    });

    return res
      .status(200)
      .json({ success: true, message: "Réponse envoyée.", data: vueCorrespondancePourMembre(corr, req.user) });
  } catch (err) {
    next(err);
  }
}

// 5. PATCH /api/correspondances/:id/refuser — Celui qui a trouvé refuse
//    (toujours autorisé, même si une déclaration est masquée)
async function refuserCorrespondance(req, res, next) {
  try {
    const { motifRefus } = req.body;
    const corr = await chargerCorrespondance(req.params.id);

    if (!corr) {
      return res
        .status(404)
        .json({ success: false, message: "Correspondance introuvable." });
    }
    if (!estParticipant(corr, req.user)) {
      // 404 : on ne révèle pas l'existence à un membre non concerné
      return res
        .status(404)
        .json({ success: false, message: "Correspondance introuvable." });
    }
    if (!estTrouveur(corr, req.user)) {
      return res
        .status(403)
        .json({
          success: false,
          message: "Action réservée à celui qui a trouvé l'objet.",
        });
    }
    if (estCloturee(corr)) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Cette correspondance est déjà clôturée.",
        });
    }

    corr.statut = "REFUSEE";
    corr.motifRefus = motifRefus;
    corr.dateMiseAJour = new Date();
    await corr.save();

    await Notification.create({
      utilisateurId: corr.declarationPerdueId.auteurId,
      titre: "Correspondance refusée",
      message:
        "Une correspondance liée à votre déclaration a été refusée." +
        (motifRefus ? ` Motif : ${motifRefus}` : ""),
      type: "CORRESPONDANCE_REFUSEE",
    });

    return res
      .status(200)
      .json({ success: true, message: "Correspondance refusée.", data: vueCorrespondancePourMembre(corr, req.user) });
  } catch (err) {
    next(err);
  }
}

// 6. PATCH /api/correspondances/:id/accepter — Celui qui a trouvé accepte
async function accepterCorrespondance(req, res, next) {
  try {
    const corr = await chargerCorrespondance(req.params.id);

    if (!corr) {
      return res
        .status(404)
        .json({ success: false, message: "Correspondance introuvable." });
    }
    if (!estParticipant(corr, req.user)) {
      // 404 : on ne révèle pas l'existence à un membre non concerné
      return res
        .status(404)
        .json({ success: false, message: "Correspondance introuvable." });
    }
    if (!estTrouveur(corr, req.user)) {
      return res
        .status(403)
        .json({
          success: false,
          message: "Action réservée à celui qui a trouvé l'objet.",
        });
    }
    if (estCloturee(corr)) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Cette correspondance est déjà clôturée.",
        });
    }
    if (declarationMasquee(corr)) {
      return res.status(409).json({
        success: false,
        message:
          "Action impossible : une des déclarations a été masquée par l'administration.",
      });
    }
    if (!corr.preuveProprietaire) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Impossible d'accepter sans preuve du propriétaire.",
        });
    }

    const idPerdue = corr.declarationPerdueId._id;
    const idTrouvee = corr.declarationTrouveeId._id;
    const maintenant = new Date();

    corr.statut = "ACCEPTEE";
    corr.dateMiseAJour = maintenant;
    await corr.save();

    await Declaration.updateMany(
      { _id: { $in: [idPerdue, idTrouvee] } },
      { $set: { statut: "EN_COURS", dateModification: maintenant } },
    );

    // Les autres demandes encore ouvertes sur ces 2 déclarations sont
    // annulées et les personnes concernées sont prévenues
    const demandesAnnulees = await annulerCorrespondancesOuvertes({
      declarationIds: [idPerdue, idTrouvee],
      exclureId: corr._id,
      motif: "Objet déjà attribué à une autre correspondance.",
    });

    const proprietaire = await Utilisateur.findById(
      corr.declarationPerdueId.auteurId,
    ).select("nom prenom telephone");
    const trouveur = await Utilisateur.findById(
      corr.declarationTrouveeId.auteurId,
    ).select("nom prenom telephone");
    const telephoneContact =
      trouveur && trouveur.telephone ? trouveur.telephone : "non renseigné";
    const telephoneProprietaire =
      proprietaire && proprietaire.telephone
        ? proprietaire.telephone
        : "non renseigné";

    await Notification.create({
      utilisateurId: corr.declarationPerdueId.auteurId,
      titre: "Correspondance acceptée !",
      message:
        `Votre objet "${corr.declarationPerdueId.titre}" a été retrouvé. ` +
        `Contactez le ${telephoneContact} pour le récupérer à l'accueil du centre commercial.`,
      type: "CORRESPONDANCE_ACCEPTEE",
    });
    await Notification.create({
      utilisateurId: corr.declarationTrouveeId.auteurId,
      titre: "Correspondance acceptée !",
      message:
        `Vous avez validé la correspondance pour "${corr.declarationTrouveeId.titre}". ` +
        `Le propriétaire est joignable au ${telephoneProprietaire}. Rendez-vous à l'accueil du centre commercial.`,
      type: "CORRESPONDANCE_ACCEPTEE",
    });

    return res.status(200).json({
      success: true,
      message: "Correspondance acceptée. L'objet est en cours de remise.",
      telephoneContact,
      demandesAnnulees,
      data: vueCorrespondancePourMembre(corr, req.user),
    });
  } catch (err) {
    next(err);
  }
}

// 7. PATCH /api/correspondances/:id/restituer — Confirmer la restitution
async function confirmerRestitution(req, res, next) {
  try {
    const corr = await chargerCorrespondance(req.params.id);

    if (!corr) {
      return res
        .status(404)
        .json({ success: false, message: "Correspondance introuvable." });
    }
    // Restitution confirmée par le propriétaire, le trouveur
    // ou l'accueil du centre commercial (admin)
    if (
      !estProprietaire(corr, req.user) &&
      !estTrouveur(corr, req.user) &&
      !estAdmin(req.user)
    ) {
      // 404 : on ne révèle pas l'existence à un membre non concerné
      return res
        .status(404)
        .json({ success: false, message: "Correspondance introuvable." });
    }
    if (corr.statut !== "ACCEPTEE") {
      return res
        .status(400)
        .json({
          success: false,
          message: "Seule une correspondance acceptée peut être restituée.",
        });
    }

    // Empêcher de confirmer deux fois la même restitution
    const dejaRestituee = await Declaration.countDocuments({
      _id: {
        $in: [corr.declarationPerdueId._id, corr.declarationTrouveeId._id],
      },
      statut: "RESTITUEE",
    });
    if (dejaRestituee > 0) {
      return res
        .status(400)
        .json({
          success: false,
          message: "La restitution de cet objet a déjà été confirmée.",
        });
    }

    const maintenant = new Date();
    await Declaration.updateMany(
      {
        _id: {
          $in: [corr.declarationPerdueId._id, corr.declarationTrouveeId._id],
        },
      },
      { $set: { statut: "RESTITUEE", dateModification: maintenant } },
    );

    corr.dateMiseAJour = maintenant;
    await corr.save();

    await Notification.insertMany([
      {
        utilisateurId: corr.declarationPerdueId.auteurId,
        titre: "Objet restitué",
        message: `L'objet "${corr.declarationPerdueId.titre}" vous a bien été restitué.`,
        type: "OBJET_RESTITUE",
      },
      {
        utilisateurId: corr.declarationTrouveeId.auteurId,
        titre: "Objet restitué",
        message: `L'objet "${corr.declarationTrouveeId.titre}" a bien été restitué à son propriétaire. Merci !`,
        type: "OBJET_RESTITUE",
      },
    ]);

    return res
      .status(200)
      .json({ success: true, message: "Restitution confirmée.", data: vueCorrespondancePourMembre(corr, req.user) });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getCorrespondanceById,
  envoyerPreuve,
  demanderVerification,
  repondreVerification,
  accepterCorrespondance,
  refuserCorrespondance,
  confirmerRestitution,
  annulerCorrespondancesOuvertes,
  mettreAJourApresChangementStatut,
  populerDeclarations,
  vueCorrespondancePourMembre,
};