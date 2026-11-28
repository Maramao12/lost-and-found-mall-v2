const express = require("express");
const { authenticate } = require("../middlewares/auth");
const validate = require("../middlewares/validate");
const asyncHandler = require("../utils/asyncHandler");
const ctrl = require("../controllers/notification.controller");
const {
  notificationQuerySchema,
  notificationIdParamsSchema,
} = require("../validators/notificationValidator");

const router = express.Router();

// Chaque utilisateur connecté ne voit que SES notifications
router.use(authenticate);

router.get(
  "/",
  validate(notificationQuerySchema, "query"),
  asyncHandler(ctrl.lister),
);
router.patch("/read-all", asyncHandler(ctrl.toutMarquerLu));
router.patch(
  "/:id/read",
  validate(notificationIdParamsSchema, "params"),
  asyncHandler(ctrl.marquerLue),
);

module.exports = router;
