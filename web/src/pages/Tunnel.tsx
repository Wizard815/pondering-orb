import { useState } from "react";
import type { PageDef } from "./types";
import { useFetch } from "../lib/useFetch";
import { get } from "../lib/api";

type Policy = { name: string; decision: string; who: string[] };
type Route = {
  hostname: string; path: string; service: string; tunnel: string; tunnelId: string;
  state: "login" | "bypass" | "part" | "open"; tokenChecked: boolean;
  access: { id: string; name: string; policies: Policy[]; session: string; edit: string; covers: string } | null;
  system: { slug: string; name: string; page: string } | null;
  notes: string[]; signIns: { last: string; allowed: number; blocked: number } | null;
};
type Tunnel = { id: string; name: string; status: string; connectors: number; colos: string[]; source: string; version: string; edit: string };
type View = { account: { id: string; name: string }; tunnels: Tunnel[]; routes: Route[]; accessOnly: { id: string; name: string; domains: string[]; policies: Policy[]; edit: string }[];
  links: { tunnels: string; access: string }; notes: string[]; at: string };

const STATE: Record<Route["state"], [string, string, string]> = {
  login: ["ok", "Sign-in", "Cloudflare Access asks for a sign-in"],
  part: ["warn", "Partly", "Only some paths are behind Access"],
  bypass: ["warn", "Bypass", "An Access app lets everyone in without a sign-in"],
  open: ["bad", "Open", "No Access app: anyone on the internet reaches the app (it may still have its own login)"],
};
const TUN: Record<string, string> = { healthy: "ok", degraded: "warn", down: "bad", inactive: "bad" };
const when = (t: string) => { if (!t) return ""; const d = new Date(t); const m = Math.round((Date.now() - d.getTime()) / 60000);
  return m < 60 ? `${Math.max(m, 0)} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : d.toLocaleDateString(); };

function useTunnel() { return useFetch<View>("/api/tunnel", 5 * 60000); }

function Pol({ p }: { p: Policy }) {
  return <div className="small"><b>{p.name}</b> <span className={p.decision === "allow" ? "st-active" : p.decision === "deny" ? "st-blocked" : "st-paused"}>{p.decision}</span>{p.who.length ? `: ${p.who.join(", ")}` : ""}</div>;
}

function RouteRow({ r }: { r: Route }) {
  const [cls, label, tip] = STATE[r.state];
  return <tr>
    <td><a href={`https://${r.hostname}${r.path.replace(/^\^/, "")}`} target="_blank" rel="noopener">{r.hostname}</a>{r.path && <span className="mono small muted"> {r.path}</span>}
      <div className="small muted mono" title={`Tunnel ${r.tunnel}`}>→ {r.service}</div>
      {r.notes.map((n, i) => <div key={i} className="small st-paused">{n}</div>)}</td>
    <td><span className={"pill " + cls} title={tip}><i />{label}</span>{r.tokenChecked && <div className="small muted" title="cloudflared refuses requests without a valid Access token">token checked</div>}</td>
    <td>{r.access ? <><a href={r.access.edit} target="_blank" rel="noopener" title="Edit in Cloudflare Access">{r.access.name} ↗</a>
      {r.access.covers !== r.hostname && <span className="small muted mono"> ({r.access.covers})</span>}
      {r.access.policies.map((p, i) => <Pol key={i} p={p} />)}{r.access.session && <div className="small muted">session {r.access.session}</div>}</>
      : <span className="muted small">none</span>}</td>
    <td className="small">{r.signIns ? <>{r.signIns.allowed} in{r.signIns.blocked ? <span className="st-blocked">, {r.signIns.blocked} refused</span> : ""}<div className="muted">{when(r.signIns.last)}</div></> : <span className="muted">-</span>}</td>
  </tr>;
}

function Routes({ stack }: { stack: boolean }) {
  const { data, error } = useTunnel(), [q, setQ] = useState("");
  if (error && !data) return <div className="empty">{error}</div>;
  if (!data) return <div className="empty">Asking Cloudflare…</div>;
  const rows = data.routes.filter(r => !!r.system === stack).filter(r => !q || `${r.hostname} ${r.service} ${r.system?.name || ""} ${r.access?.name || ""}`.toLowerCase().includes(q.toLowerCase()));
  if (!data.routes.some(r => !!r.system === stack)) return <div className="empty small">{stack ? "No public hostname matches a system of your stack." : "Every public hostname is part of your stack."}</div>;
  const groups = stack ? [...new Map(rows.map(r => [r.system!.slug, r.system!])).values()].sort((a, b) => a.name.localeCompare(b.name)) : [null];
  return <>
    {error && <div className="err-inline">{error}</div>}
    <input type="search" placeholder="Find a hostname, app or Access app" aria-label="Find a route" value={q} onChange={e => setQ(e.target.value)} style={{ marginBottom: 6 }} />
    <div style={{ overflowX: "auto" }}><table className="ctab"><thead><tr><th>hostname → app</th><th>gate</th><th>Access app and policies</th><th>sign-ins (7 days)</th></tr></thead>
      {groups.map(g => <tbody key={g?.slug || "other"}>
        {g && <tr><td colSpan={4}><h4 className="group-name" style={{ margin: "8px 0 2px" }}><a href={g.page} target="_blank" rel="noopener" title="Its page in C.E.N.T.E.R">{g.name} ↗</a></h4></td></tr>}
        {rows.filter(r => !g || r.system?.slug === g.slug).map(r => <RouteRow key={r.hostname + r.path + r.tunnelId} r={r} />)}
      </tbody>)}
    </table></div>
  </>;
}

