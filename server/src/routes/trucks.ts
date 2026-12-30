import { Router } from "express";
import { UserRole } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db.js";
import { activeTripStatuses } from "../lib/account.js";
import { asyncHandler } from "../lib/async-handler.js";
import { writeLimit } from "../lib/limits.js";
import { cutList, listSize } from "../lib/list.js";
import { shownTruck, visibleOwners } from "../lib/visibility.js";
import { requireAuth, requireRoles } from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";

const router = Router();

const truckSchema = z.object({
  vehicle: z.string().trim().min(2).max(100),
  plate: z.string().trim().min(3).max(20).transform((plate) => plate.toUpperCase().replace(/\s+/g, " ")),
  bodyType: z.string().trim().min(2).max(60),
  capacityTons: z.number().positive().max(100),
  volumeM3: z.number().positive().max(200),
  currentCity: z.string().trim().min(2).max(120),
  targetRoute: z.string().trim().min(2).max(160),
});

const samePlate = (first: string, second: string) => first.replaceAll(" ", "") === second.replaceAll(" ", "");

router.use(requireAuth);

router.get("/", asyncHandler(async (request, response) => {
  const user = request.user;
  if (!user) throw new HttpError(401, "Tizimga kirish talab qilinadi.");
  const search = z.string().trim().max(100).optional().parse(request.query.q);
  const bodyType = z.string().trim().max(60).optional().parse(request.query.bodyType);
  const size = listSize(request);
  const { rows, more } = cutList(await prisma.truck.findMany({
    where: {
      owner: visibleOwners(user),
      // Band mashina begonaga ko'rinmaydi: egasi va dispetcher ko'radi.
      ...(user.role === UserRole.DISPATCHER ? {} : { NOT: { available: false, ownerId: { not: user.id } } }),
      ...(request.query.available === "true" ? { available: true } : {}),
      ...(request.query.mine === "true" ? { ownerId: user.id } : {}),
      ...(bodyType ? { bodyType: { equals: bodyType, mode: "insensitive" } } : {}),
      ...(search
        ? {
            OR: [
              { vehicle: { contains: search, mode: "insensitive" } },
              // Begona mashinani davlat raqami bo'yicha qidirib, egasini va turgan joyini bilib bo'lmaydi.
              {
                plate: { contains: search, mode: "insensitive" },
                ...(user.role === UserRole.DISPATCHER ? {} : { ownerId: user.id }),
              },
              { currentCity: { contains: search, mode: "insensitive" } },
              { targetRoute: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: size + 1,
    include: { owner: { select: { id: true, name: true, role: true } } },
  }), size);
  response.json({ trucks: rows.map((truck) => shownTruck(truck, user)), more });
}));

router.post("/", requireRoles(UserRole.DRIVER, UserRole.FLEET), writeLimit, asyncHandler(async (request, response) => {
  const input = truckSchema.parse(request.body);
  const user = request.user;
  if (!user) throw new HttpError(401, "Tizimga kirish talab qilinadi.");
  const own = await prisma.truck.findMany({ where: { ownerId: user.id }, select: { plate: true } });
  if (own.some((truck) => samePlate(truck.plate.toUpperCase(), input.plate))) {
    throw new HttpError(409, "Bu raqamli transport ro'yxatingizda bor.");
  }
  const truck = await prisma.truck.create({
    data: { ...input, ownerId: user.id, publicId: `TRK-${Date.now()}` },
    include: { owner: { select: { id: true, name: true, role: true } } },
  });
  response.status(201).json({ truck });
}));

router.patch("/:id", asyncHandler(async (request, response) => {
  const truckId = z.string().parse(request.params.id);
  const user = request.user;
  if (!user) throw new HttpError(401, "Tizimga kirish talab qilinadi.");
  const input = z.object({ available: z.boolean() }).parse(request.body);
  const truck = await prisma.truck.findUnique({ where: { id: truckId } });
  if (!truck) throw new HttpError(404, "Transport e'loni topilmadi.");
  if (truck.ownerId !== user.id) throw new HttpError(403, "Faqat transport egasi uni o'zgartira oladi.");
  if (!truck.available && input.available) {
    const activeTrip = await prisma.trip.findFirst({
      where: { truckId: truck.id, status: { in: activeTripStatuses } },
      select: { id: true },
    });
    if (activeTrip) throw new HttpError(409, "Faol reysdagi transportni bo'sh deb belgilab bo'lmaydi.");
  }
  const updated = await prisma.truck.update({ where: { id: truck.id }, data: input });
  response.json({ truck: updated });
}));

router.delete("/:id", asyncHandler(async (request, response) => {
  const id = z.string().parse(request.params.id);
  const user = request.user;
  if (!user) throw new HttpError(401, "Tizimga kirish talab qilinadi.");
  const own = await prisma.truck.findFirst({ where: { id, ownerId: user.id }, select: { id: true } });
  if (!own) throw new HttpError(404, "Transport e'loni topilmadi.");
  const { count } = await prisma.truck.deleteMany({ where: { id, trips: { none: { status: { in: activeTripStatuses } } } } });
  if (count === 0) throw new HttpError(409, "Faol reysdagi transportni o'chirib bo'lmaydi.");
  response.status(204).end();
}));

export { router as trucksRouter };
