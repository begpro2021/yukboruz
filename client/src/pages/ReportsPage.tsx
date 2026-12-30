import { useEffect, useState } from "react";
import { Flag } from "lucide-react";
import { reportReasons } from "../components/ReportForm";
import { roleNames } from "../components/Workspace";
import { api, jsonBody } from "../lib/api";
import { relativeDate } from "../lib/format";
import type { Report, ReportStatus } from "../types";

const tabs: { status: ReportStatus; label: string }[] = [
  { status: "NEW", label: "Yangi" },
  { status: "DONE", label: "Ko‘rib chiqilgan" },
];

/** Dispetcher shikoyatlarni ko'rib, e'lonni olib tashlaydi yoki hisobni to'xtatadi. */
export default function ReportsPage() {
  const [status, setStatus] = useState<ReportStatus>("NEW");
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [limit, setLimit] = useState(100);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  function show(next: ReportStatus) {
    setLoading(true);
    setReports([]);
    setError("");
    setNotice("");
    setStatus(next);
    setReloadKey((key) => key + 1);
  }

  useEffect(() => {
    let active = true;
    api<{ reports: Report[]; more: boolean }>(`/reports?status=${status}&limit=${limit}`).then((result) => {
      if (!active) return;
      setReports(result.reports);
      setMore(result.more);
    }).catch((requestError: unknown) => {
      if (active) setError(requestError instanceof Error ? requestError.message : "Shikoyatlarni yuklab bo'lmadi.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [status, limit, reloadKey]);

  async function change(path: string, body: unknown, done: string, question?: string) {
    if (question && !window.confirm(question)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(path, { method: "PATCH", body: jsonBody(body) });
      setNotice(done);
      setReloadKey((key) => key + 1);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Amalni bajarib bo'lmadi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page-stack">
      <div className="page-title-row">
        <div><p className="eyebrow">NAZORAT</p><h1>Shikoyatlar</h1><p>E'lonni olib tashlang yoki hisobni to‘xtating, keyin shikoyatni yoping.</p></div>
        <div className="market-count"><span>{reports.length}{more && "+"}</span> shikoyat</div>
      </div>
      <div className="report-tabs">
        {tabs.map((tab) => (
          <button type="button" key={tab.status} aria-pressed={status === tab.status} className={`button button-small ${status === tab.status ? "button-dark" : "button-outline"}`} onClick={() => show(tab.status)}>{tab.label}</button>
        ))}
      </div>
      {error && <div role="alert" className="inline-alert alert-error">{error}</div>}
      {notice && <div role="status" className="inline-alert alert-success">{notice}</div>}

      {loading ? <div className="loading-panel">Shikoyatlar yuklanmoqda...</div> : (
        <div className="cargo-list">
          {reports.map(({ id, reason, note, createdAt, reporter, target, cargo }) => (
            <article className="account-panel" key={id}>
              <h2>{reportReasons[reason]}</h2>
              {note && <p className="report-note">{note}</p>}
              <p>Kimdan: {reporter ? `${reporter.name}, ${reporter.phone}` : "kirmagan mehmon"} · {relativeDate(createdAt)}</p>
              <p>Kim ustidan: <strong>{target.name}</strong>, {roleNames[target.role]}, {target.phone}{target.suspendedAt && " (hisobi to‘xtatilgan)"}</p>
              {cargo && <p>{cargo.ownerId === target.id ? "E'loni" : "Boshqa odamning yuki bo‘yicha"}: {cargo.publicId}, {cargo.origin} → {cargo.destination}, {cargo.cargoName}{cargo.removedAt && " (olib tashlangan)"}</p>}
              <div className="report-actions">
                {cargo?.ownerId === target.id && cargo.status === "OPEN" && <button type="button" className="button button-outline button-small" disabled={busy} onClick={() => change(`/cargos/${cargo.id}`, { status: "CANCELLED" }, `${cargo.publicId} olib tashlandi.`, `${cargo.publicId} bozordan olib tashlansinmi?`)}>E'lonni olib tashlash</button>}
                {cargo?.ownerId === target.id && cargo.removedAt && <button type="button" className="button button-outline button-small" disabled={busy} onClick={() => change(`/cargos/${cargo.id}`, { status: "OPEN" }, `${cargo.publicId} bozorga qaytarildi.`)}>E'lonni qaytarish</button>}
                {target.role !== "DISPATCHER" && (target.suspendedAt
                  ? <button type="button" className="button button-outline button-small" disabled={busy} onClick={() => change(`/users/${target.id}`, { suspended: false }, `${target.name} hisobi qayta yoqildi.`)}>Hisobni qayta yoqish</button>
                  : <button type="button" className="button button-outline button-small" disabled={busy} onClick={() => change(`/users/${target.id}`, { suspended: true }, `${target.name} hisobi to‘xtatildi.`, `${target.name} hisobi to‘xtatilsinmi? U hamma qurilmada chiqib ketadi, e'lonlari bozordan yo‘qoladi.`)}>Hisobni to‘xtatish</button>)}
                {status === "NEW"
                  ? <button type="button" className="button button-dark button-small" disabled={busy} onClick={() => change(`/reports/${id}`, { status: "DONE" }, "Shikoyat yopildi.")}>Ko‘rib chiqildi</button>
                  : <button type="button" className="text-button" disabled={busy} onClick={() => change(`/reports/${id}`, { status: "NEW" }, "Shikoyat qayta ochildi.")}>Qayta ochish</button>}
              </div>
            </article>
          ))}
          {reports.length === 0 && <div className="empty-panel"><Flag size={23} /><strong>{status === "NEW" ? "Yangi shikoyat yo‘q" : "Ko‘rib chiqilgan shikoyat yo‘q"}</strong></div>}
          {more && limit < 500 && <button type="button" className="button button-outline" onClick={() => setLimit((size) => size + 100)}>Yana ko‘rsatish</button>}
        </div>
      )}
    </div>
  );
}
