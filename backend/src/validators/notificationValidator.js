const { z } = require("zod");
const { TYPE_NOTIFICATION } = require("../constants/enums");
const { objectId, dateJour } = require("./searchValidator");

const notificationQuerySchema = z
  .object({
    lue: z
      .enum(["true", "false"], {
        errorMap: function () {
          return { message: "lue doit être true ou false" };
        },
      })
      .optional(),
    type: z
      .enum(TYPE_NOTIFICATION, {
        errorMap: function () {
          return { message: "type de notification invalide" };
        },
      })
      .optional(),
    dateDebut: dateJour.optional(),
    dateFin: dateJour.optional(),
    sort: z
      .enum(["recent", "ancien"], {
        errorMap: function () {
          return { message: "sort doit être : recent, ancien" };
        },
      })
      .default("recent"),
    page: z.coerce
      .number({ invalid_type_error: "page doit être un nombre" })
      .int("page doit être un entier")
      .min(1, "page : minimum 1")
      .default(1),
    limit: z.coerce
      .number({ invalid_type_error: "limit doit être un nombre" })
      .int("limit doit être un entier")
      .min(1, "limit : minimum 1")
      .max(50, "limit : maximum 50")
      .default(10),
  })
  .strict()
  .refine(
    function (d) {
      return !d.dateDebut || !d.dateFin || d.dateDebut <= d.dateFin;
    },
    {
      path: ["dateFin"],
      message: "dateFin doit être postérieure ou égale à dateDebut",
    },
  );

const notificationIdParamsSchema = z.object({ id: objectId });

module.exports = { notificationQuerySchema, notificationIdParamsSchema };
