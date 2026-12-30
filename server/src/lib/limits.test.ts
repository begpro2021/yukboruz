import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { afterAll, beforeAll, expect, test } from "vitest";
import { clientAddress, registerLimits } from "./limits.js";

let server: Server;
let base = "";
beforeAll(async () => {
  const app = express();
  app.set("trust proxy", 1);
  app.get("/address", (request, response) => { response.send(clientAddress(request)); });
  app.post("/register", registerLimits, (_request, response) => { response.status(400).end(); });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.close(); });

const address = async (forwarded: string) =>
  (await fetch(`${base}/address`, { headers: { "X-Forwarded-For": forwarded } })).text();

test("odamning o'z manzili ro'yxatdan olinadi, manzilga o'xshamagan yozuv esa tashlab yuboriladi", async () => {
  expect(await address("203.0.113.7, 198.51.100.9")).toBe("203.0.113.7");
  expect(await address("2001:db8:1:2:3:4:5:6, 198.51.100.9")).toBe("2001:db8:1:2");
  expect(await address(`${"x".repeat(3000)}, 198.51.100.9`)).toBe("198.51.100.9");
});

test("har safar boshqa manzil ko'rsatgan odam ham cheksiz hisob ocholmaydi, boshqalarga xalal bermaydi", async () => {
  const send = async (attempt: number, relay: string) => (await fetch(`${base}/register`, {
    method: "POST", headers: { "X-Forwarded-For": `10.0.${attempt >> 8}.${attempt & 255}, ${relay}` },
  })).status;
  const statuses = [];
  for (let attempt = 0; attempt < 301; attempt += 1) statuses.push(await send(attempt, "198.51.100.9"));
  expect(statuses.filter((status) => status === 400)).toHaveLength(300);
  expect(statuses.at(-1)).toBe(429);
  expect(await send(999, "198.51.100.10")).toBe(400);
});
