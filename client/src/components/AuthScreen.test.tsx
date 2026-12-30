import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AuthScreen from "./AuthScreen";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AuthScreen", () => {
  it("does not offer dispatcher as a public registration role", () => {
    render(<AuthScreen onAuthenticated={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Ro‘yxatdan o‘tish" }));

    const roleSelect = screen.getByLabelText("Profil turi") as HTMLSelectElement;
    expect(Array.from(roleSelect.options, (option) => option.textContent)).not.toContain("Dispetcher");
  });

  it("asks for consent to the terms before registering and sends it", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ status: 201, ok: true, json: async () => ({ user: { id: "1" } }) });
    vi.stubGlobal("fetch", fetchMock);
    render(<AuthScreen onAuthenticated={vi.fn()} initialMode="register" />);

    const consent = screen.getByRole("checkbox") as HTMLInputElement;
    expect([consent.required, consent.checked]).toEqual([true, false]);
    fireEvent.click(consent);
    fireEvent.submit(consent.form!);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ acceptTerms: true });
  });
});
