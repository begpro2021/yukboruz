import { CargoStatus, type Prisma } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { asyncHandler } from "../lib/async-handler.js";
import { reportLimit } from "../lib/limits.js";
import { cutList, listSize } from "../lib/list.js";
import { fileReport, reportFields } from "../lib/reports.js";
import { activeUser } from "../lib/visibility.js";
import { HttpError } from "../middleware/errors.js";

// Mehmon (hali kirmagan odam) uchun: faqat ochiq yuklar.
// E'lon egasi, telefonlar va takliflar bu yerda hech qachon qaytarilmaydi.
const router = Router();

const openCargos = { status: CargoStatus.OPEN, owner: activeUser } satisfies Prisma.CargoWhereInput;

const guestCargoFields = {
  id: true,
  publicId: true,
  origin: true,
  destination: true,
  cargoName: true,
  bodyType: true,
  weightTons: true,
  volumeM3: true,
  priceUzs: true,
  dealMode: true,
  loadingAt: true,
  createdAt: true,
} satisfies Prisma.CargoSelect;

router.get("/cargos", asyncHandler(async (request, response) => {
  const search = z.string().trim().max(100).optional().parse(request.query.q);
  const bodyType = z.string().trim().max(60).optional().parse(request.query.bodyType);
  const size = listSize(request, 50);
  const { rows, more } = cutList(await prisma.cargo.findMany({
    where: {
      ...openCargos,
      ...(bodyType ? { bodyType: { equals: bodyType, mode: "insensitive" } } : {}),
      ...(search
        ? {
            OR: [
              { origin: { contains: search, mode: "insensitive" } },
              { destination: { contains: search, mode: "insensitive" } },
              { cargoName: { contains: search, mode: "insensitive" } },
              { bodyType: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: size + 1,
    select: guestCargoFields,
  }), size);
  response.json({ cargos: rows, more });
}));

router.get("/cargos/:id", asyncHandler(async (request, response) => {
  const cargo = await prisma.cargo.findFirst({
    where: { id: z.string().parse(request.params.id), ...openCargos },
    select: guestCargoFields,
  });
  if (!cargo) throw new HttpError(404, "Yuk e'loni topilmadi.");
  response.json({ cargo });
}));

router.post("/cargos/:id/report", reportLimit, asyncHandler(async (request, response) => {
  const { reason, note } = z.object(reportFields).parse(request.body);
  const cargo = await prisma.cargo.findFirst({
    where: { id: z.string().parse(request.params.id), ...openCargos },
    select: { id: true, ownerId: true },
  });
  if (!cargo) throw new HttpError(404, "Yuk e'loni topilmadi.");
  await fileReport({ reporterId: null, targetId: cargo.ownerId, cargoId: cargo.id, reason, note });
  response.status(204).end();
}));

export { router as publicRouter };
