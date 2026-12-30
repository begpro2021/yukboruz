import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startApi, type TestApi } from "./api.testkit.js";

// Haqiqiy PostgreSQL kerak: TEST_DATABASE_URL berilmasa bu testlar o'tkazib yuboriladi.
const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)("kim nimani ko'radi", () => {
  let api: TestApi;
  let run = "";
  let cargoId = "";
  let tripId = "";
  const call: TestApi["call"] = (...input) => api.call(...input);

  beforeAll(async () => {
    api = await startApi(databaseUrl ?? "");
    run = api.run;
    await api.register("owner", "SHIPPER", 1);
    await api.register("driverA", "DRIVER", 2);
    await api.register("driverB", "DRIVER", 3);
    await api.register("fleet", "FLEET", 4);
    cargoId = await api.postCargo("owner");
    for (const [who, amountUzs] of [["driverA", 3_400_000], ["driverB", 3_550_000]] as const) {
      expect((await call(who, "POST", `/cargos/${cargoId}/bids`, { amountUzs })).status).toBe(201);
    }
  });

  afterAll(() => api?.close());

  it("mehmon ochiq yukni ko'radi, egasi va takliflarni ko'rmaydi", async () => {
    const list = await call(null, "GET", `/public/cargos?q=${run}`);
    expect(list.status).toBe(200);
    expect(list.json.cargos).toHaveLength(1);
    const one = await call(null, "GET", `/public/cargos/${cargoId}`);
    for (const cargo of [list.json.cargos[0], one.json.cargo]) {
      expect(cargo.priceUzs).toBe(3_600_000);
      for (const hidden of ["owner", "ownerId", "bids", "bidCount", "status"]) expect(cargo).not.toHaveProperty(hidden);
    }
  });

  it("mehmon qolgan hamma narsaga 401 oladi", async () => {
    for (const path of ["/cargos", `/cargos/${cargoId}`, "/trucks", "/trips"]) {
      expect((await call(null, "GET", path)).status).toBe(401);
    }
    expect((await call(null, "POST", `/cargos/${cargoId}/bids`, { amountUzs: 1 })).status).toBe(401);
  });

  it("haydovchi faqat o'z taklifini ko'radi, sonini esa to'liq", async () => {
    for (const path of [`/cargos?q=${run}`, `/cargos/${cargoId}`]) {
      const { json } = await call("driverB", "GET", path);
      const cargo = json.cargo ?? json.cargos[0];
      expect(cargo.bids.map((bid: { amountUzs: number }) => bid.amountUzs)).toEqual([3_550_000]);
      expect(cargo.bidCount).toBe(2);
    }
    const fleet = await call("fleet", "GET", `/cargos/${cargoId}`);
    expect(fleet.json.cargo.bids).toEqual([]);
    expect(fleet.text).not.toContain("3400000");
  });

  it("yuk egasi hamma taklifni ko'radi", async () => {
    const { json } = await call("owner", "GET", `/cargos/${cargoId}`);
    expect(json.cargo.bids).toHaveLength(2);
    expect(json.cargo.bidCount).toBe(2);
  });

  it("mine va bidding faqat o'ziga tegishlisini qaytaradi", async () => {
    expect((await call("owner", "GET", "/cargos?mine=true")).json.cargos).toHaveLength(1);
    expect((await call("driverA", "GET", "/cargos?mine=true")).json.cargos).toHaveLength(0);
    expect((await call("driverA", "GET", "/cargos?bidding=true")).json.cargos).toHaveLength(1);
    expect((await call("fleet", "GET", "/cargos?bidding=true")).json.cargos).toHaveLength(0);
  });

  it("telefon kelishuvdan oldin hech qayerda yo'q, keyin ikki tomonga ochiladi", async () => {
    const before = await call("driverA", "GET", `/cargos/${cargoId}`);
    expect(before.text).not.toContain("phone");
    const bids = (await call("owner", "GET", `/cargos/${cargoId}`)).json.cargo.bids as { id: string; amountUzs: number }[];
    const chosen = bids.find((bid) => bid.amountUzs === 3_400_000);
    expect((await call("owner", "POST", `/cargos/${cargoId}/bids/${chosen?.id}/accept`)).status).toBe(201);
    const owner = (await call("owner", "GET", "/trips")).json.trips[0];
    const driver = (await call("driverA", "GET", "/trips")).json.trips[0];
    tripId = owner.id;
    expect(owner.carrier.phone).toMatch(/^\+998/);
    expect(driver.shipper.phone).toMatch(/^\+998/);
    expect((await call("driverB", "GET", "/trips")).json.trips).toEqual([]);
  });

  it("tanlangan yuk mehmonga ko'rinmay qoladi", async () => {
    expect((await call(null, "GET", `/public/cargos/${cargoId}`)).status).toBe(404);
    expect((await call(null, "GET", `/public/cargos?q=${run}`)).json.cargos).toEqual([]);
  });

  it("begona reysni o'zgartira olmaydi, bekor bo'lsa telefon yopiladi", async () => {
    expect((await call("driverB", "PATCH", `/trips/${tripId}/status`, { status: "LOADING" })).status).toBe(403);
    const cancelled = await call("driverA", "PATCH", `/trips/${tripId}/status`, { status: "CANCELLED" });
    expect(cancelled.status).toBe(200);
    expect(cancelled.json.trip.shipper.phone).toBeNull();
    expect((await call("driverA", "GET", "/trips")).json.trips[0].shipper.phone).toBeNull();
  });
});
