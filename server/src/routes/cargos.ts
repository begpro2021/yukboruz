import { BidStatus, CargoStatus, DealMode, Prisma, UserRole } from "@prisma/client";
import { Router } from "express";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "../db.js";
import { asyncHandler } from "../lib/async-handler.js";
import { writeLimit } from "../lib/limits.js";
import { cutList, listSize } from "../lib/list.js";
import { requireAuth, requireRoles } from "../middleware/auth.js";
import { activeUser, cargoDetails, visibleCargos, visibleOwners, withBidCount } from "../lib/visibility.js";
import { HttpError } from "../middleware/errors.js";

const router = Router();

const cargoSchema = z.object({
  origin: z.string().trim().min(2).max(120),
  destination: z.string().trim().min(2).max(120),
  cargoName: z.string().trim().min(2).max(160),
  bodyType: z.string().trim().min(2).max(60),
  weightTons: z.number().positive().max(100),
  volumeM3: z.number().positive().max(200),
  priceUzs: z.number().int().positive().max(2_000_000_000),
  dealMode: z.nativeEnum(DealMode).default(DealMode.AUCTION),
  loadingAt: z.string().datetime().optional(),
  requestId: z.string().min(8).max(64).optional(),
});

const bidSchema = z.object({
  amountUzs: z.number().int().positive().max(2_000_000_000),
  note: z.string().trim().max(500).optional(),
  truckId: z.string().optional(),
});

// Bitta yuk ustidagi taklif, tanlov va bekor qilish navbat bilan bajariladi: tranzaksiya tugaguncha qator qulflanadi.
async function lockCargo(transaction: Prisma.TransactionClient, id: string) {
  await transaction.$queryRaw`SELECT "id" FROM "Cargo" WHERE "id" = ${id} FOR UPDATE`;
  const cargo = await transaction.cargo.findUnique({ where: { id } });
  if (!cargo) throw new HttpError(404, "Yuk e'loni topilmadi.");
  return cargo;
}

router.use(requireAuth);

router.get("/", asyncHandler(async (request, response) => {
  const user = request.user;
  if (!user) throw new HttpError(401, "Tizimga kirish talab qilinadi.");
  const search = z.string().trim().max(100).optional().parse(request.query.q);
  const origin = z.string().trim().max(120).optional().parse(request.query.origin);
  const destination = z.string().trim().max(120).optional().parse(request.query.destination);
  const bodyType = z.string().trim().max(60).optional().parse(request.query.bodyType);
  const requestedStatus = z.nativeEnum(CargoStatus).optional().parse(request.query.status);
  const bidding = request.query.bidding === "true";
  const size = listSize(request);

  const cargos = await prisma.cargo.findMany({
    where: {
      AND: [
        visibleCargos(user),
        request.query.mine === "true" ? { ownerId: user.id } : {},
        bidding ? { bids: { some: { driverId: user.id } } } : {},
        // Bekor qilingan yuk ro'yxatda turmaydi. Istisno: o'zi taklif bergan yuk bekor bo'lgani va
        // o'z e'loni qoidabuzarlik uchun olib tashlangani odamga ko'rinib turadi.
        requestedStatus
          ? { status: requestedStatus }
          : bidding ? {} : { OR: [{ status: { not: CargoStatus.CANCELLED } }, { ownerId: user.id, removedAt: { not: null } }] },
        origin ? { origin: { contains: origin, mode: "insensitive" } } : {},
        destination ? { destination: { contains: destination, mode: "insensitive" } } : {},
        bodyType ? { bodyType: { equals: bodyType, mode: "insensitive" } } : {},
        search
          ? {
              OR: [
                { publicId: { contains: search, mode: "insensitive" } },
                { origin: { contains: search, mode: "insensitive" } },
                { destination: { contains: search, mode: "insensitive" } },
                { cargoName: { contains: search, mode: "insensitive" } },
                { bodyType: { contains: search, mode: "insensitive" } },
              ],
            }
          : {},
      ],
    },
    orderBy: { createdAt: "desc" },
    take: size + 1,
    include: cargoDetails(user),
  });
  const { rows, more } = cutList(cargos, size);
  response.json({ cargos: rows.map(withBidCount), more });
}));

