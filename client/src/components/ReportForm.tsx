import { useState, type FormEvent } from "react";
import { Flag } from "lucide-react";
import { api, jsonBody } from "../lib/api";
import type { ReportReason, User } from "../types";

export const reportReasons: Record<ReportReason, string> = {
  FAKE: "Soxta yoki aldov",
  WRONG_INFO: "Ma'lumot noto‘g‘ri",
  OFFENSIVE: "Haqorat yoki nojo‘ya matn",
  OTHER: "Boshqa sabab",
};

type Props = {
  person: Pick<User, "id" | "name">;
  cargoId?: string;
  onDone: (notice: string) => void;
};

/** Odam yoki uning e'loni ustidan shikoyat; shu yerning o'zida bloklash ham mumkin. */
export default function ReportForm({ person, cargoId, onDone }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(request: () => Promise<unknown>, notice: string) {
    setBusy(true);
    setError("");
    try {
      await request();
      onDone(notice);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Yuborib bo'lmadi.");
    } finally {
      setBusy(false);
    }
  }

  function report(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void run(() => api("/reports", {
      method: "POST",
      body: jsonBody({ cargoId, userId: person.id, reason: values.get("reason"), note: values.get("note") || undefined }),
    }), "Shikoyat yuborildi. Dispetcher ko‘rib chiqadi.");
  }

  function block() {
    if (!window.confirm(`${person.name} bloklansinmi? Bir-biringizning e'lonlaringiz ko‘rinmaydi, javob kutayotgan takliflar yopiladi. Boshlangan reys davom etadi.`)) return;
    void run(() => api(`/blocks/${person.id}`, { method: "PUT" }), `${person.name} bloklandi. Blokdan “Hisobim” bo‘limida chiqarasiz.`);
  }

  return (
    <details className="bid-compose report-compose">
      <summary><Flag size={13} /> Shikoyat yoki bloklash</summary>
      <form className="bid-form" onSubmit={report}>
        <label className="field"><span>Sabab</span><select name="reason" defaultValue="FAKE">{Object.entries(reportReasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="field bid-note"><span>Izoh (ixtiyoriy)</span><input name="note" maxLength={500} placeholder="Nima bo‘ldi?" /></label>
        <button type="submit" className="button button-dark button-small" disabled={busy}>Shikoyat yuborish</button>
        <button type="button" className="text-button cancel-link" disabled={busy} onClick={block}>Bu odamni bloklash</button>
      </form>
      {error && <div role="alert" className="inline-alert alert-error">{error}</div>}
    </details>
  );
}
