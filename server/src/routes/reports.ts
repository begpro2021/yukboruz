import { ReportStatus, UserRole } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { asyncHandler } from "../lib/async-handler.js";
import { reportLimit } from "../lib/limits.js";
import { cutList, listSize } from "../lib/list.js";
import { fileReport, reportFields } from "../lib/reports.js";
import { requireAuth, requireRoles } from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";

const router = Router();

// userId berilmasa shikoyat e'lon egasi ustidan. Ikkalasi berilsa shu yukka taklif bergan odam ustidan.
const reportSchema = z.object({
  ...reportFields,
  cargoId: z.string().optional(),
  userId: z.string().optional(),
}).refine((input) => input.cargoId || input.userId, { message: "Nima ustidan shikoyat ekani ko'rsatilmagan." });

router.use(requireAuth);

router.post("/", reportLimit, asyncHandler(async (request, response) => {
  const { cargoId, userId, reason, note } = reportSchema.parse(request.body);
  const user = request.user;
  if (!user) throw new HttpError(401, "Tizimga kirish talab qilinadi.");

  const cargo = cargoId
    ? await prisma.cargo.findUnique({ where: { id: cargoId }, select: { id: true, ownerId: true } })
    : null;
  if (cargoId && !cargo) throw new HttpError(404, "Yuk e'loni topilmadi.");
  const target = await prisma.user.findFirst({
    where: { id: userId ?? cargo?.ownerId, deletedAt: null },
    select: { id: true },
  });
  if (!target) throw new HttpError(404, "Foydalanuvchi topilmadi.");
  if (target.id === user.id) throw new HttpError(400, "O'zingiz ustingizdan shikoyat qilib bo'lmaydi.");

  await fileReport({ reporterId: user.id, targetId: target.id, cargoId: cargo?.id ?? null, reason, note });
  response.status(204).end();
}));

router.get("/", requireRoles(UserRole.DISPATCHER), asyncHandler(async (request, response) => {
  const status = z.nativeEnum(ReportStatus).default(ReportStatus.NEW).parse(request.query.status);
  const size = listSize(request);
  const { rows, more } = cutList(await prisma.report.findMany({
    where: { status },
    orderBy: { createdAt: "desc" },
    take: size + 1,
    select: {
      id: true,
      reason: true,
      note: true,
      status: true,
      createdAt: true,
      reporter: { select: { id: true, name: true, phone: true } },
      target: { select: { id: true, name: true, phone: true, role: true, suspendedAt: true } },
      cargo: {
        select: { id: true, publicId: true, origin: true, destination: true, cargoName: true, status: true, removedAt: true, ownerId: true },
      },
    },
  }), size);
  response.json({ reports: rows, more });
}));

router.patch("/:id", requireRoles(UserRole.DISPATCHER), asyncHandler(async (request, response) => {
  const { status } = z.object({ status: z.nativeEnum(ReportStatus) }).parse(request.body);
  const { count } = await prisma.report.updateMany({ where: { id: z.string().parse(request.params.id) }, data: { status } });
  if (count === 0) throw new HttpError(404, "Shikoyat topilmadi.");
  response.status(204).end();
}));

export { router as reportsRouter };
