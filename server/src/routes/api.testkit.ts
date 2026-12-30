import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

const password = "Sinov12345";

/** Haqiqiy PostgreSQL bilan ishlaydigan serverni ochadi va har odamning cookie'sini o'zi eslab turadi. */
export async function startApi(databaseUrl: string) {
  process.env.DATABASE_URL = databaseUrl;
  process.env.SESSION_SECRET ??= "test-secret-test-secret-test-secret-42";
  const { app } = await import("../app.js");
  const { prisma } = await import("../db.js");
  const server: Server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const cookies: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const phones: Record<string, string> = {};
  const run = String(Date.now()).slice(-8);

  async function call(who: string | null, method: string, path: string, body?: unknown) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(who && cookies[who] ? { Cookie: cookies[who] } : {}),
      },
      body: typeof body === "string" ? body : body ? JSON.stringify(body) : undefined,
    });
    const cookie = response.headers.get("set-cookie");
    if (who && cookie) cookies[who] = cookie.split(";")[0] ?? "";
    const text = await response.text();
    return { status: response.status, headers: response.headers, text, json: text ? JSON.parse(text) : null };
  }

  /** digit har odamga bittadan: telefon raqami shundan chiqadi. */
  async function register(who: string, role: "SHIPPER" | "DRIVER" | "FLEET" | "DISPATCHER", digit: number) {
    phones[who] = `+9989${digit}${run}`.slice(0, 13);
    const result = await call(who, "POST", "/auth/register", {
      phone: phones[who], password, name: `Sinov ${who}`, role: role === "DISPATCHER" ? "SHIPPER" : role, acceptTerms: true,
    });
    if (result.status !== 201) throw new Error(`${who} ro'yxatdan o'tmadi: ${result.status} ${result.text}`);
    ids[who] = result.json.user.id;
    if (role === "DISPATCHER") await prisma.user.update({ where: { id: ids[who] }, data: { role } });
  }

  async function postCargo(who: string, change: Record<string, unknown> = {}): Promise<string> {
    const { status, text, json } = await call(who, "POST", "/cargos", {
      origin: `Toshkent ${run}`, destination: "Samarqand", cargoName: "Maishiy texnika", bodyType: "Tent",
      weightTons: 20, volumeM3: 86, priceUzs: 3_600_000, dealMode: "AUCTION", ...change,
    });
    if (status !== 201) throw new Error(`Yuk joylanmadi: ${status} ${text}`);
    return json.cargo.id;
  }

  return { call, register, postCargo, prisma, cookies, ids, phones, password, run, close: () => { server.close(); } };
}

export type TestApi = Awaited<ReturnType<typeof startApi>>;
