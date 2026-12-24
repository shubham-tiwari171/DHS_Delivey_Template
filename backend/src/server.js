import "dotenv/config";
import express from "express";
import cors from "cors";
import { connectDB } from "./config/db.js";
import vmRoutes from "./routes/vmRoutes.js";

const app = express();
const PORT = Number(process.env.PORT || 5000);
const CORS_ORIGIN = process.env.CORS_ORIGIN || "*";

app.use(
  cors({
    origin: CORS_ORIGIN === "*" ? true : CORS_ORIGIN.split(",").map((s) => s.trim()),
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "x-admin-key", "x-super-key"],
  })
);
app.use(express.json({ limit: "25mb" }));

app.get("/", (req, res) => res.json({ ok: true, service: "DHS VM Portal API" }));
app.use("/api", vmRoutes);

connectDB()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`[Backend] DHS Portal API running on http://localhost:${PORT}/api`);
    });
  })
  .catch((err) => {
    console.error("[MongoDB] Connection failed:", err.message);
    process.exit(1);
  });