router.post("/", requireRoles(UserRole.SHIPPER, UserRole.FLEET, UserRole.DISPATCHER), writeLimit, asyncHandler(async (request, response) => {
  const { requestId, loadingAt, ...input } = cargoSchema.parse(request.body);
  const user = request.user;
  if (!user) throw new HttpError(401, "Tizimga kirish talab qilinadi.");

  // Internet uzilib, ilova bitta e'lonni qayta yuborsa, ikkinchisi ochilmaydi: e'lon raqami so'rov kalitidan chiqadi.
  const digest = createHash("sha256").update(`${user.id}:${requestId ?? randomUUID()}`).digest("hex");
  const publicId = `YUK-${digest.slice(0, 10).toUpperCase()}`;
  const data = { ...input, loadingAt: loadingAt ? new Date(loadingAt) : null };
  const include = cargoDetails(user);
  const sent = await prisma.cargo.findFirst({ where: { publicId, ownerId: user.id }, include });
  if (sent) {
    // Javob kelmagach odam narxni tuzatib qayta bosgan bo'lishi mumkin: taklif kelmagan e'lon oxirgi yozganiga tenglashadi.
    const untouched = sent.status === CargoStatus.OPEN && sent._count.bids === 0;
    const cargo = untouched ? await prisma.cargo.update({ where: { id: sent.id }, data, include }) : sent;
    response.json({ cargo: withBidCount(cargo) });
    return;
  }

  const cargo = await prisma.cargo.create({ data: { ...data, ownerId: user.id, publicId }, include });
  response.status(201).json({ cargo: withBidCount(cargo) });
}));

// Bir haydovchida bitta yukka bitta faol taklif: qayta yuborsa narxi, izohi va mashinasi yangilanadi.
router.post("/:id/bids", requireRoles(UserRole.DRIVER, UserRole.FLEET, UserRole.DISPATCHER), writeLimit, asyncHandler(async (request, response) => {
  const input = bidSchema.parse(request.body);
  const cargoId = z.string().parse(request.params.id);
  const user = request.user;
  if (!user) throw new HttpError(401, "Tizimga kirish talab qilinadi.");

  const { bid, created } = await prisma.$transaction(async (transaction) => {
    const cargo = await lockCargo(transaction, cargoId);
    if (cargo.ownerId === user.id) throw new HttpError(403, "O'z e'loningizga taklif bera olmaysiz.");
    const owner = await transaction.user.findFirst({
      where: { AND: [{ id: cargo.ownerId }, activeUser, visibleOwners(user)] },
      select: { id: true },
    });
    if (!owner) throw new HttpError(404, "Yuk e'loni topilmadi.");
    if (cargo.status !== CargoStatus.OPEN) throw new HttpError(409, "Bu yuk uchun taklif qabul qilinmayapti.");
    if (cargo.dealMode === DealMode.FIXED && input.amountUzs !== cargo.priceUzs) {
      throw new HttpError(400, "Qat'iy narxli yuk uchun ko'rsatilgan narxni yuboring.");
    }

    if (input.truckId) {
      const truck = await transaction.truck.findFirst({
        where: { id: input.truckId, ownerId: user.id, available: true },
        select: { id: true },
      });
      if (!truck) throw new HttpError(400, "Tanlangan transport sizga tegishli emas yoki band.");
    }

    const data = { amountUzs: input.amountUzs, note: input.note || null, truckId: input.truckId || null };
    const include = {
      driver: { select: { id: true, name: true } },
      truck: { select: { id: true, vehicle: true, plate: true } },
    } satisfies Prisma.BidInclude;
    const waiting = await transaction.bid.findFirst({
      where: { cargoId, driverId: user.id, status: BidStatus.PENDING },
      select: { id: true },
    });
    return waiting
      ? { created: false, bid: await transaction.bid.update({ where: { id: waiting.id }, data, include }) }
      : { created: true, bid: await transaction.bid.create({ data: { ...data, cargoId, driverId: user.id }, include }) };
  });
  response.status(created ? 201 : 200).json({ bid });
}));

router.delete("/:id/bids/mine", asyncHandler(async (request, response) => {
  const cargoId = z.string().parse(request.params.id);
  const user = request.user;
  if (!user) throw new HttpError(401, "Tizimga kirish talab qilinadi.");
  await prisma.$transaction(async (transaction) => {
    await lockCargo(transaction, cargoId);
    const { count } = await transaction.bid.deleteMany({ where: { cargoId, driverId: user.id, status: BidStatus.PENDING } });
    if (count === 0) throw new HttpError(404, "Faol taklif topilmadi.");
  });
  response.status(204).end();
}));

