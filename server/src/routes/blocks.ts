import { BidStatus } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { asyncHandler } from "../lib/async-handler.js";
import { requireAuth } from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";

const router = Router();

router.use(requireAuth);

router.get("/", asyncHandler(async (request, response) => {
  const user = request.user;
  if (!user) throw new HttpError(401, "Tizimga kirish talab qilinadi.");
  const blocks = await prisma.block.findMany({
    where: { blockerId: user.id },
    orderBy: { createdAt: "desc" },
    select: { blocked: { select: { id: true, name: true, role: true } } },
  });
  response.json({ users: blocks.map((block) => block.blocked) });
}));

router.put("/:userId", asyncHandler(async (request, response) => {
  const user = request.user;
  if (!user) throw new HttpError(401, "Tizimga kirish talab qilinadi.");
  const blockedId = z.string().parse(request.params.userId);
  if (blockedId === user.id) throw new HttpError(400, "O'zingizni bloklab bo'lmaydi.");
  const target = await prisma.user.findFirst({ where: { id: blockedId, deletedAt: null }, select: { id: true } });
  if (!target) throw new HttpError(404, "Foydalanuvchi topilmadi.");

  const pair = { blockerId: user.id, blockedId };
  await prisma.$transaction([
    prisma.block.upsert({ where: { blockerId_blockedId: pair }, create: pair, update: {} }),
    // Boshlangan reys davom etadi, kutib turgan takliflar esa yopiladi.
    prisma.bid.updateMany({
      where: {
        status: BidStatus.PENDING,
        OR: [
          { driverId: blockedId, cargo: { ownerId: user.id } },
          { driverId: user.id, cargo: { ownerId: blockedId } },
        ],
      },
      data: { status: BidStatus.REJECTED },
    }),
  ]);
  response.status(204).end();
}));

router.delete("/:userId", asyncHandler(async (request, response) => {
  const user = request.user;
  if (!user) throw new HttpError(401, "Tizimga kirish talab qilinadi.");
  const blockedId = z.string().parse(request.params.userId);
  await prisma.block.deleteMany({ where: { blockerId: user.id, blockedId } });
  response.status(204).end();
}));

export { router as blocksRouter };
