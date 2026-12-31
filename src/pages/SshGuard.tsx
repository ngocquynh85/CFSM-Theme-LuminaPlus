import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Shield, RefreshCw, ArrowLeft } from "lucide-react";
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
type TopItem = { ip?: string; user?: string; count: number; country?: string };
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

function pad(n: number) {
  return n < 10 ? `0${n}` : String(n);
}

function fmt(ts?: number): string {
  if (!ts) return "—";
  const d = new Date(ts * 1000);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fmtLong(ts?: number): string {
  if (!ts) return "—";
  const d = new Date(ts * 1000);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function flag(code?: string): string {
  if (!code) return "";
  if (code === "LOCAL") return "🏠";
  if (!/^[A-Z]{2}$/.test(code)) return "";
  return String.fromCodePoint(...[...code].map((c) => 127397 + c.charCodeAt(0)));
}

function countryLabel(code?: string): string {
  if (!code) return "—";
  if (code === "LOCAL") return "Tailnet";
  return code;
}

function Kpi({ label, value, tone, small }: { label: string; value: string | number; tone?: "danger" | "ok"; small?: boolean }) {
  return (
    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-a)] px-3 py-2.5">
      <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-tertiary)]">{label}</div>
      <div
        className={`mt-0.5 font-semibold tabular-nums ${small ? "text-[13px] leading-[22px]" : "text-[22px] leading-[28px]"} ${
          tone === "danger" ? "text-[var(--status-offline)]" : tone === "ok" ? "text-[var(--status-online)]" : "text-[var(--text-primary)]"
        }`}
      >
        {value}
      </div>
    </div>
  );
}

