const {
  getNotificationsMembre,
  compterNotificationsNonLues,
  marquerCommeLue,
  marquerToutesCommeLues,
} = require("../services/notification.service");

// GET /api/notifications
// L'identifiant du destinataire vient du jeton (req.user), JAMAIS de l'URL.
async function lister(req, res) {
  const { sort, page, limit, ...filtres } = req.query;

  const [resultat, nonLues] = await Promise.all([
    getNotificationsMembre(req.user._id, filtres, { sort, page, limit }),
    compterNotificationsNonLues(req.user._id),
  ]);

  res.status(200).json({ ...resultat, nonLues });
}

// PATCH /api/notifications/:id/read
async function marquerLue(req, res) {
  const notification = await marquerCommeLue(req.params.id, req.user._id);
  res.status(200).json({ success: true, data: notification });
}

// PATCH /api/notifications/read-all
async function toutMarquerLu(req, res) {
  const resultat = await marquerToutesCommeLues(req.user._id);
  res.status(200).json({ success: true, data: resultat });
}

module.exports = { lister, marquerLue, toutMarquerLu };
