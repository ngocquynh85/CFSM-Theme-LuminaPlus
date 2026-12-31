import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Shield, RefreshCw } from "lucide-react";
import {
  getPrimaryApiBase,
  getJwtToken,
  getTurnstileToken,
  getTurnstileVerified,
} from "@/services/cfsm/config";

type OverviewServer = {
  id: string;
  name: string;
  failed: number;
  success: number;
  invalid_user: number;
  unique_ips: number;
  last_event: number;
  last_success: number;
};
type Overview = {
  hours: number;
  totals: { failed: number; success: number; invalid_user: number };
  servers: OverviewServer[];
};
type SeriesItem = { hour: number; failed: number; success: number };
type TopItem = { ip?: string; user?: string; count: number };
type EventItem = {
  server_id: string;
  ts: number;
  ip: string;
  user: string;
  method: string;
  fp?: string;
  is_new_ip: number;
  is_local?: number;
  country?: string;
};

async function getJson<T>(path: string): Promise<T> {
  const base = getPrimaryApiBase();
  const headers: Record<string, string> = { Accept: "application/json" };
  const jwt = getJwtToken();
  if (jwt) headers.Authorization = `Bearer ${jwt}`;
  const verified = getTurnstileVerified();
  if (verified) headers["X-Turnstile-Verified"] = verified;
  else {
    const token = getTurnstileToken();
    if (token) headers["X-Turnstile-Token"] = token;
  }
  const resp = await fetch(`${base}${path}`, { credentials: "include", headers });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return (await resp.json()) as T;
}

function fmt(ts?: number): string {
  if (!ts) return "—";
  return new Date(ts * 1000).toLocaleString("vi-VN", { hour12: false });
}

function Stat({ label, value, danger, small }: { label: string; value: string | number; danger?: boolean; small?: boolean }) {
  return (
    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-a)] px-4 py-3">
      <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-tertiary)]">{label}</div>
      <div
        className={`mt-1 font-semibold tabular-nums ${small ? "text-[15px]" : "text-[24px]"} ${
          danger ? "text-[var(--status-offline)]" : "text-[var(--text-primary)]"
        }`}
      >
        {value}
      </div>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-a)] p-4">
      <h3 className="mb-3 text-[13px] font-semibold text-[var(--text-secondary)]">{title}</h3>
      {children}
    </div>
  );
}

