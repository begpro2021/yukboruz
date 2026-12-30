import { useEffect, useState, type FormEvent } from "react";
import { LogOut } from "lucide-react";
import LegalLinks from "../components/LegalLinks";
import { roleNames } from "../components/Workspace";
import { api, jsonBody } from "../lib/api";
import type { User } from "../types";

type Props = { user: User; onLogout: () => void; onDeleted: () => void };

export default function AccountPage({ user, onLogout, onDeleted }: Props) {
  const [blocked, setBlocked] = useState<Pick<User, "id" | "name" | "role">[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => {
    let active = true;
    api<{ users: Pick<User, "id" | "name" | "role">[] }>("/blocks").then(({ users }) => {
      if (active) setBlocked(users);
    }).catch((requestError: unknown) => {
      if (active) setError(requestError instanceof Error ? requestError.message : "Bloklanganlar ro'yxatini yuklab bo'lmadi.");
    });
    return () => { active = false; };
  }, []);

  async function run(request: () => Promise<unknown>, after: () => void, showError = setError) {
    setBusy(true);
    showError("");
    try {
      await request();
      after();
    } catch (requestError) {
      showError(requestError instanceof Error ? requestError.message : "So'rovni bajarib bo'lmadi.");
    } finally {
      setBusy(false);
    }
  }

  function deleteAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = new FormData(event.currentTarget).get("password");
    void run(() => api("/auth/delete-account", { method: "POST", body: jsonBody({ password }) }), onDeleted, setDeleteError);
  }

  return (
    <div className="page-stack">
      <div className="page-title-row"><div><p className="eyebrow">PROFIL</p><h1>Hisobim</h1><p>Ma'lumotlaringiz, bloklanganlar va hisobni o‘chirish.</p></div></div>
      {error && <div role="alert" className="inline-alert alert-error">{error}</div>}

      <section className="account-panel">
        <h2>{user.name}</h2>
        <p>{user.phone} · {roleNames[user.role]}</p>
        <p>Telefon raqamingiz faqat taklif tanlangandan keyin, shu reysdagi ikkinchi tomonga va dispetcherga ko‘rinadi.</p>
        <button type="button" className="button button-outline" onClick={onLogout}><LogOut size={15} /> Chiqish</button>
      </section>

      <section className="account-panel">
        <h2>Bloklanganlar</h2>
        {blocked.length === 0 ? <p>Hech kimni bloklamagansiz.</p> : (
          <ul>{blocked.map((person) => (
            <li key={person.id}>
              <span>{person.name} <small>{roleNames[person.role]}</small></span>
              <button type="button" className="text-button" disabled={busy} onClick={() => run(() => api(`/blocks/${person.id}`, { method: "DELETE" }), () => setBlocked((all) => all.filter((item) => item.id !== person.id)))}>Blokdan chiqarish</button>
            </li>
          ))}</ul>
        )}
      </section>

      <section className="account-panel">
        <h2>Hujjatlar</h2>
        <p>YUKBOR <LegalLinks />.</p>
      </section>

      <details className="create-panel account-delete">
        <summary><span>Hisobni o‘chirish</span></summary>
        <form className="account-panel" onSubmit={deleteAccount}>
          <p>Ismingiz, raqamingiz, e'lonlaringiz, takliflaringiz va transportlaringiz butunlay o‘chadi. Tugagan reyslar ikkinchi tomonda ismingizsiz qoladi. Buni ortga qaytarib bo‘lmaydi. Faol reysingiz bo‘lsa, avval uni yakunlang yoki bekor qiling.</p>
          <label className="field"><span>Parolingiz</span><input name="password" type="password" autoComplete="current-password" required maxLength={128} /></label>
          {deleteError && <div role="alert" className="inline-alert alert-error">{deleteError}</div>}
          <button type="submit" className="button button-danger" disabled={busy}>Hisobni butunlay o‘chirish</button>
        </form>
      </details>
    </div>
  );
}
