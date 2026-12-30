import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Cargo, Trip, User } from "../types";
import AccountPage from "./AccountPage";
import CargosPage from "./CargosPage";
import ReportsPage from "./ReportsPage";
import TripsPage from "./TripsPage";

const driver: User = { id: "haydovchi", phone: "+998900000002", name: "Haydovchi", role: "DRIVER" };
const dispatcher: User = { id: "dispetcher", phone: "+998900000004", name: "Dispetcher", role: "DISPATCHER" };

const cargo: Cargo = {
  id: "yuk", publicId: "YUK-1", ownerId: "ega", origin: "Toshkent", destination: "Samarqand", cargoName: "Texnika",
  bodyType: "Tent", weightTons: 20, volumeM3: 86, priceUzs: 3_600_000, dealMode: "AUCTION", status: "OPEN", loadingAt: null,
  createdAt: new Date().toISOString(), owner: { id: "ega", name: "Yuk egasi", role: "SHIPPER" }, bidCount: 1,
  bids: [{ id: "taklif", amountUzs: 3_500_000, note: "Ertaga", status: "PENDING", driver: { id: driver.id, name: driver.name }, truck: null }],
};

let answers: Record<string, unknown>;
/** Berilsa o'zgartiruvchi so'rovlar shu xato bilan qaytadi. */
let refusal: { status: number; error: string } | undefined;
const sent: { method: string; path: string; body: unknown }[] = [];

