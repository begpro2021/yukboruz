export type UserRole = "SHIPPER" | "DRIVER" | "FLEET" | "DISPATCHER";

export interface User {
  id: string;
  phone: string;
  name: string;
  role: UserRole;
}

export type CargoStatus = "OPEN" | "ASSIGNED" | "COMPLETED" | "CANCELLED";
export type TripStatus = "ASSIGNED" | "LOADING" | "IN_TRANSIT" | "DELIVERED" | "CANCELLED";

export interface Bid {
  id: string;
  amountUzs: number;
  note: string | null;
  status: "PENDING" | "ACCEPTED" | "REJECTED";
  driver: Pick<User, "id" | "name">;
  truck: { id: string; vehicle: string; plate: string | null; bodyType?: string } | null;
}

export interface Cargo {
  id: string;
  publicId: string;
  ownerId: string;
  origin: string;
  destination: string;
  cargoName: string;
  bodyType: string;
  weightTons: number;
  volumeM3: number;
  priceUzs: number;
  dealMode: "AUCTION" | "FIXED";
  status: CargoStatus;
  loadingAt: string | null;
  createdAt: string;
  /** Dispetcher qoidabuzarlik uchun olib tashlagan vaqti. */
  removedAt?: string | null;
  owner: Pick<User, "id" | "name" | "role">;
  /** Yuk egasi va dispetcherga hamma taklif, boshqalarga faqat o'zining taklifi keladi. */
  bids: Bid[];
  /** Jami takliflar soni. Eski server uni yubormaydi. */
  bidCount?: number;
}

export interface Truck {
  id: string;
  publicId: string;
  ownerId: string;
  vehicle: string;
  /** Begona mashinaning raqami yuborilmaydi. */
  plate: string | null;
  bodyType: string;
  capacityTons: number;
  volumeM3: number;
  currentCity: string;
  targetRoute: string;
  available: boolean;
  owner: Pick<User, "id" | "name" | "role">;
}

export type TripParty = Pick<User, "id" | "name"> & { phone?: string | null; deleted?: boolean };

export interface Trip {
  id: string;
  status: TripStatus;
  progressPct: number;
  cargo: Pick<Cargo, "id" | "publicId" | "origin" | "destination" | "cargoName" | "weightTons" | "loadingAt">;
  shipper: TripParty;
  carrier: TripParty;
  bid: { amountUzs: number };
  truck: { vehicle: string; plate: string } | null;
}

export type ReportReason = "FAKE" | "WRONG_INFO" | "OFFENSIVE" | "OTHER";
export type ReportStatus = "NEW" | "DONE";

export interface Report {
  id: string;
  reason: ReportReason;
  note: string | null;
  status: ReportStatus;
  createdAt: string;
  /** Mehmon yuborgan bo'lsa null. */
  reporter: Pick<User, "id" | "name" | "phone"> | null;
  target: User & { suspendedAt: string | null };
  cargo: (Pick<Cargo, "id" | "publicId" | "origin" | "destination" | "cargoName" | "status" | "ownerId"> & { removedAt: string | null }) | null;
}