router.post("/:id/bids/:bidId/accept", requireRoles(UserRole.SHIPPER, UserRole.FLEET, UserRole.DISPATCHER), asyncHandler(async (request, response) => {
  const cargoId = z.string().parse(request.params.id);
  const bidId = z.string().parse(request.params.bidId);
  const seen = z.object({
    amountUzs: z.number().int().optional(),
    truckId: z.string().nullable().optional(),
  }).parse(request.body ?? {});
  const user = request.user;
  if (!user) throw new HttpError(401, "Tizimga kirish talab qilinadi.");

  const trip = await prisma.$transaction(async (transaction) => {
    const cargo = await lockCargo(transaction, cargoId);
    if (cargo.ownerId !== user.id) throw new HttpError(403, "Faqat e'lon egasi taklifni tanlay oladi.");
    if (cargo.status !== CargoStatus.OPEN) throw new HttpError(409, "Yuk allaqachon band qilingan yoki yopilgan.");

    const bid = await transaction.bid.findFirst({
      where: { id: bidId, cargoId: cargo.id, status: BidStatus.PENDING, driver: activeUser },
    });
    if (!bid) throw new HttpError(404, "Faol taklif topilmadi.");
    // Haydovchi taklifini shu orada o'zgartirgan bo'lishi mumkin: reys faqat egasi ekranda ko'rgan narx va mashina bilan ochiladi.
    if ((seen.amountUzs !== undefined && seen.amountUzs !== bid.amountUzs)
      || (seen.truckId !== undefined && seen.truckId !== bid.truckId)) {
      throw new HttpError(409, "Taklif shu orada o'zgardi. Yangisini ko'rib, qayta tanlang.");
    }

    await transaction.cargo.update({ where: { id: cargo.id }, data: { status: CargoStatus.ASSIGNED } });
    await transaction.bid.updateMany({
      where: { cargoId: cargo.id, status: BidStatus.PENDING },
      data: { status: BidStatus.REJECTED },
    });
    await transaction.bid.update({ where: { id: bid.id }, data: { status: BidStatus.ACCEPTED } });

    if (bid.truckId) {
      const reservedTruck = await transaction.truck.updateMany({
        where: { id: bid.truckId, available: true },
        data: { available: false },
      });
      if (reservedTruck.count !== 1) {
        throw new HttpError(409, "Tanlangan transport boshqa reysga band qilingan.");
      }
    }

    return transaction.trip.create({
      data: {
        cargoId: cargo.id,
        bidId: bid.id,
        shipperId: cargo.ownerId,
        carrierId: bid.driverId,
        truckId: bid.truckId,
      },
      include: {
        cargo: true,
        bid: { include: { driver: { select: { id: true, name: true } }, truck: true } },
      },
    });
  });

  response.status(201).json({ trip });
}));

// Egasi o'z e'lonini bekor qiladi yoki qayta ochadi. Dispetcher birovning e'lonini olib tashlaydi yoki qaytaradi.
router.patch("/:id", asyncHandler(async (request, response) => {
  const cargoId = z.string().parse(request.params.id);
  const user = request.user;
  if (!user) throw new HttpError(401, "Tizimga kirish talab qilinadi.");
  const { status } = z.object({
    status: z.enum([CargoStatus.OPEN, CargoStatus.CANCELLED]),
  }).parse(request.body);

  const updated = await prisma.$transaction(async (transaction) => {
    const cargo = await lockCargo(transaction, cargoId);
    const owner = cargo.ownerId === user.id;
    if (!owner && user.role !== UserRole.DISPATCHER) throw new HttpError(403, "Faqat e'lon egasi uni o'zgartira oladi.");
    if (cargo.status === CargoStatus.ASSIGNED || cargo.status === CargoStatus.COMPLETED) {
      throw new HttpError(409, "Band qilingan yoki yakunlangan yukni o'zgartirib bo'lmaydi.");
    }
    if (owner && cargo.removedAt) throw new HttpError(409, "Bu e'lon qoidabuzarlik uchun olib tashlangan.");
    if (!owner && status === CargoStatus.OPEN && !cargo.removedAt) {
      throw new HttpError(403, "Faqat e'lon egasi uni o'zgartira oladi.");
    }

    if (status === CargoStatus.CANCELLED) {
      await transaction.bid.updateMany({
        where: { cargoId, status: BidStatus.PENDING },
        data: { status: BidStatus.REJECTED },
      });
    }
    const removedAt = !owner && status === CargoStatus.CANCELLED ? new Date() : null;
    return transaction.cargo.update({ where: { id: cargoId }, data: { status, removedAt } });
  });
  response.json({ cargo: updated });
}));

router.get("/:id", asyncHandler(async (request, response) => {
  const user = request.user;
  if (!user) throw new HttpError(401, "Tizimga kirish talab qilinadi.");
  const cargo = await prisma.cargo.findFirst({
    where: { AND: [{ id: z.string().parse(request.params.id) }, visibleCargos(user)] },
    include: cargoDetails(user),
  });
  if (!cargo) throw new HttpError(404, "Yuk e'loni topilmadi.");
  response.json({ cargo: withBidCount(cargo) });
}));

export { router as cargosRouter };
