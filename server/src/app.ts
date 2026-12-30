import "dotenv/config";
import connectPgSimple from "connect-pg-simple";
import cors from "cors";
import express from "express";
import session from "express-session";
import { Pool } from "pg";
import helmet from "helmet";
import { authRouter } from "./routes/auth.js";
import { blocksRouter } from "./routes/blocks.js";
import { cargosRouter } from "./routes/cargos.js";
import { publicRouter } from "./routes/public.js";
import { reportsRouter } from "./routes/reports.js";
import { tripsRouter } from "./routes/trips.js";
import { trucksRouter } from "./routes/trucks.js";
import { usersRouter } from "./routes/users.js";
import { guestLimit } from "./lib/limits.js";
import { HttpError, errorHandler } from "./middleware/errors.js";

const clientOrigin = process.env.CLIENT_ORIGIN ?? "http://localhost:5173";
const sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret || sessionSecret.length < 32) {
  throw new Error("SESSION_SECRET must be configured with at least 32 characters.");
}
if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL must be configured.");
}

const pgPool = new Pool({ connectionString: process.env.DATABASE_URL });
// Bo'sh turgan ulanishni baza uzib qo'yishi oddiy hol (Neon uxlaganda ham). Tinglovchi bo'lmasa server yiqiladi.
pgPool.on("error", (error) => console.error("Sessiyalar bazasi bilan ulanish uzildi:", error.message));
const PgSessionStore = connectPgSimple(session);
const app = express();

app.disable("x-powered-by");
app.set("trust proxy", process.env.NODE_ENV === "production" ? 1 : false);
app.use(helmet());
app.use(cors({ origin: clientOrigin, credentials: true }));
// PostgreSQL matnda nol belgini qabul qilmaydi: tanadan olib tashlanadi, manzilda kelsa so'rov rad etiladi.
app.use(express.json({
  limit: "100kb",
  reviver: (_key, value) => (typeof value === "string" ? value.replaceAll("\0", "") : value),
}));
app.use((request, _response, next) => {
  next(request.url.includes("%00") ? new HttpError(400, "So'rov noto'g'ri tuzilgan.") : undefined);
});
app.use((request, response, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) {
    next();
    return;
  }
  const origin = request.get("origin");
  if (origin && origin !== clientOrigin) {
    response.status(403).json({ error: "So'rov manbasi ruxsat etilmagan." });
    return;
  }
  next();
});
app.use(session({
  name: "yukbor.sid",
  secret: sessionSecret,
  store: new PgSessionStore({
    pool: pgPool,
    tableName: "user_sessions",
    createTableIfMissing: true,
    // Eskirgan sessiyalar kuniga bir marta tozalanadi: tez-tez tozalash Neon bazasini uxlatmay, bepul soatlarini tugatardi.
    pruneSessionInterval: 24 * 60 * 60,
  }),
  resave: false,
  saveUninitialized: false,
  // Muddat har kirishda uzayadi: 30 kun umuman kirmagan odam qayta parol teradi.
  rolling: true,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 1000 * 60 * 60 * 24 * 30,
  },
}));

app.get("/api/v1/health", (_request, response) => {
  response.json({ status: "ok" });
});

app.use("/api/v1/auth", authRouter);
app.use("/api/v1/public", guestLimit, publicRouter);
app.use("/api/v1/cargos", cargosRouter);
app.use("/api/v1/trucks", trucksRouter);
app.use("/api/v1/trips", tripsRouter);
app.use("/api/v1/blocks", blocksRouter);
app.use("/api/v1/reports", reportsRouter);
app.use("/api/v1/users", usersRouter);
app.use((_request, response) => {
  response.status(404).json({ error: "API manzili topilmadi." });
});
app.use(errorHandler);

export { app, pgPool };
