import { isIP } from "node:net";
import type { Request } from "express";
import rateLimit from "express-rate-limit";
import { normalizePhone } from "./phone.js";

const message = { error: "Urinishlar soni oshdi. Birozdan so'ng qayta urinib ko'ring." };

// Oldimizda Vercel va Render turadi: request.ip ularning manzili bo'lib chiqadi va hamma bitta odamdek sanaladi.
// Odamning o'z manzili X-Forwarded-For ro'yxatida birinchi turadi. Serverga to'g'ridan murojaat qilgan odam uni
// soxtalashtira oladi, shuning uchun parol terish telefon raqami bo'yicha ham, relayAddress bo'yicha ham cheklangan.
export function clientAddress(request: Request): string {
  const forwarded = request.app.get("trust proxy") ? request.get("x-forwarded-for")?.split(",")[0]?.trim() : undefined;
  const address = forwarded && isIP(forwarded) ? forwarded : relayAddress(request);
  // IPv6'da bitta ulanishga butun /64 tarmoq beriladi.
  return address.includes(":") && !address.includes(".") ? address.split(":").slice(0, 4).join(":") : address;
}

/** Ro'yxat oxiridagi manzilni Render yozadi, so'rov yuborgan odam uni tanlay olmaydi. Saytdan kelganlar uchun u umumiy. */
function relayAddress(request: Request): string {
  return request.ip || "noma'lum";
}

function typedPhone(request: Request): string | undefined {
  try {
    return normalizePhone(String(request.body?.phone ?? ""));
  } catch {
    return undefined;
  }
}

const phoneOrAddress = (request: Request) => typedPhone(request) ?? clientAddress(request);
const currentUser = (request: Request) => request.user?.id ?? clientAddress(request);

function limit(minutes: number, count: number, key: (request: Request) => string, failedOnly = false) {
  return rateLimit({
    windowMs: minutes * 60 * 1000,
    limit: count,
    keyGenerator: key,
    skipSuccessfulRequests: failedOnly,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message,
  });
}

// Mobil operator yuzlab odamga bitta manzil beradi: manzil bo'yicha chegara keng, telefon raqami bo'yicha tor.
export const loginLimits = [
  limit(15, 10, (request) => `${clientAddress(request)}|${phoneOrAddress(request)}`, true),
  limit(15, 50, phoneOrAddress, true),
  limit(15, 300, clientAddress, true),
  limit(15, 1000, relayAddress, true),
];
export const registerLimits = [limit(60, 60, clientAddress), limit(60, 300, relayAddress)];
export const guestLimit = limit(1, 240, clientAddress);
/** Kirgan odamning parolini qayta so'raydigan amallar. */
export const passwordLimit = limit(15, 10, currentUser, true);
export const reportLimit = limit(60, 20, currentUser);
/** E'lon, taklif va transport qo'shish. */
export const writeLimit = limit(1, 30, currentUser);
