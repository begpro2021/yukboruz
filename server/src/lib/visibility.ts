import { BidStatus, CargoStatus, type Prisma, TripStatus, UserRole } from "@prisma/client";

type Viewer = { id: string; role: UserRole };

/** Hisobi o'chmagan va dispetcher to'xtatmagan odam. */
export const activeUser = { deletedAt: null, suspendedAt: null } satisfies Prisma.UserWhereInput;

/** Kimlarning e'lonlari ko'rinadi. Ikki tomondan biri bloklagan bo'lsa, bir-birini ko'rmaydi; dispetcher hammani ko'radi. */
export function visibleOwners(viewer: Viewer): Prisma.UserWhereInput {
  if (viewer.role === UserRole.DISPATCHER) return { deletedAt: null };
  return {
    ...activeUser,
    blocksMade: { none: { blockedId: viewer.id } },
    blocksAbout: { none: { blockerId: viewer.id } },
  };
}

/** O'z yuklari, ochiq bozor va o'zi taklif bergan yuklar. Birovning band yoki yopilgan yuki ko'rinmaydi. */
export function visibleCargos(viewer: Viewer): Prisma.CargoWhereInput {
  if (viewer.role === UserRole.DISPATCHER) return {};
  return {
    OR: [
      { ownerId: viewer.id },
      {
        owner: visibleOwners(viewer),
        OR: [{ status: CargoStatus.OPEN }, { bids: { some: { driverId: viewer.id } } }],
      },
    ],
  };
}

// Takliflarni yuk egasi va dispetcher to'liq oladi, boshqalar faqat o'zinikini: birovning narxi bazadan chiqmaydi ham.
// Soni hammaga bir xil: nechta taklif borligi sir emas, narxi sir.
export function cargoDetails(viewer: Viewer) {
  const shownBids: Prisma.BidWhereInput = { OR: [{ status: BidStatus.ACCEPTED }, { driver: visibleOwners(viewer) }] };
  const ownBids: Prisma.BidWhereInput = { OR: [{ driverId: viewer.id }, { cargo: { ownerId: viewer.id } }] };
  return {
    owner: { select: { id: true, name: true, role: true } },
    bids: {
      where: viewer.role === UserRole.DISPATCHER ? shownBids : { AND: [shownBids, ownBids] },
      orderBy: { createdAt: "desc" },
      include: {
        driver: { select: { id: true, name: true } },
        truck: { select: { id: true, vehicle: true, plate: true, bodyType: true } },
      },
    },
    _count: { select: { bids: { where: shownBids } } },
  } satisfies Prisma.CargoInclude;
}

export function withBidCount<C extends { _count: { bids: number } }>({ _count, ...cargo }: C) {
  return { ...cargo, bidCount: _count.bids };
}

/** Davlat raqamini egasi va dispetcher ko'radi. Yuk egasiga u taklif va reysda ochiladi, begonaga ko'rinmaydi. */
export function shownTruck<T extends { ownerId: string; plate: string }>(truck: T, viewer: Viewer) {
  const open = truck.ownerId === viewer.id || viewer.role === UserRole.DISPATCHER;
  return { ...truck, plate: open ? truck.plate : null };
}

const party = { select: { id: true, name: true, phone: true, deletedAt: true } } satisfies Prisma.UserDefaultArgs;

export const tripDetails = {
  cargo: true,
  shipper: party,
  carrier: party,
  bid: { select: { amountUzs: true } },
  truck: { select: { vehicle: true, plate: true } },
} satisfies Prisma.TripInclude;

type Party = { id: string; name: string; phone: string; deletedAt: Date | null };

function shownParty({ deletedAt, ...person }: Party, phonesOpen: boolean) {
  return { ...person, phone: phonesOpen && !deletedAt ? person.phone : null, deleted: deletedAt !== null };
}

// Telefonlar faqat kelishuvdan keyin, ya'ni reys bor paytda ochiladi; bekor qilingan reysda yana yopiladi.
export function shareTripPhones<T extends { status: TripStatus; shipper: Party; carrier: Party }>(trip: T) {
  const phonesOpen = trip.status !== TripStatus.CANCELLED;
  return { ...trip, shipper: shownParty(trip.shipper, phonesOpen), carrier: shownParty(trip.carrier, phonesOpen) };
}