beforeEach(() => {
  sent.length = 0;
  refusal = undefined;
  answers = { "/trucks": { trucks: [] }, "/blocks": { users: [] } };
  vi.stubGlobal("confirm", vi.fn(() => true));
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace("/api/v1", "").split("?")[0]!;
    const method = init.method ?? "GET";
    if (method !== "GET") sent.push({ method, path, body: init.body ? JSON.parse(String(init.body)) : undefined });
    if (method !== "GET" && refusal) return { ok: false, status: refusal.status, json: async () => ({ error: refusal!.error }) };
    const answer = method === "GET" ? answers[path] : undefined;
    return { ok: true, status: answer ? 200 : 204, json: async () => answer };
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CargosPage", () => {
  it("offers the driver to change or withdraw an offer already sent", async () => {
    answers["/cargos"] = { cargos: [cargo], more: false };
    render(<CargosPage user={driver} />);

    const price = await screen.findByLabelText("Narx, so‘m") as HTMLInputElement;
    expect(price.value).toBe("3500000");
    fireEvent.change(price, { target: { value: "3400000" } });
    fireEvent.submit(price.form!);
    await waitFor(() => expect(sent).toEqual([{ method: "POST", path: "/cargos/yuk/bids", body: { amountUzs: 3_400_000, note: "Ertaga" } }]));

    fireEvent.click(await screen.findByRole("button", { name: "Taklifni qaytarib olish" }));
    await waitFor(() => expect(sent[1]).toMatchObject({ method: "DELETE", path: "/cargos/yuk/bids/mine" }));
  });

  it("accepts an offer together with the price and truck the owner has seen", async () => {
    const owner: User = { id: "ega", phone: "+998900000001", name: "Yuk egasi", role: "SHIPPER" };
    const truck = { id: "mashina", vehicle: "Volvo", plate: "01 A 123 BC" };
    answers["/cargos"] = { cargos: [{ ...cargo, bids: [{ ...cargo.bids[0]!, truck }] }], more: false };
    render(<CargosPage user={owner} />);

    fireEvent.click(await screen.findByRole("button", { name: "Tanlash" }));
    await waitFor(() => expect(sent).toEqual([{ method: "POST", path: "/cargos/yuk/bids/taklif/accept", body: { amountUzs: 3_500_000, truckId: "mashina" } }]));
  });

  it("shows the changed offer when the driver was faster, so the second try is about the new price", async () => {
    const owner: User = { id: "ega", phone: "+998900000001", name: "Yuk egasi", role: "SHIPPER" };
    answers["/cargos"] = { cargos: [cargo], more: false };
    render(<CargosPage user={owner} />);
    const choose = await screen.findByRole("button", { name: "Tanlash" });

    answers["/cargos"] = { cargos: [{ ...cargo, bids: [{ ...cargo.bids[0]!, amountUzs: 3_900_000 }] }], more: false };
    refusal = { status: 409, error: "Taklif shu orada o'zgardi." };
    fireEvent.click(choose);
    await screen.findByText(/3.900.000/);
    expect(screen.getByRole("alert").textContent).toBe("Taklif shu orada o'zgardi.");

    refusal = undefined;
    fireEvent.click(screen.getByRole("button", { name: "Tanlash" }));
    await waitFor(() => expect(sent.at(-1)!.body).toEqual({ amountUzs: 3_900_000, truckId: null }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("lets the dispatcher take a listing down instead of reporting it", async () => {
    answers["/cargos"] = { cargos: [cargo], more: false };
    render(<CargosPage user={dispatcher} />);

    fireEvent.click(await screen.findByRole("button", { name: "E'lonni olib tashlash" }));
    await waitFor(() => expect(sent).toEqual([{ method: "PATCH", path: "/cargos/yuk", body: { status: "CANCELLED" } }]));
    expect(screen.queryByText("Shikoyat yoki bloklash")).toBeNull();
  });
});

describe("TripsPage", () => {
  const trip: Trip = {
    id: "reys", status: "IN_TRANSIT", progressPct: 60, cargo, bid: { amountUzs: 3_500_000 }, truck: null,
    shipper: { id: "ega", name: "Yuk egasi", phone: "+998900000001", deleted: false },
    carrier: { id: driver.id, name: driver.name, phone: driver.phone, deleted: false },
  };

  it("keeps cancelling a trip on the road for the dispatcher only", async () => {
    answers["/trips"] = { trips: [trip], more: false };
    render(<TripsPage user={driver} />);
    await screen.findByText("Tashuvchi: Haydovchi", { exact: false });
    expect(screen.queryByRole("button", { name: "Bekor qilish" })).toBeNull();
    cleanup();

    render(<TripsPage user={dispatcher} />);
    fireEvent.click(await screen.findByRole("button", { name: "Bekor qilish" }));
    await waitFor(() => expect(sent).toEqual([{ method: "PATCH", path: "/trips/reys/status", body: { status: "CANCELLED" } }]));
  });
});

describe("AccountPage", () => {
  it("deletes the account only with the password", async () => {
    const onDeleted = vi.fn();
    render(<AccountPage user={driver} onLogout={vi.fn()} onDeleted={onDeleted} />);

    const password = screen.getByLabelText("Parolingiz") as HTMLInputElement;
    expect(password.required).toBe(true);
    fireEvent.change(password, { target: { value: "sinov" } });
    fireEvent.submit(password.form!);
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(sent).toEqual([{ method: "POST", path: "/auth/delete-account", body: { password: "sinov" } }]);
  });
});

describe("ReportsPage", () => {
  const report = (target: User) => ({
    id: "shikoyat", reason: "FAKE", note: null, status: "NEW", createdAt: new Date().toISOString(), reporter: null,
    target: { ...target, suspendedAt: null }, cargo: { ...cargo, removedAt: null },
  });

  it("lets the dispatcher act on the listing and on the person", async () => {
    answers["/reports"] = { more: false, reports: [report({ ...driver, id: "ega" })] };
    render(<ReportsPage />);

    await screen.findByText("kirmagan mehmon", { exact: false });
    fireEvent.click(screen.getByRole("button", { name: "E'lonni olib tashlash" }));
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ path: "/cargos/yuk", body: { status: "CANCELLED" } }));
    fireEvent.click(await screen.findByRole("button", { name: "Hisobni to‘xtatish" }));
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ path: "/users/ega", body: { suspended: true } }));
    fireEvent.click(await screen.findByRole("button", { name: "Ko‘rib chiqildi" }));
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ path: "/reports/shikoyat", body: { status: "DONE" } }));
  });

  it("never offers to take down a listing that belongs to somebody else", async () => {
    answers["/reports"] = { more: false, reports: [report(driver)] };
    render(<ReportsPage />);

    await screen.findByText("Boshqa odamning yuki bo‘yicha", { exact: false });
    expect(screen.getByRole("button", { name: "Hisobni to‘xtatish" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "E'lonni olib tashlash" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Yangi" }));
    await screen.findByText("Boshqa odamning yuki bo‘yicha", { exact: false });
  });
});
