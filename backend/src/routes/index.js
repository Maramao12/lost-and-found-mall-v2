/* =====================================================================
   src/routes/index.js
   ---------------------------------------------------------------------
   ROUTEUR CENTRAL. Toutes les routes de l'API passent par ici, sous le
   prÃ©fixe /api (dÃ©fini dans app.js).
   ===================================================================== */

const express = require("express");
const mongoose = require("mongoose");

const router = express.Router();

// ---------------------------------------------------------------------
// Route de test : GET /api/health
// VÃ©rifie que le serveur tourne et que MongoDB est connectÃ©.
// ---------------------------------------------------------------------
router.get("/health", function (req, res) {
  const etats = ["disconnected", "connected", "connecting", "disconnecting"];

  res.json({
    success: true,
    status: "ok",
    db: etats[mongoose.connection.readyState],
  });
});

// ---------------------------------------------------------------------
// ROUTES DES BINÃ”MES
// ---------------------------------------------------------------------

// BinÃ´me 1 : utilisateurs, dÃ©clarations et sÃ©curitÃ©
router.use("/auth", require("./authRoutes"));
router.use("/users", require("./userRoutes"));
router.use("/declarations", require("./declarationRoutes"));
router.use("/categories", require("./categorieRoutes"));
router.use("/zones", require("./zoneRoutes"));

// BinÃ´me 2 : recherche
router.use("/search", require("./search.routes"));

// BinÃ´me 3 : matching et correspondances
router.use("/correspondances", require("./matching.routes"));

// BinÃ´me 4 : administration et signalements
router.use("/admin", require("./admin.routes"));
router.use("/signalements", require("./signalement.routes"));
router.use("/notifications", require("./notification.routes"));

module.exports = router;