export function SshGuard() {
  const [hours, setHours] = useState(24);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [series, setSeries] = useState<SeriesItem[]>([]);
  const [topIps, setTopIps] = useState<TopItem[]>([]);
  const [topUsers, setTopUsers] = useState<TopItem[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [selected, setSelected] = useState("");

  const loadSeries = useCallback(
    async (serverId: string, h: number) => {
      const q = new URLSearchParams({ hours: String(h) });
      if (serverId) q.set("server", serverId);
      const data = await getJson<{ series: SeriesItem[] }>(`/api/ssh/series?${q.toString()}`);
      setSeries(data.series || []);
    },
    [],
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [o, ips, users, ev] = await Promise.all([
        getJson<Overview>(`/api/ssh/overview?hours=${hours}`),
        getJson<{ items: TopItem[] }>(`/api/ssh/top?by=ip&limit=10&hours=${hours}`),
        getJson<{ items: TopItem[] }>(`/api/ssh/top?by=user&limit=10&hours=${hours}`),
        getJson<{ events: EventItem[] }>("/api/ssh/events?limit=100"),
      ]);
      setOverview(o);
      setTopIps(ips.items || []);
      setTopUsers(users.items || []);
      setEvents(ev.events || []);
      await loadSeries(selected, hours);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [hours, selected, loadSeries]);

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hours]);

  const servers = overview?.servers ?? [];
  const totals = overview?.totals ?? { failed: 0, success: 0, invalid_user: 0 };
  const nameOf = useMemo(() => {
    const m = new Map<string, string>();
    servers.forEach((s) => m.set(s.id, s.name));
    return (id: string) => m.get(id) ?? id;
  }, [servers]);

  const maxBar = Math.max(1, ...series.map((p) => p.failed || 0));

  const pickServer = async (id: string) => {
    const next = selected === id ? "" : id;
    setSelected(next);
    try {
      await loadSeries(next, hours);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1200px] px-1 pb-10 pt-2">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Shield size={20} className="text-[var(--text-primary)]" />
          <h1 className="text-[20px] font-semibold text-[var(--text-primary)]">SSH Guard</h1>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={hours}
            onChange={(e) => setHours(Number(e.target.value))}
            className="control-button px-2 py-1 text-[13px]"
            aria-label="Khoảng thời gian"
          >
            <option value={24}>24 giờ</option>
            <option value={72}>3 ngày</option>
            <option value={168}>7 ngày</option>
          </select>
          <button type="button" onClick={() => void loadAll()} disabled={loading} className="control-button px-3 py-1 text-[13px]">
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Làm mới
          </button>
          <Link to="/" className="control-button px-3 py-1 text-[13px]">
            ← Dashboard
          </Link>
        </div>
      </div>

      {error ? (
        <div className="mb-3 rounded-xl border border-[var(--status-offline)] px-3 py-2 text-[13px] text-[var(--status-offline)]">
          {error}
        </div>
      ) : null}

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Fail" value={totals.failed} danger />
        <Stat label="Success" value={totals.success} />
        <Stat label="Invalid user" value={totals.invalid_user} />
        <Stat label="Login gần nhất" value={events.length ? fmt(events[0].ts) : "—"} small />
      </div>

      <div className="mb-3 grid gap-3 md:grid-cols-2">
        <Panel title="Máy">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="text-left text-[var(--text-tertiary)]">
                  <th className="pb-2 font-medium">Máy</th>
                  <th className="pb-2 text-right font-medium">Fail</th>
                  <th className="pb-2 text-right font-medium">IP</th>
                  <th className="pb-2 text-right font-medium">Success</th>
                  <th className="pb-2 text-right font-medium">Login cuối</th>
                </tr>
              </thead>
              <tbody>
                {servers.map((s) => (
                  <tr
                    key={s.id}
                    onClick={() => void pickServer(s.id)}
                    className={`cursor-pointer border-t border-[var(--border-subtle)] ${
                      selected === s.id ? "bg-[var(--surface-b)]" : ""
                    }`}
                  >
                    <td className="py-2 text-[var(--text-primary)]">{s.name}</td>
                    <td className="py-2 text-right tabular-nums text-[var(--status-offline)]">{s.failed}</td>
                    <td className="py-2 text-right tabular-nums">{s.unique_ips}</td>
                    <td className="py-2 text-right tabular-nums">{s.success}</td>
                    <td className="py-2 text-right text-[12px] text-[var(--text-tertiary)]">
                      {s.last_success ? fmt(s.last_success) : "—"}
                    </td>
                  </tr>
                ))}
                {servers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-[var(--text-tertiary)]">
                      Chưa có dữ liệu
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel title={`Biểu đồ theo giờ — ${selected ? nameOf(selected) : "tất cả"}`}>
          <div className="flex h-[220px] items-end gap-[2px]">
            {series.map((p) => (
              <div
                key={p.hour}
                className="group relative flex h-full flex-1 items-end"
                title={`${fmt(p.hour)} — fail ${p.failed}, success ${p.success}`}
              >
                <div
                  className="w-full rounded-t bg-[var(--status-offline)] opacity-80"
                  style={{ height: `${Math.max(2, Math.round(((p.failed || 0) / maxBar) * 100))}%` }}
                />
              </div>
            ))}
            {series.length === 0 ? (
              <div className="w-full text-center text-[13px] text-[var(--text-tertiary)]">Không có dữ liệu</div>
            ) : null}
          </div>
        </Panel>
      </div>

      <div className="mb-3 grid gap-3 md:grid-cols-2">
        <Panel title="Top IP fail">
          <table className="w-full text-[13px]">
            <tbody>
              {topIps.map((it) => (
                <tr key={it.ip} className="border-t border-[var(--border-subtle)]">
                  <td className="py-1.5 font-mono">{it.ip}</td>
                  <td className="py-1.5 text-right tabular-nums">{it.count}</td>
                </tr>
              ))}
              {topIps.length === 0 ? (
                <tr>
                  <td className="py-3 text-center text-[var(--text-tertiary)]">Không có</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </Panel>
        <Panel title="Top user fail">
          <table className="w-full text-[13px]">
            <tbody>
              {topUsers.map((it) => (
                <tr key={it.user} className="border-t border-[var(--border-subtle)]">
                  <td className="py-1.5 font-mono">{it.user}</td>
                  <td className="py-1.5 text-right tabular-nums">{it.count}</td>
                </tr>
              ))}
              {topUsers.length === 0 ? (
                <tr>
                  <td className="py-3 text-center text-[var(--text-tertiary)]">Không có</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </Panel>
      </div>

      <Panel title="Login gần đây">
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-[var(--text-tertiary)]">
                <th className="pb-2 font-medium">Thời gian</th>
                <th className="pb-2 font-medium">Máy</th>
                <th className="pb-2 font-medium">User</th>
                <th className="pb-2 font-medium">IP</th>
                <th className="pb-2 font-medium">Quốc gia</th>
                <th className="pb-2 font-medium">Method</th>
              </tr>
            </thead>
            <tbody>
              {events.map((ev, idx) => (
                <tr
                  key={idx}
                  className={`border-t border-[var(--border-subtle)] ${ev.is_new_ip ? "text-amber-400" : ""}`}
                >
                  <td className="py-1.5 text-[12px] text-[var(--text-tertiary)]">{fmt(ev.ts)}</td>
                  <td className="py-1.5">{nameOf(ev.server_id)}</td>
                  <td className="py-1.5 font-mono">{ev.user}</td>
                  <td className="py-1.5 font-mono">{ev.ip}</td>
                  <td className="py-1.5">{ev.country === "LOCAL" ? "Tailnet" : ev.country || "—"}</td>
                  <td className="py-1.5">{ev.method}</td>
                </tr>
              ))}
              {events.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-4 text-center text-[var(--text-tertiary)]">
                    Chưa có login nào
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
