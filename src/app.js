import express from "express";
import helmet from "helmet";
import swaggerUi from "swagger-ui-express";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import authRoutes from "./routes/auth.js";
import fileRoutes from "./routes/files.js";
import shareRoutes from "./routes/shares.js";
import { errorHandler, notFoundHandler } from "./errors.js";

const app = express();
const openapiPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "../openapi.yaml");
const openapiDocument = await readFile(openapiPath, "utf8");

app.disable("x-powered-by");
app.use(helmet());
app.use(express.json({ limit: "16kb" }));
app.get("/health", (_req, res) => res.json({ status: "ok" }));
app.use("/docs", swaggerUi.serve, swaggerUi.setup(undefined, { swaggerOptions: { url: "/openapi.yaml" } }));
app.get("/openapi.yaml", (_req, res) => res.type("text/yaml").send(openapiDocument));
app.use("/api/auth", authRoutes);
app.use("/api/files", fileRoutes);
app.use("/api/shares", shareRoutes);
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
