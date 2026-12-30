import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, expect, test, vi } from "vitest";
import { stayAwake } from "./awake.js";

let timer: NodeJS.Timeout | undefined;
afterEach(() => {
  clearInterval(timer);
  vi.restoreAllMocks();
});

test("server o'z manziliga qayta-qayta so'rov yuborib turadi", async () => {
  const seen: string[] = [];
  const server = createServer((request, response) => {
    seen.push(`${request.method} ${request.url} ${request.headers.cookie ?? "kukisiz"}`);
    response.end("{}");
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  timer = stayAwake(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, 20);
  await vi.waitFor(() => expect(seen.length).toBeGreaterThanOrEqual(3), { timeout: 5000 });
  expect(new Set(seen)).toEqual(new Set(["GET /api/v1/health kukisiz"]));
  clearInterval(timer);
  server.close();
});

test("so'rov yetib bormasa server yiqilmaydi va keyingisini yuboraveradi", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const lost = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("tarmoq yo'q"));
  timer = stayAwake("http://127.0.0.1:9", 20);
  await vi.waitFor(() => expect(lost.mock.calls.length).toBeGreaterThanOrEqual(3), { timeout: 5000 });
  expect(log).toHaveBeenCalledWith("Server o'ziga so'rov yubora olmadi:", "tarmoq yo'q");
});
