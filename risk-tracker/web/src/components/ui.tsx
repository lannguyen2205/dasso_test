import { useState, type ReactNode } from "react";
import { api, errorMessage, type Fetcher } from "../api";
import { appConfig } from "../app.config";

export interface Notice {
  type: "success" | "error";
  text: string;
}

export function Message({ notice }: { notice: Notice }) {
  return <p className={`message ${notice.type}`}>{notice.text}</p>;
}

/** Top row of every card: the app badge on the left, a note or a status pill on the right. */
export function CardHeader({ badge, note, status }: { badge: string; note?: string; status?: string }) {
  return (
    <header className="card-header">
      <span className="badge">{badge}</span>
      {status && <span className="pill">{status}</span>}
      {note && <span className="note">{note}</span>}
    </header>
  );
}

export function Details({ rows }: { rows: [label: string, value: ReactNode][] }) {
  return (
    <dl className="details">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Calls the protected GET /api/v1/auth/me with the session's token and shows the raw answer. */
export function ProfileApiTest({ fetcher }: { fetcher: Fetcher }) {
  const [output, setOutput] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function run() {
    setLoading(true);
    try {
      setOutput(await api.profileJson(fetcher));
    } catch (err) {
      setOutput(`Error: ${errorMessage(err)}`);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="stack-sm">
      <button type="button" className="secondary" disabled={loading} onClick={() => void run()}>
        {loading ? "Đang gọi…" : "🔍 Test API Protected: GET /api/v1/auth/me"}
      </button>
      {output && <pre className="output">{output}</pre>}
    </div>
  );
}

/** Links to the other mock apps (to see SSO carry over) next to this session's logout button. */
export function SessionActions({ logoutLabel, onLogout }: { logoutLabel: string; onLogout: () => void }) {
  return (
    <div className="actions">
      {appConfig.otherApps.map((app) => (
        <a key={app.url} className="secondary" href={app.url} target="_blank" rel="noreferrer">
          Mở {app.name} ↗
        </a>
      ))}
      <button type="button" className="danger" onClick={onLogout}>
        {logoutLabel}
      </button>
    </div>
  );
}
