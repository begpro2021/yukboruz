import { BidStatus, CargoStatus, Prisma, TripStatus } from "@prisma/client";
import { prisma } from "../db.js";
import { HttpError } from "../middleware/errors.js";

export const activeTripStatuses = [TripStatus.ASSIGNED, TripStatus.LOADING, TripStatus.IN_TRANSIT];

/** Odam kirgan hamma qurilmada chiqib ketadi. */
export function endSessions(transaction: Prisma.TransactionClient, userId: string) {
  return transaction.$executeRaw`DELETE FROM "user_sessions" WHERE "sess"->>'userId' = ${userId}`;
}

// Hisob o'chirilganda odamga tegishli hamma narsa o'chadi. Faqat yakunlangan yoki bekor bo'lgan reys yozuvi qoladi:
// u ikkinchi tomonning ham tarixi, shuning uchun unda bu odamning ismi, telefoni va mashinasi ko'rinmaydi.
export async function deleteAccount(id: string): Promise<void> {
  await prisma.$transaction(async (transaction) => {
    // Qator qulflanadi: shu payt kimdir bu odam bilan yangi reys boshlay olmaydi.
    await transaction.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${id} FOR UPDATE`;
    const activeTrip = await transaction.trip.findFirst({
      where: {
        status: { in: activeTripStatuses },
        OR: [{ shipperId: id }, { carrierId: id }, { truck: { ownerId: id } }],
      },
      select: { id: true },
    });
    if (activeTrip) throw new HttpError(409, "Faol reysingiz bor. Avval uni yakunlang yoki bekor qiling.");

    await transaction.bid.deleteMany({ where: { driverId: id, trip: { is: null } } });
    await transaction.bid.updateMany({ where: { driverId: id }, data: { note: null } });
    await transaction.cargo.deleteMany({ where: { ownerId: id, trips: { none: {} } } });
    await transaction.cargo.updateMany({ where: { ownerId: id, status: CargoStatus.OPEN }, data: { status: CargoStatus.CANCELLED } });
    await transaction.bid.updateMany({ where: { cargo: { ownerId: id }, status: BidStatus.PENDING }, data: { status: BidStatus.REJECTED } });
    await transaction.truck.deleteMany({ where: { ownerId: id } });
    await transaction.report.deleteMany({ where: { OR: [{ reporterId: id }, { targetId: id }] } });
    await transaction.block.deleteMany({ where: { OR: [{ blockerId: id }, { blockedId: id }] } });
    await endSessions(transaction, id);
    const trips = await transaction.trip.count({ where: { OR: [{ shipperId: id }, { carrierId: id }] } });
    if (trips === 0) {
      await transaction.user.delete({ where: { id } });
      return;
    }
    await transaction.user.update({
      where: { id },
      data: {
        name: "O'chirilgan hisob",
        phone: `deleted:${id}`,
        passwordHash: "-",
        termsAcceptedAt: null,
        deletedAt: new Date(),
      },
    });
  });
}
