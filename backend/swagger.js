/* =====================================================================
   backend/swagger.js
   ---------------------------------------------------------------------
   GÉNÉRATION AUTOMATIQUE de la documentation Swagger (OpenAPI 3).
   Lancer :  npm run swagger
   1) swagger-autogen scanne les routes et écrit docs/swagger-output.json
   2) on range ensuite chaque route dans son groupe (tag) selon le début
      de son chemin : /auth/... -> Auth, /declarations/... -> Declarations
   ===================================================================== */

require("dotenv").config();

const fs = require("fs");
const swaggerAutogen = require("swagger-autogen")({ openapi: "3.0.0" });

// Fichier généré (lu ensuite par app.js)
const outputFile = "./docs/swagger-output.json";

// Point d'entrée des routes : swagger-autogen suit les router.use(...)
// et les require(...) vers chaque fichier de routes des binômes.
const endpointsFiles = ["./src/routes/index.js"];

// Début du chemin -> nom du groupe affiché dans Swagger
const TAGS_PAR_PREFIXE = {
  health: "Health",
  auth: "Auth",
  users: "Users",
  declarations: "Declarations",
  categories: "Categories",
  zones: "Zones",
  search: "Search",
  notifications: "Notifications",
  correspondances: "Correspondances",
  admin: "Admin",
  signalements: "Signalements",
};

// Routes accessibles SANS jeton (pas de cadenas dans Swagger)
const ROUTES_PUBLIQUES = ["/health", "/auth/register", "/auth/login"];

// Informations générales de l'API
const doc = {
  info: {
    title: "Lost & Found Mall API",
    description:
      "API du projet Lost & Found pour centre commercial (Express / MongoDB)",
    version: "1.0.0",
  },
  servers: [
    {
      // Toutes les routes sont préfixées par /api dans app.js
      url: "http://localhost:" + (process.env.PORT || 5000) + "/api",
      description: "Serveur local",
    },
  ],
  tags: [
    { name: "Health", description: "État du serveur" },
    { name: "Auth", description: "Inscription / connexion" },
    { name: "Users", description: "Utilisateurs" },
    { name: "Declarations", description: "Objets perdus / trouvés" },
    { name: "Categories", description: "Référentiel catégories" },
    { name: "Zones", description: "Référentiel zones" },
    { name: "Search", description: "Recherche" },
    { name: "Notifications", description: "Notifications" },
    { name: "Correspondances", description: "Matching" },
    { name: "Admin", description: "Administration, stats, anomalies" },
    { name: "Signalements", description: "Signalements" },
  ],
  components: {
    // Bouton "Authorize" dans Swagger UI : on colle le JWT reçu au login
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
      },
    },
  },
  // Appliqué à toutes les routes (sauf ROUTES_PUBLIQUES, voir plus bas)
  security: [{ bearerAuth: [] }],
};

// Range chaque route dans son groupe et retire le jeton des routes publiques
function rangerLesRoutes() {
  const swagger = JSON.parse(fs.readFileSync(outputFile, "utf8"));

  Object.keys(swagger.paths).forEach(function (chemin) {
    const prefixe = chemin.split("/")[1]; // "/declarations/{id}" -> "declarations"
    const tag = TAGS_PAR_PREFIXE[prefixe];
    const operations = swagger.paths[chemin];

    Object.keys(operations).forEach(function (methode) {
      const op = operations[methode];
      // On garde un tag écrit à la main (#swagger.tags) s'il existe
      if (tag && (!op.tags || op.tags.length === 0)) {
        op.tags = [tag];
      }
      if (ROUTES_PUBLIQUES.includes(chemin)) {
        op.security = [];
      }
    });
  });

  fs.writeFileSync(outputFile, JSON.stringify(swagger, null, 2));
}

swaggerAutogen(outputFile, endpointsFiles, doc).then(function () {
  rangerLesRoutes();
  console.log("Swagger généré et routes rangées :", outputFile);
});
