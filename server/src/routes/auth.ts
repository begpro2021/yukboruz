import { Router, type Request, type Response } from "express";
import { UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";
import { deleteAccount } from "../lib/account.js";
import { asyncHandler } from "../lib/async-handler.js";
import { loginLimits, passwordLimit, registerLimits } from "../lib/limits.js";
import { normalizePhone } from "../lib/phone.js";

const router = Router();

const credentialsSchema = z.object({
  phone: z.string().trim().min(9).max(20),
  password: z.string().min(8).max(128),
});

const registrationSchema = credentialsSchema.extend({
  name: z.string().trim().min(2).max(80),
  role: z.enum([UserRole.SHIPPER, UserRole.DRIVER, UserRole.FLEET]),
  acceptTerms: z.literal(true),
});

function publicUser(user: {
  id: string;
  phone: string;
  name: string;
  role: UserRole;
}) {
  return { id: user.id, phone: user.phone, name: user.name, role: user.role };
}

/**
 * Namuna hisoblarining raqami va paroli README'da ochiq turadi, biri dispetcher. Ular internetdagi bazaga tushib
 * qolgan bo'lsa ham, jonli serverda ular bilan kirib bo'lmaydi.
 */
function isPublicDemo(phone: string, password: string) {
  return process.env.NODE_ENV === "production" && /^\+99890000000[1-4]$/.test(phone) && password === "Demo1234!";
}

/** Har kirishda sessiya raqami yangilanadi: oldindan qo'yilgan cookie bilan birovning hisobiga kirib bo'lmaydi. */
async function startSession(request: Request, userId: string) {
  await new Promise<void>((resolve, reject) => {
    request.session.regenerate((error) => (error ? reject(error) : resolve()));
  });
  request.session.userId = userId;
  await new Promise<void>((resolve, reject) => {
    request.session.save((error) => (error ? reject(error) : resolve()));
  });
}

async function endSession(request: Request, response: Response) {
  await new Promise<void>((resolve, reject) => {
    request.session.destroy((error) => (error ? reject(error) : resolve()));
  });
  response.clearCookie("yukbor.sid", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
  response.status(204).end();
}

router.post("/register", registerLimits, asyncHandler(async (request, response) => {
  const input = registrationSchema.parse(request.body);
  const phone = normalizePhone(input.phone);
  const existing = await prisma.user.findUnique({ where: { phone }, select: { id: true } });
  if (existing) throw new HttpError(409, "Bu telefon raqami bilan profil mavjud.");

  const user = await prisma.user.create({
    data: {
      phone,
      name: input.name,
      role: input.role,
      passwordHash: await bcrypt.hash(input.password, 12),
      termsAcceptedAt: new Date(),
    },
    select: { id: true, phone: true, name: true, role: true },
  });

  await startSession(request, user.id);
  response.status(201).json({ user: publicUser(user) });
}));

router.post("/login", loginLimits, asyncHandler(async (request, response) => {
  const input = credentialsSchema.parse(request.body);
  const phone = normalizePhone(input.phone);
  const user = await prisma.user.findUnique({ where: { phone } });
  if (!user || isPublicDemo(phone, input.password) || !(await bcrypt.compare(input.password, user.passwordHash))) {
    throw new HttpError(401, "Telefon raqami yoki parol noto'g'ri.");
  }
  if (user.suspendedAt) throw new HttpError(403, "Hisobingiz qoidabuzarlik uchun to'xtatilgan.");

  await startSession(request, user.id);
  response.json({ user: publicUser(user) });
}));

router.post("/logout", asyncHandler(async (request, response) => {
  if (!request.session.userId) {
    response.status(204).end();
    return;
  }
  await endSession(request, response);
}));

router.get("/me", requireAuth, asyncHandler(async (request, response) => {
  const user = request.user;
  if (!user) throw new HttpError(401, "Tizimga kirish talab qilinadi.");
  response.json({ user: publicUser(user) });
}));

// POST, DELETE emas: ba'zi oraliq serverlar DELETE so'rovining tanasini tashlab yuboradi, parol esa tanada keladi.
router.post("/delete-account", requireAuth, passwordLimit, asyncHandler(async (request, response) => {
  const { password } = z.object({ password: z.string().min(1).max(128) }).parse(request.body);
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: request.user?.id },
    select: { id: true, passwordHash: true },
  });
  // 401 emas: ilova 401 kelsa odamni chiqarib yuboradi.
  if (!(await bcrypt.compare(password, user.passwordHash))) throw new HttpError(403, "Parol noto'g'ri.");
  await deleteAccount(user.id);
  await endSession(request, response);
}));

export { router as authRouter };
