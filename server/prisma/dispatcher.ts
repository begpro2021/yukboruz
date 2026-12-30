// Ro'yxatdan o'tgan odamga dispetcher huquqini beradi. Dispetcher ilovadan ro'yxatdan o'ta olmaydi, chunki u
// hamma reys va telefonlarni ko'radi: npm run dispatcher -w server -- "+998 90 123 45 67"
import "dotenv/config";
import { UserRole } from "@prisma/client";
import { prisma } from "../src/db.js";
import { normalizePhone } from "../src/lib/phone.js";

const phone = normalizePhone(process.argv[2] ?? "");
const { count } = await prisma.user.updateMany({ where: { phone }, data: { role: UserRole.DISPATCHER } });
console.log(count === 1 ? `${phone} endi dispetcher.` : `${phone} topilmadi. Avval shu raqam bilan ro'yxatdan o'ting.`);
await prisma.$disconnect();