function Summary() {
  const { data, error, reload, loading } = useTunnel();
  if (error && !data) return <div className="empty">{error}<div className="hint">Settings → Connections → Cloudflare. The token only needs to read: Cloudflare Tunnel Read, Access: Apps and Policies Read, and (for sign-ins) Access: Audit Logs Read.</div></div>;
  if (!data) return <div className="empty">Asking Cloudflare…</div>;
  const n = (s: Route["state"]) => data.routes.filter(r => r.state === s).length, flagged = data.routes.filter(r => r.notes.length).length;
  return <>
    <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
      <span className="pill"><i />{data.routes.length} public hostnames</span>
      <span className="pill ok"><i />{n("login")} sign-in</span>
      {n("part") > 0 && <span className="pill warn"><i />{n("part")} partly</span>}
      {n("bypass") > 0 && <span className="pill warn"><i />{n("bypass")} bypass</span>}
      {n("open") > 0 && <span className="pill bad"><i />{n("open")} open</span>}
      {flagged > 0 && <span className="pill warn"><i />{flagged} to look at</span>}
      <span className="pill info"><i />{data.routes.filter(r => r.system).length} in your stack</span>
    </div>
    <h4 className="group-name">Tunnels{data.account.name ? ` in ${data.account.name}` : ""}</h4>
    {data.tunnels.map(t => <div key={t.id} className="row" style={{ gap: 8 }}>
      <span className={"pill " + (TUN[t.status] || "")}><i />{t.status}</span>
      <a href={t.edit} target="_blank" rel="noopener">{t.name} ↗</a>
      <span className="small muted">{t.connectors} connector{t.connectors === 1 ? "" : "s"}{t.colos.length ? ` via ${t.colos.join(", ")}` : ""}{t.source !== "cloudflare" ? " · set up in a file" : t.version ? ` · config v${t.version}` : ""}</span>
    </div>)}
    {data.notes.map((x, i) => <div key={i} className="hint">{x}</div>)}
    <div className="hint">Read {when(data.at)}. Orb only reads Cloudflare; change routes and policies in the dashboard. <button className="btn small" disabled={loading} onClick={() => get("/api/tunnel?fresh=1").catch(() => {}).then(() => reload())}>Refresh</button></div>
  </>;
}

function AccessOnly() {
  const { data } = useTunnel();
  if (!data) return <div className="empty small">…</div>;
  if (!data.accessOnly.length) return <div className="empty small">Every Access app guards a tunnel route.</div>;
  return <><div className="hint">Access apps no tunnel route uses: old ones to delete, or apps served another way.</div>
    {data.accessOnly.map(a => <div key={a.id} style={{ marginTop: 6 }}><a href={a.edit} target="_blank" rel="noopener">{a.name} ↗</a> <span className="mono small muted">{a.domains.join(", ")}</span>
      {a.policies.map((p, i) => <Pol key={i} p={p} />)}{!a.policies.length && <div className="small st-paused">No policies.</div>}</div>)}</>;
}

export const TunnelPage: PageDef = {
  id: "tunnel", label: "Tunnel", title: "The Gatehouse", flavor: "Every public hostname on the Cloudflare tunnel, and who Access lets in.",
  usePanels: () => {
    const { data } = useTunnel();
    return {
      extra: <>{data && <><a className="btn" href={data.links.tunnels} target="_blank" rel="noopener">Open Tunnels</a><a className="btn" href={data.links.access} target="_blank" rel="noopener">Open Access apps</a></>}
        <a className="btn" href="https://github.com/Wizard815/C.E.N.T.E.R" target="_blank" rel="noopener">C.E.N.T.E.R</a><a className="btn" href="#config">Connection settings</a></>,
      panels: [
        { key: "summary", title: "At a glance", node: <Summary />, w: 12, h: 6 },
        { key: "stack", title: "Your stack (C.E.N.T.E.R)", node: <Routes stack />, w: 12, h: 16 },
        { key: "other", title: "Other apps", node: <Routes stack={false} />, w: 12, h: 12 },
        { key: "unused", title: "Access apps without a route", node: <AccessOnly />, w: 12, h: 5 },
      ],
    };
  },
};