function Section({ title, extra, children }: { title: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-a)] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-[13px] font-semibold text-[var(--text-secondary)]">{title}</h2>
        {extra}
      </div>
      {children}
    </section>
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

  const loadSeries = useCallback(async (serverId: string, h: number) => {
    const q = new URLSearchParams({ hours: String(h) });
    if (serverId) q.set("server", serverId);
    const data = await getJson<{ series: SeriesItem[] }>(`/api/ssh/series?${q.toString()}`);
    setSeries(data.series || []);
  }, []);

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
  const firstHour = series[0]?.hour;
  const lastHour = series[series.length - 1]?.hour;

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
    <div className="mx-auto w-full max-w-[1000px] px-1 pb-12 pt-2">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="grid h-9 w-9 place-items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-a)]">
            <Shield size={18} />
          </div>
          <div>
            <div className="text-[17px] font-semibold leading-tight text-[var(--text-primary)]">SSH Guard</div>
            <div className="text-[11px] text-[var(--text-tertiary)]">Đăng nhập & brute-force SSH</div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <select
            value={hours}
            onChange={(e) => setHours(Number(e.target.value))}
            className="control-button px-2 py-1 text-[12px]"
            aria-label="Khoảng thời gian"
          >
            <option value={24}>24 giờ</option>
            <option value={72}>3 ngày</option>
            <option value={168}>7 ngày</option>
          </select>
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="control-button grid h-8 w-8 place-items-center"
            title="Làm mới"
            aria-label="Làm mới"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          </button>
          <Link to="/" className="control-button flex h-8 items-center gap-1 px-2 text-[12px]">
            <ArrowLeft size={14} /> Về dashboard
          </Link>
        </div>
      </div>

      {error ? (
        <div className="mb-3 rounded-xl border border-[var(--status-offline)] px-3 py-2 text-[12px] text-[var(--status-offline)]">
          {error}
        </div>
      ) : null}

      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Kpi label="Fail" value={totals.failed} tone="danger" />
        <Kpi label="Success" value={totals.success} tone="ok" />
        <Kpi label="Invalid user" value={totals.invalid_user} />
        <Kpi label="Login gần nhất" value={events.length ? fmt(events[0].ts) : "—"} small />
      </div>

      <div className="mb-3">
        <div className="mb-1.5 flex items-center justify-between">
          <h2 className="text-[13px] font-semibold text-[var(--text-secondary)]">Máy</h2>
          <span className="text-[11px] text-[var(--text-tertiary)]">chạm để xem biểu đồ</span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {servers.map((s) => {
            const active = selected === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => void pickServer(s.id)}
                className={`rounded-2xl border p-2.5 text-left transition ${
                  active
                    ? "border-[var(--text-primary)] bg-[var(--surface-b)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-a)]"
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">{s.name}</span>
                  <span className="shrink-0 text-[10px] text-[var(--text-tertiary)]">
                    {s.last_success ? fmt(s.last_success) : "—"}
                  </span>
                </div>
                <div className="mt-1 flex items-end justify-between">
                  <div className="text-[20px] font-semibold leading-none tabular-nums text-[var(--status-offline)]">
                    {s.failed}
                  </div>
                  <div className="text-right text-[10px] leading-4 text-[var(--text-tertiary)]">
                    {s.unique_ips} IP
                    <br />
                    {s.success} success
                  </div>
                </div>
              </button>
            );
          })}
          {servers.length === 0 ? (
            <div className="col-span-full py-6 text-center text-[12px] text-[var(--text-tertiary)]">Chưa có dữ liệu</div>
          ) : null}
        </div>
      </div>

      <div className="mb-3">
        <Section
          title={`Biểu đồ theo giờ${selected ? ` — ${nameOf(selected)}` : ""}`}
          extra={<span className="text-[10px] text-[var(--text-tertiary)]">cột đỏ: fail</span>}
        >
          <div className="flex h-[130px] items-end gap-[2px]">
            {series.map((p) => (
              <div
                key={p.hour}
                className="flex h-full flex-1 items-end"
                title={`${fmtLong(p.hour)} — fail ${p.failed}, success ${p.success}`}
              >
                <div
                  className="w-full rounded-t-[2px] bg-[var(--status-offline)] opacity-80"
                  style={{ height: `${Math.max(2, Math.round(((p.failed || 0) / maxBar) * 100))}%` }}
                />
              </div>
            ))}
            {series.length === 0 ? (
              <div className="w-full self-center text-center text-[12px] text-[var(--text-tertiary)]">Không có dữ liệu</div>
            ) : null}
          </div>
          {series.length > 0 ? (
            <div className="mt-1 flex justify-between text-[10px] text-[var(--text-tertiary)]">
              <span>{fmt(firstHour)}</span>
              <span>{fmt(lastHour)}</span>
            </div>
          ) : null}
        </Section>
      </div>

      <div className="mb-3 grid gap-3 md:grid-cols-2">
        <Section title="Top IP fail">
          <ul className="divide-y divide-[var(--border-subtle)] text-[12px]">
            {topIps.map((it) => (
              <li key={it.ip} className="flex items-center gap-2 py-1.5">
                <span className="w-[34px] shrink-0 text-[11px] text-[var(--text-tertiary)]">
                  {flag(it.country)} {it.country && it.country !== "LOCAL" ? it.country : ""}
                </span>
                <span className="min-w-0 flex-1 truncate font-mono">{it.ip}</span>
                <span className="shrink-0 tabular-nums text-[var(--text-secondary)]">{it.count}</span>
              </li>
            ))}
            {topIps.length === 0 ? <li className="py-3 text-center text-[var(--text-tertiary)]">Không có</li> : null}
          </ul>
        </Section>
        <Section title="Top user fail">
          <ul className="divide-y divide-[var(--border-subtle)] text-[12px]">
            {topUsers.map((it) => (
              <li key={it.user} className="flex items-center gap-2 py-1.5">
                <span className="min-w-0 flex-1 truncate font-mono">{it.user}</span>
                <span className="shrink-0 tabular-nums text-[var(--text-secondary)]">{it.count}</span>
              </li>
            ))}
            {topUsers.length === 0 ? <li className="py-3 text-center text-[var(--text-tertiary)]">Không có</li> : null}
          </ul>
        </Section>
      </div>

      <Section title="Login gần đây">
        <ul className="divide-y divide-[var(--border-subtle)]">
          {events.map((ev, idx) => (
            <li key={idx} className="flex items-start gap-2 py-1.5 text-[12px]">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span className="font-medium text-[var(--text-primary)]">{ev.user}</span>
                  <span className="truncate font-mono text-[11px] text-[var(--text-secondary)]">{ev.ip}</span>
                  <span className="text-[11px] text-[var(--text-tertiary)]">
                    {flag(ev.country)} {countryLabel(ev.country)}
                  </span>
                  {ev.is_new_ip ? (
                    <span className="rounded bg-amber-500/15 px-1 text-[10px] font-medium text-amber-500">MỚI</span>
                  ) : null}
                </div>
                <div className="truncate text-[10px] text-[var(--text-tertiary)]">
                  {nameOf(ev.server_id)} · {ev.method} · {fmtLong(ev.ts)}
                </div>
              </div>
            </li>
          ))}
          {events.length === 0 ? (
            <li className="py-4 text-center text-[12px] text-[var(--text-tertiary)]">Chưa có login nào</li>
          ) : null}
        </ul>
      </Section>
    </div>
  );
}
