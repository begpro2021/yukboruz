import bcrypt from "bcryptjs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startApi, type TestApi } from "./api.testkit.js";

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)("xavfsizlik va hisob", () => {
  let api: TestApi;
  const call: TestApi["call"] = (...input) => api.call(...input);
  const offer = (who: string, cargoId: string, amountUzs: number, more = {}) =>
    call(who, "POST", `/cargos/${cargoId}/bids`, { amountUzs, ...more });
  const inMarket = async (who: string | null, cargoId: string) => {
    const { json } = await call(who, "GET", `${who ? "/cargos?status=OPEN&" : "/public/cargos?"}q=${api.run}&limit=500`);
    return (json.cargos as { id: string }[]).some((cargo) => cargo.id === cargoId);
  };
  const truck = (plate: string) => ({
    vehicle: "MAN TGX", plate, bodyType: "Tent", capacityTons: 22, volumeM3: 90, currentCity: "Toshkent", targetRoute: "Samarqand",
  });

  beforeAll(async () => {
    api = await startApi(databaseUrl ?? "");
    await api.register("owner", "SHIPPER", 5);
    await api.register("driver", "DRIVER", 6);
    await api.register("rival", "DRIVER", 7);
    await api.register("dispatcher", "DISPATCHER", 8);
  });

  afterAll(() => api?.close());

  it("shartlarga rozilik berilmasa hisob ochilmaydi, berilsa vaqti saqlanadi", async () => {
    const refused = await call(null, "POST", "/auth/register", {
      phone: "+998991112233", password: api.password, name: "Rozi emas", role: "DRIVER",
    });
    expect(refused.status).toBe(400);
    const owner = await api.prisma.user.findUniqueOrThrow({ where: { id: api.ids.owner } });
    expect(owner.termsAcceptedAt).toBeInstanceOf(Date);
  });

  it("ro'yxatdan o'tganda oldingi sessiya raqami qolmaydi, cookie 30 kunga yangilanib turadi", async () => {
    const planted = api.cookies.rival ?? "";
    api.cookies.newcomer = planted;
    await api.register("newcomer", "DRIVER", 9);
    expect(api.cookies.newcomer).not.toBe(planted);
    api.cookies.stranger = planted;
    expect((await call("stranger", "GET", "/auth/me")).status).toBe(401);
    await call("rival", "POST", "/auth/login", { phone: api.phones.rival, password: api.password });
    const again = await call("rival", "GET", "/auth/me");
    const expires = Date.parse(/Expires=([^;]+)/.exec(again.headers.get("set-cookie") ?? "")?.[1] ?? "");
    expect((expires - Date.now()) / 86_400_000).toBeGreaterThan(29);
  });

  it("bitta yukka bitta faol taklif: qayta yuborsa narxi yangilanadi, qaytarib olsa bo'ladi", async () => {
    const cargoId = await api.postCargo("owner");
    const first = await offer("driver", cargoId, 340_000);
    const second = await offer("driver", cargoId, 3_400_000, { note: "Narx xato ketgan edi" });
    expect([first.status, second.status]).toEqual([201, 200]);
    expect(second.json.bid.id).toBe(first.json.bid.id);
    const all = await Promise.all(Array.from({ length: 6 }, (_, index) => offer("rival", cargoId, 3_500_000 + index)));
    expect(all.filter((result) => result.status === 201)).toHaveLength(1);
    const seen = (await call("owner", "GET", `/cargos/${cargoId}`)).json.cargo;
    expect(seen.bidCount).toBe(2);
    expect(seen.bids.map((bid: { amountUzs: number }) => bid.amountUzs)).toContain(3_400_000);
    expect((await call("driver", "DELETE", `/cargos/${cargoId}/bids/mine`)).status).toBe(204);
    expect((await call("driver", "DELETE", `/cargos/${cargoId}/bids/mine`)).status).toBe(404);
    expect((await call("owner", "GET", `/cargos/${cargoId}`)).json.cargo.bidCount).toBe(1);
  });

  it("egasi tanlayotganda taklif o'zgargan bo'lsa, reys eski narx o'rniga yangisida ochilib ketmaydi", async () => {
    const cargoId = await api.postCargo("owner");
    const offer = (amountUzs: number) => call("driver", "POST", `/cargos/${cargoId}/bids`, { amountUzs });
    const { json } = await offer(3_000_000);
    await offer(5_000_000);
    const accept = (seen: object) => call("owner", "POST", `/cargos/${cargoId}/bids/${json.bid.id}/accept`, seen);
    expect((await accept({ amountUzs: 3_000_000, truckId: null })).status).toBe(409);
    expect((await accept({ amountUzs: 5_000_000, truckId: "boshqa-mashina" })).status).toBe(409);
    const cargo = await api.prisma.cargo.findUniqueOrThrow({ where: { id: cargoId }, include: { trips: true, bids: true } });
    expect([cargo.status, cargo.trips.length, cargo.bids[0]?.status]).toEqual(["OPEN", 0, "PENDING"]);
    const accepted = await accept({ amountUzs: 5_000_000, truckId: null });
    expect(accepted.status).toBe(201);
    await call("driver", "PATCH", `/trips/${accepted.json.trip.id}/status`, { status: "CANCELLED" });
  });

  it("yuk bekor bo'lsa takliflar yopiladi va qayta ochilganda tirilmaydi", async () => {
    const cargoId = await api.postCargo("owner");
    const { json } = await offer("driver", cargoId, 3_000_000);
    expect((await call("owner", "PATCH", `/cargos/${cargoId}`, { status: "CANCELLED" })).status).toBe(200);
    const mine = (await call("driver", "GET", "/cargos?bidding=true")).json.cargos.find((cargo: { id: string }) => cargo.id === cargoId);
    expect([mine.status, mine.bids[0].status]).toEqual(["CANCELLED", "REJECTED"]);
    expect((await call("owner", "PATCH", `/cargos/${cargoId}`, { status: "OPEN" })).status).toBe(200);
    expect((await call("owner", "POST", `/cargos/${cargoId}/bids/${json.bid.id}/accept`)).status).toBe(404);
  });

  it("tanlov va bekor qilish bir vaqtda kelsa, faqat bittasi o'tadi", async () => {
    for (let round = 0; round < 6; round += 1) {
      const cargoId = await api.postCargo("owner");
      const { json } = await offer("driver", cargoId, 3_000_000);
      const [accepted, cancelled] = await Promise.all([
        call("owner", "POST", `/cargos/${cargoId}/bids/${json.bid.id}/accept`),
        call("owner", "PATCH", `/cargos/${cargoId}`, { status: "CANCELLED" }),
      ]);
      const cargo = await api.prisma.cargo.findUniqueOrThrow({ where: { id: cargoId }, include: { trips: true } });
      expect([[201, 409, "ASSIGNED", 1], [409, 200, "CANCELLED", 0]])
        .toContainEqual([accepted.status, cancelled.status, cargo.status, cargo.trips.length]);
      if (accepted.status === 201) await call("driver", "PATCH", `/trips/${accepted.json.trip.id}/status`, { status: "CANCELLED" });
    }
  });

  it("bitta so'rov kaliti bilan ikki marta yuborilgan e'lon bitta bo'lib qoladi", async () => {
    const requestId = `sinov-${api.run}`;
    const cargoId = await api.postCargo("owner", { requestId });
    const again = await call("owner", "POST", "/cargos", {
      origin: "Toshkent", destination: "Samarqand", cargoName: "Maishiy texnika", bodyType: "Tent",
      weightTons: 20, volumeM3: 86, priceUzs: 3_900_000, requestId,
    });
    expect([again.status, again.json.cargo.id, again.json.cargo.priceUzs]).toEqual([200, cargoId, 3_900_000]);
  });

  it("begona mashinaning davlat raqami ko'rinmaydi va u bo'yicha topilmaydi", async () => {
    const plate = `01 A ${api.run.slice(-3)} BC`;
    expect((await call("rival", "POST", "/trucks", truck(plate.toLowerCase()))).json.truck.plate).toBe(plate);
    expect((await call("rival", "POST", "/trucks", truck(plate.replaceAll(" ", "")))).status).toBe(409);
    const seen = (await call("owner", "GET", "/trucks?limit=500")).json.trucks as { ownerId: string; plate: string | null }[];
    expect(seen.find((item) => item.ownerId === api.ids.rival)?.plate).toBeNull();
    const search = `/trucks?q=${encodeURIComponent(plate)}`;
    expect((await call("owner", "GET", search)).json.trucks).toEqual([]);
    expect((await call("rival", "GET", search)).json.trucks[0].plate).toBe(plate);
    expect((await call("dispatcher", "GET", search)).json.trucks[0].plate).toBe(plate);

    const truckId = (await call("rival", "GET", search)).json.trucks[0].id;
    await call("rival", "PATCH", `/trucks/${truckId}`, { available: false });
    const shown = async (who: string) => ((await call(who, "GET", "/trucks?limit=500")).json.trucks as { id: string }[]).some(({ id }) => id === truckId);
    expect([await shown("owner"), await shown("rival"), await shown("dispatcher")], "band mashina begonaga ko'rinmaydi").toEqual([false, true, true]);
    await call("rival", "PATCH", `/trucks/${truckId}`, { available: true });
    expect(await shown("owner")).toBe(true);
  });

  it("ro'yxat so'ralgan sonda kesiladi va davomi borligi aytiladi", async () => {
    const short = await call("owner", "GET", "/cargos?mine=true&limit=1");
    expect([short.json.cargos.length, short.json.more]).toEqual([1, true]);
    expect((await call("owner", "GET", "/cargos?mine=true&limit=500")).json.more).toBe(false);
    expect((await call("owner", "GET", "/cargos?limit=0")).status).toBe(400);
  });

  it("shikoyat dispetcherga boradi, takrori ko'paymaydi", async () => {
    const cargoId = await api.postCargo("owner");
    const about = { cargoId, reason: "FAKE" };
    expect((await call("driver", "POST", "/reports", { ...about, note: "Bunday yuk yo'q" })).status).toBe(204);
    expect((await call("driver", "POST", "/reports", { ...about, reason: "OFFENSIVE" })).status).toBe(204);
    expect((await call("owner", "POST", "/reports", { cargoId, userId: api.ids.driver, reason: "OTHER" })).status).toBe(204);
    // Uchinchisi izohsiz: oldingi mehmonlarning izohi o'chib ketmasligi kerak.
    for (const note of ["Birinchi mehmon", "Ikkinchi mehmon", undefined]) {
      expect((await call(null, "POST", `/public/cargos/${cargoId}/report`, { reason: "WRONG_INFO", note })).status).toBe(204);
    }
    expect((await call("owner", "POST", "/reports", about)).status).toBe(400);
    expect((await call("driver", "POST", "/reports", { reason: "FAKE" })).status).toBe(400);
    expect((await call("driver", "GET", "/reports")).status).toBe(403);

    const reports = (await call("dispatcher", "GET", "/reports?limit=500")).json.reports
      .filter((report: { cargo: { id: string } | null }) => report.cargo?.id === cargoId);
    expect(reports[0].cargo.ownerId).toBe(api.ids.owner);
    expect(reports.map((report: { note: string | null }) => report.note)).toEqual(["Birinchi mehmon\nIkkinchi mehmon", null, "Bunday yuk yo'q"]);
    expect(reports.map((report: { reason: string; reporter: { id: string } | null; target: { id: string } }) =>
      [report.reason, report.reporter?.id ?? "mehmon", report.target.id])).toEqual([
      ["WRONG_INFO", "mehmon", api.ids.owner],
      ["OTHER", api.ids.owner, api.ids.driver],
      ["OFFENSIVE", api.ids.driver, api.ids.owner],
    ]);
    expect((await call("dispatcher", "PATCH", `/reports/${reports[0].id}`, { status: "DONE" })).status).toBe(204);
    const waiting = (await call("dispatcher", "GET", "/reports?limit=500")).json.reports as { id: string }[];
    expect(waiting.some((report) => report.id === reports[0].id)).toBe(false);
  });

  it("dispetcher olib tashlagan e'lon bozordan ketadi, egasi uni ko'radi, lekin ocholmaydi", async () => {
    const cargoId = await api.postCargo("owner");
    expect((await call("driver", "PATCH", `/cargos/${cargoId}`, { status: "CANCELLED" })).status).toBe(403);
    expect((await call("dispatcher", "PATCH", `/cargos/${cargoId}`, { status: "CANCELLED" })).status).toBe(200);
    expect([await inMarket("driver", cargoId), await inMarket(null, cargoId)]).toEqual([false, false]);
    const mine = (await call("owner", "GET", "/cargos?mine=true&limit=500")).json.cargos as { id: string; removedAt: string | null }[];
    expect(mine.find((cargo) => cargo.id === cargoId)?.removedAt).toBeTruthy();
    expect((await call("owner", "PATCH", `/cargos/${cargoId}`, { status: "OPEN" })).status).toBe(409);
    expect((await call("dispatcher", "PATCH", `/cargos/${cargoId}`, { status: "OPEN" })).status).toBe(200);
    expect(await inMarket(null, cargoId)).toBe(true);
    await call("owner", "PATCH", `/cargos/${cargoId}`, { status: "CANCELLED" });
    expect((await call("dispatcher", "PATCH", `/cargos/${cargoId}`, { status: "OPEN" })).status).toBe(403);
  });

  it("bloklangan odam bilan ikkalasi bir-birini ko'rmaydi", async () => {
    const cargoId = await api.postCargo("owner");
    await offer("driver", cargoId, 3_100_000, { note: "Xunuk gap" });
    expect((await call("owner", "PUT", `/blocks/${api.ids.owner}`)).status).toBe(400);
    expect((await call("owner", "PUT", `/blocks/${api.ids.driver}`)).status).toBe(204);
    expect((await call("owner", "PUT", `/blocks/${api.ids.driver}`)).status).toBe(204);

    const seen = await call("owner", "GET", `/cargos/${cargoId}`);
    expect([seen.json.cargo.bidCount, seen.text.includes("Xunuk gap")]).toEqual([0, false]);
    expect([await inMarket("driver", cargoId), await inMarket("rival", cargoId)]).toEqual([false, true]);
    expect((await call("driver", "GET", `/cargos/${cargoId}`)).status).toBe(404);
    expect((await offer("driver", cargoId, 3_000_000)).status).toBe(404);
    expect((await call("owner", "GET", "/blocks")).json.users.map((user: { id: string }) => user.id)).toEqual([api.ids.driver]);
    expect((await call("driver", "GET", "/blocks")).json.users).toEqual([]);

    expect((await call("owner", "DELETE", `/blocks/${api.ids.driver}`)).status).toBe(204);
    expect(await inMarket("driver", cargoId)).toBe(true);
    expect((await offer("driver", cargoId, 3_000_000)).status).toBe(201);
  });

  it("to'xtatilgan odam chiqib ketadi, kira olmaydi va e'lonlari yo'qoladi; qaytarilsa hammasi joyida", async () => {
    const cargoId = await api.postCargo("owner");
    const suspend = (who: string, suspended: boolean) => call("dispatcher", "PATCH", `/users/${api.ids[who]}`, { suspended });
    expect((await call("driver", "PATCH", `/users/${api.ids.owner}`, { suspended: true })).status).toBe(403);
    expect((await suspend("dispatcher", true)).status).toBe(403);
    expect((await suspend("owner", true)).status).toBe(204);
    expect((await call("owner", "GET", "/auth/me")).status).toBe(401);
    const login = () => call("owner", "POST", "/auth/login", { phone: api.phones.owner, password: api.password });
    expect((await login()).status).toBe(403);
    expect([await inMarket(null, cargoId), await inMarket("driver", cargoId)]).toEqual([false, false]);
    expect((await offer("driver", cargoId, 3_000_000)).status).toBe(404);
    expect((await suspend("owner", false)).status).toBe(204);
    expect((await login()).status).toBe(200);
    expect(await inMarket(null, cargoId)).toBe(true);
  });

  it("hisob faqat to'g'ri parol bilan va faol reys bo'lmasa o'chadi; ikkinchi tomonda reys tarixi ismsiz qoladi", async () => {
    const plate = `10 D ${api.run.slice(-3)} EF`;
    const { json: added } = await call("driver", "POST", "/trucks", truck(plate));
    const cargoId = await api.postCargo("owner");
    const { json } = await offer("driver", cargoId, 3_200_000, { truckId: added.truck.id, note: "Shaxsiy izoh" });
    const { json: accepted } = await call("owner", "POST", `/cargos/${cargoId}/bids/${json.bid.id}/accept`);
    const step = (who: string, status: string) => call(who, "PATCH", `/trips/${accepted.trip.id}/status`, { status });
    const remove = (password: string) => call("driver", "POST", "/auth/delete-account", { password });

    expect((await remove("NotogriParol")).status).toBe(403);
    expect((await call("driver", "GET", "/auth/me")).status).toBe(200);
    expect((await remove(api.password)).status).toBe(409);
    expect((await call("driver", "DELETE", `/trucks/${added.truck.id}`)).status).toBe(409);
    await step("driver", "LOADING");
    await step("driver", "IN_TRANSIT");
    expect((await step("driver", "CANCELLED")).status).toBe(409);
    expect((await step("driver", "DELIVERED")).status).toBe(200);

    const other = await api.postCargo("owner");
    await offer("driver", other, 3_000_000);
    expect((await remove(api.password)).status).toBe(204);
    expect((await call("driver", "GET", "/auth/me")).status).toBe(401);
    expect((await call("driver", "POST", "/auth/login", { phone: api.phones.driver, password: api.password })).status).toBe(401);

    const history = await call("owner", "GET", "/trips?limit=500");
    const trip = history.json.trips.find((item: { id: string }) => item.id === accepted.trip.id);
    expect([trip.carrier.deleted, trip.carrier.phone, trip.truck, trip.cargo.status]).toEqual([true, null, null, "COMPLETED"]);
    for (const trace of [api.phones.driver ?? "", plate, "Sinov driver"]) expect(history.text).not.toContain(trace);
    expect((await call("owner", "GET", `/cargos/${other}`)).json.cargo.bidCount).toBe(0);
    expect((await call("owner", "GET", `/cargos/${cargoId}`)).text).not.toContain("Shaxsiy izoh");
    await api.register("driver", "DRIVER", 6);
  });

  it("yuk egasi hisobini o'chirsa, reyssiz e'lonlari bilan birga ketadi", async () => {
    const cargoId = await api.postCargo("owner");
    await offer("rival", cargoId, 3_000_000);
    expect((await call("owner", "POST", "/auth/delete-account", { password: api.password })).status).toBe(204);
    expect(await api.prisma.cargo.findUnique({ where: { id: cargoId } })).toBeNull();
    expect(await api.prisma.report.count({ where: { targetId: api.ids.owner } })).toBe(0);
    expect((await call("rival", "GET", "/cargos?bidding=true")).status).toBe(200);
  });

  it("reysi yo'q odam hisobini o'chirsa, bazada undan qator ham qolmaydi va raqami qayta ishlaydi", async () => {
    await api.register("leaver", "DRIVER", 0);
    const id = api.ids.leaver ?? "";
    expect((await call("leaver", "POST", "/auth/delete-account", { password: api.password })).status).toBe(204);
    expect(await api.prisma.user.findUnique({ where: { id } })).toBeNull();
    await api.register("leaver", "DRIVER", 0);
    expect(api.ids.leaver).not.toBe(id);
  });

  it("yo'ldagi reysni faqat dispetcher bekor qiladi, transport bo'shaydi", async () => {
    const { json: added } = await call("driver", "POST", "/trucks", truck(`20 G ${api.run.slice(-3)} HJ`));
    const cargoId = await api.postCargo("dispatcher");
    const { json } = await offer("driver", cargoId, 3_200_000, { truckId: added.truck.id });
    const { json: accepted } = await call("dispatcher", "POST", `/cargos/${cargoId}/bids/${json.bid.id}/accept`);
    const step = (who: string, status: string) => call(who, "PATCH", `/trips/${accepted.trip.id}/status`, { status });
    await step("driver", "LOADING");
    await step("driver", "IN_TRANSIT");
    expect((await step("driver", "CANCELLED")).status).toBe(409);
    expect((await step("dispatcher", "CANCELLED")).status).toBe(200);
    expect((await api.prisma.truck.findUniqueOrThrow({ where: { id: added.truck.id } })).available).toBe(true);
    expect((await call("driver", "DELETE", `/trucks/${added.truck.id}`)).status).toBe(204);
  });

  it("parolni ketma-ket terib topib bo'lmaydi, boshqa raqam esa bemalol kiradi", async () => {
    const guess = () => call(null, "POST", "/auth/login", { phone: api.phones.rival, password: "NotogriParol" });
    const statuses = [];
    for (let attempt = 0; attempt < 11; attempt += 1) statuses.push((await guess()).status);
    expect(statuses).toEqual([...Array(10).fill(401), 429]);
    expect((await call("newcomer", "POST", "/auth/login", { phone: api.phones.newcomer, password: api.password })).status).toBe(200);
  });

  it("README'dagi namuna hisobi bilan jonli serverda kirib bo'lmaydi", async () => {
    const demo = { phone: "+998900000004", password: "Demo1234!" };
    const passwordHash = await bcrypt.hash(demo.password, 4);
    await api.prisma.user.upsert({
      where: { phone: demo.phone },
      update: { passwordHash },
      create: { phone: demo.phone, name: "Namuna", role: "DISPATCHER", passwordHash },
    });
    const signIn = async () => (await call(null, "POST", "/auth/login", demo)).status;
    expect(await signIn()).toBe(200);
    vi.stubEnv("NODE_ENV", "production");
    expect(await signIn()).toBe(401);
    vi.unstubAllEnvs();
    await api.prisma.user.delete({ where: { phone: demo.phone } });
  });

  it("buzuq so'rov 500 emas, 400 qaytaradi", async () => {
    expect((await call(null, "POST", "/auth/login", "{buzuq")).status).toBe(400);
    expect((await call(null, "GET", "/public/cargos?q=%00")).status).toBe(400);
    const cargoId = await api.postCargo("dispatcher", { cargoName: "Mebel\u0000 to'plami" });
    expect((await call("dispatcher", "GET", `/cargos/${cargoId}`)).json.cargo.cargoName).toBe("Mebel to'plami");
  });
});
