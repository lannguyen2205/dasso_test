import { useState, type ReactNode } from "react";
import { api, errorMessage, type Fetcher } from "@/api";
import { appConfig } from "@/app.config";

// Building blocks shared by the three screens, styled like App A / App B.

export type Notice = { type: "success" | "error"; text: string };

export const inputClass = `w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-800 focus:outline-none focus:ring-2 ${appConfig.accent.ring}`;
export const labelClass = "block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1";
export const primaryButton = `w-full rounded-lg px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors ${appConfig.accent.button} disabled:opacity-50`;
const secondaryButton =
  "w-full rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700/60 transition-colors disabled:opacity-50";
const linkButton =
  "flex-1 text-center rounded-lg border border-zinc-300 px-4 py-2.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 transition-colors";
const dangerButton =
  "flex-1 rounded-lg bg-red-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-red-700 transition-colors";

export function Card({ children }: { children: ReactNode }) {
  return (
    <div className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 space-y-6">
      {children}
    </div>
  );
}

export function CardHeader({ badge, right }: { badge: string; right: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-zinc-100 pb-4 dark:border-zinc-800">
      <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${appConfig.accent.badge}`}>
        {badge}
      </span>
      {right}
    </div>
  );
}

export function StatusPill({ children, pulse }: { children: ReactNode; pulse?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400">
      <span className={`h-1.5 w-1.5 rounded-full bg-emerald-500 ${pulse ? "animate-pulse" : ""}`} />
      {children}
    </span>
  );
}

export function Greeting({ name, email }: { name: string; email: string }) {
  return (
    <div>
      <h2 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">Xin chào, {name}!</h2>
      <p className="text-xs text-zinc-500 font-mono mt-1">{email}</p>
    </div>
  );
}

/** Key/value box. */
export function Details({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4 space-y-2 text-xs font-mono dark:border-zinc-800 dark:bg-zinc-950/40">
      {rows.map(([key, value]) => (
        <div key={key} className="flex justify-between gap-4">
          <span className="text-zinc-500">{key}:</span>
          <span className="text-right text-zinc-800 dark:text-zinc-200 break-all">{value}</span>
        </div>
      ))}
    </div>
  );
}

export function Message({ notice }: { notice: Notice }) {
  return (
    <div
      className={`rounded-lg p-3 text-xs ${
        notice.type === "success"
          ? "bg-green-50 text-green-700 dark:bg-green-500/10 dark:text-green-300"
          : "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300"
      }`}
    >
      {notice.text}
    </div>
  );
}

/** Calls GET /api/v1/auth/me with the session's token and prints the backend's raw answer. */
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
    <div className="space-y-3">
      <button type="button" onClick={() => void run()} disabled={loading} className={secondaryButton}>
        {loading ? "Đang gọi…" : "🔍 Test API Protected: GET /api/v1/auth/me"}
      </button>
      {output && (
        <pre className="max-h-56 overflow-auto rounded-lg bg-zinc-900 p-3 font-mono text-[11px] text-emerald-400">
          {output}
        </pre>
      )}
    </div>
  );
}

/** Links to the other mock apps (to see SSO carry over) next to this session's logout button. */
export function SessionActions({ logoutLabel, onLogout }: { logoutLabel: string; onLogout: () => void }) {
  return (
    <div className="flex flex-wrap gap-3 pt-1">
      {appConfig.otherApps.map((app) => (
        <a key={app.url} href={app.url} target="_blank" rel="noreferrer" className={linkButton}>
          Mở {app.name} ↗
        </a>
      ))}
      <button type="button" onClick={onLogout} className={dangerButton}>
        {logoutLabel}
      </button>
    </div>
  );
}
