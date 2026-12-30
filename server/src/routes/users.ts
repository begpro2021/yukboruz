import { BidStatus, UserRole } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { endSessions } from "../lib/account.js";
import { asyncHandler } from "../lib/async-handler.js";
import { requireAuth, requireRoles } from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";

const router = Router();

router.use(requireAuth, requireRoles(UserRole.DISPATCHER));

// To'xtatilgan odam hamma qurilmada chiqib ketadi va qayta kira olmaydi, e'lonlari bozordan yo'qoladi.
// Hech narsasi o'chmaydi: qayta yoqilsa hammasi joyida turadi, faqat kutib turgan takliflari yopilgan bo'ladi.
router.patch("/:id", asyncHandler(async (request, response) => {
  const id = z.string().parse(request.params.id);
  const { suspended } = z.object({ suspended: z.boolean() }).parse(request.body);
  const target = await prisma.user.findFirst({ where: { id, deletedAt: null }, select: { role: true } });
  if (!target) throw new HttpError(404, "Foydalanuvchi topilmadi.");
  if (target.role === UserRole.DISPATCHER) throw new HttpError(403, "Dispetcher hisobini to'xtatib bo'lmaydi.");

  await prisma.$transaction(async (transaction) => {
    await transaction.user.update({ where: { id }, data: { suspendedAt: suspended ? new Date() : null } });
    if (!suspended) return;
    await transaction.bid.updateMany({
      where: { driverId: id, status: BidStatus.PENDING },
      data: { status: BidStatus.REJECTED },
    });
    await endSessions(transaction, id);
  });
  response.status(204).end();
}));

export { router as usersRouter };
