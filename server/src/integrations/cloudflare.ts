import { call } from "./http.js";
import type { Route as ProxyRoute } from "./proxies.js";

/** The Cloudflare tunnel and Cloudflare Access, read only, for the Tunnel page:
 *  every public hostname the tunnels serve, where it goes, which Access app
 *  (and policies) guard it, recent Access sign-ins, and which system of
 *  Wizard's stack (C.E.N.T.E.R) it is. Orb only sends GETs; it never changes a
 *  tunnel, a route, an Access app or a policy. Links open the Cloudflare
 *  dashboard to change them there. */

export const CF_API = "https://api.cloudflare.com/client/v4";
const DASH = "https://one.dash.cloudflare.com";

export type Policy = { name: string; decision: string; who: string[] };
export type AccessApp = { id: string; name: string; type: string; domains: string[]; policies: Policy[]; session: string; edit: string };
export type Tunnel = { id: string; name: string; status: string; connectors: number; colos: string[]; source: string; version: string; edit: string };
export type StackSystem = { slug: string; name: string; page: string };
export type SignIns = { last: string; allowed: number; blocked: number };
export type TunnelRoute = {
  hostname: string; path: string; service: string; tunnel: string; tunnelId: string;
  /** login: Access asks for a sign-in; bypass: an Access app lets everyone in; part: only some paths are guarded; open: no Access app at all. */
  state: "login" | "bypass" | "part" | "open";
  access: (Pick<AccessApp, "id" | "name" | "policies" | "session" | "edit"> & { covers: string }) | null;
  /** cloudflared itself refuses requests without a valid Access token (originRequest.access.required). */
  tokenChecked: boolean;
  system: StackSystem | null;
  notes: string[];
  signIns: SignIns | null;
};
export type TunnelView = {
  account: { id: string; name: string };
  tunnels: Tunnel[]; routes: TunnelRoute[];
  /** Access apps whose hostnames no tunnel route serves (old, or served another way). */
  accessOnly: AccessApp[];
  links: { tunnels: string; access: string };
  notes: string[];
  at: string;
};

// ---------------- the stack (C.E.N.T.E.R systems) ----------------
const CENTER = "https://github.com/Wizard815/C.E.N.T.E.R/blob/main/systems/";
/** C.E.N.T.E.R's systems and the words their hostnames or containers use. A route matches
 *  when its first hostname label, or its service's host, is one of the words. */
export const STACK: { slug: string; name: string; words: string[] }[] = [
  { slug: "argos", name: "Argos", words: ["argos", "llama-swap"] },
  { slug: "argos-builder", name: "Argos Builder", words: ["argos-builder", "builder"] },
  { slug: "faith", name: "F.A.I.T.H", words: ["faith"] },
  { slug: "titan", name: "T.I.T.A.N", words: ["titan", "titan-hands"] },
  { slug: "orb", name: "Pondering Orb", words: ["orb", "pondering-orb", "ponderingorb"] },
  { slug: "omi", name: "Omi", words: ["omi", "audio", "omi-local"] },
  { slug: "overseer", name: "Overseer", words: ["overseer", "grafana"] },
  { slug: "hermes", name: "Hermes (Agent and Studio)", words: ["hermes", "studio", "studiohermes", "hermes-studio", "hermes-agent"] },
  { slug: "auto", name: "A.U.T.O", words: ["auto", "auto-hub"] },
  { slug: "radio-tower", name: "Radio Tower", words: ["radio", "radio-tower", "radiotower"] },
  { slug: "workshop", name: "Workshop", words: ["workshop"] },
  { slug: "bmo", name: "B.M.O", words: ["bmo", "godot"] },
  { slug: "getmytools", name: "getmytools", words: ["getmytools"] },
  { slug: "forge", name: "UpstreamManager and Forgejo", words: ["forgejo", "forge", "git", "upstream", "upstreammanager"] },
  { slug: "authentik", name: "Authentik", words: ["auth", "authentik", "authentik-server", "sso"] },
  { slug: "allglance", name: "ALLGlance", words: ["allglance", "allglance-gateway", "glance", "dayglance", "vikunja"] },
  { slug: "money", name: "Money: Coinpile and Plaid", words: ["coinpile", "firefly", "plaid", "money"] },
  { slug: "alexandria", name: "Alexandria", words: ["alexandria"] },
  { slug: "wiki", name: "The wiki", words: ["wiki", "llmwiki", "obsidian"] },
  { slug: "home-assistant", name: "Home Assistant", words: ["ha", "hass", "homeassistant", "home-assistant"] },
  { slug: "home-apps", name: "Home apps", words: ["immich", "photos", "homebox", "mealie", "mattermost", "chat", "ntfy", "uptime", "uptime-kuma", "kuma"] },
  { slug: "labs", name: "labs (L.A.B)", words: ["lab", "labs", "benchboard", "board"] },
  { slug: "engines", name: "Model engines", words: ["comfy", "comfyui", "whisper", "kokoro"] },
  { slug: "fan-bridge", name: "Fan bridge", words: ["fans", "fan", "ilo"] },
  { slug: "atlas", name: "A.T.L.A.S", words: ["atlas", "truck", "truckd"] },
  { slug: "dash", name: "D.A.S.H", words: ["dash"] },
  { slug: "other-tools", name: "Other tools", words: ["milaclone", "miladash", "ideas", "openhands", "odysseus"] },
];
export function stackSystem(hostname: string, serviceHost: string): StackSystem | null {
  const first = hostname.toLowerCase().split(".")[0], svc = serviceHost.toLowerCase();
  const hit = STACK.find(s => s.words.includes(first)) || STACK.find(s => s.words.includes(svc));
  return hit ? { slug: hit.slug, name: hit.name, page: `${CENTER}${hit.slug}.md` } : null;
}

// ---------------- reading Cloudflare ----------------
type Get = (path: string) => Promise<any>;
export function cfClient(token: string, base = CF_API): Get {
  return async (path: string) => {
    const r = await call(`${base}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
    if (r.ok && r.body?.success !== false) return r.body?.result;
    const why = (r.body?.errors || []).map((e: any) => e?.message).filter(Boolean).join("; ");
    if (r.status === 401 || r.status === 403) throw new Error(`Cloudflare refused ${path.split("?")[0].replace(/^\/accounts\/[^/]+/, "")} (${r.status}${why ? `: ${why}` : ""}). The token needs read access to it.`);
    throw new Error(`Cloudflare answered ${r.status}${why ? `: ${why}` : ""}.`);
  };
}
/** Every page of a list (Cloudflare pages with page/per_page). */
async function all(get: Get, path: string, per = 100, max = 20): Promise<any[]> {
  const out: any[] = [];
  for (let page = 1; page <= max; page++) {
    const r = await get(`${path}${path.includes("?") ? "&" : "?"}page=${page}&per_page=${per}`);
    if (!Array.isArray(r)) break; out.push(...r); if (r.length < per) break;
  }
  return out;
}

/** "Allow: emails a@x, b@x" style words for a policy's include rules (and what it requires or excludes). */
function ruleWords(r: any): string {
  if (!r || typeof r !== "object") return "";
  const [k, v] = Object.entries(r)[0] || [];
  if (!k) return "";
  const val = (x: any): string => (x == null ? "" : typeof x === "object" ? String(x.email ?? x.domain ?? x.ip ?? x.name ?? x.id ?? x.claim_value ?? x.token_id ?? Object.values(x)[0] ?? "") : String(x));
  switch (k) {
    case "everyone": return "everyone";
    case "email": return `email ${val(v)}`;
    case "email_domain": return `anyone @${val(v)}`;
    case "email_list": return `email list ${val(v)}`;
    case "group": return `Access group ${val(v)}`;
    case "ip": return `IP ${val(v)}`;
    case "ip_list": return `IP list ${val(v)}`;
    case "geo": return `country ${(v as any)?.country_code ?? val(v)}`;
    case "service_token": return `service token ${val(v)}`;
    case "any_valid_service_token": return "any service token";
    case "login_method": return `login method ${val(v)}`;
    case "oidc": return `OIDC ${(v as any)?.claim_name ?? "claim"}=${(v as any)?.claim_value ?? ""}`;
    case "saml": return `SAML ${(v as any)?.attribute_name ?? "attribute"}=${(v as any)?.attribute_value ?? ""}`;
    case "certificate": return "a client certificate";
    case "common_name": return `certificate ${val(v)}`;
    case "auth_method": return `MFA ${val(v)}`;
    case "device_posture": return `device check ${val(v)}`;
    case "github-organization": return `GitHub org ${(v as any)?.name ?? val(v)}${(v as any)?.team ? `/${(v as any).team}` : ""}`;
    default: return `${k.replace(/[_-]/g, " ")}${val(v) ? ` ${val(v)}` : ""}`;
  }
}
export function policyOf(p: any): Policy {
  const words = (rules: any) => (Array.isArray(rules) ? rules.map(ruleWords).filter(Boolean) : []);
  const who = [...words(p?.include)];
  const req = words(p?.require), ex = words(p?.exclude);
  if (req.length) who.push(`and must be: ${req.join(", ")}`);
  if (ex.length) who.push(`except: ${ex.join(", ")}`);
  return { name: String(p?.name || "policy"), decision: String(p?.decision || "allow"), who };
}

/** The hostnames (and paths) an Access app guards: destinations, else self_hosted_domains, else domain. */
export function appDomains(a: any): string[] {
  const pub = (Array.isArray(a?.destinations) ? a.destinations : []).filter((d: any) => d && (d.type === "public" || d.uri)).map((d: any) => String(d.uri || ""));
  const list = pub.length ? pub : Array.isArray(a?.self_hosted_domains) && a.self_hosted_domains.length ? a.self_hosted_domains : a?.domain ? [a.domain] : [];
  return [...new Set(list.map((d: any) => String(d).trim().toLowerCase().replace(/^https?:\/\//, "")).filter(Boolean))] as string[];
}
const split = (d: string) => { const i = d.indexOf("/"); return i < 0 ? { host: d, path: "" } : { host: d.slice(0, i), path: d.slice(i).replace(/\/+$/, "").replace(/\*$/, "") }; };
const hostMatch = (pattern: string, host: string) => {
  if (pattern === host) return 2;
  if (pattern.startsWith("*.")) return host.endsWith(pattern.slice(1)) ? 1 : 0;
  if (pattern.includes("*")) return new RegExp("^" + pattern.split("*").map(s => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^.]*") + "$").test(host) ? 1 : 0;
  return 0;
};
/** The Access apps that guard a route: the best one (exact host over wildcard, then the
 *  longest path) and whether it covers the whole route or only some paths. */
export function guardFor(apps: AccessApp[], hostname: string, path: string): { app: AccessApp; covers: string; whole: boolean } | null {
  const route = path.replace(/^\^/, "").replace(/\/+$/, "");
  let best: { app: AccessApp; covers: string; whole: boolean; score: number } | null = null;
  for (const app of apps) for (const d of app.domains) {
    const { host, path: p } = split(d), h = hostMatch(host, hostname);
    if (!h) continue;
    // An app on a path guards a route only on or under that path; the whole route only when the route itself is under it.
    const whole = !p || (!!route && (route === p || route.startsWith(p + "/")));
    const score = h * 1000 + (whole ? 500 : 0) + p.length;
    if (!best || score > best.score) best = { app, covers: d, whole, score };
  }
  return best && { app: best.app, covers: best.covers, whole: best.whole };
}

const svcHost = (service: string) => { try { return new URL(service).hostname; } catch { return ""; } };
const svcPort = (service: string) => { try { const u = new URL(service); return Number(u.port) || (u.protocol === "https:" ? 443 : u.protocol === "http:" ? 80 : 0); } catch { return 0; } };

export type CfOptions = { token: string; accountId?: string; base?: string; npm?: ProxyRoute[]; logs?: boolean; now?: () => Date };
export async function tunnelView(o: CfOptions): Promise<TunnelView> {
  if (!o.token) throw new Error("Set the Cloudflare API token first (Settings → Connections → Cloudflare).");
  const get = cfClient(o.token, o.base), notes: string[] = [];
  // The account: the setting, else the only one the token can see.
  let account = { id: (o.accountId || "").trim(), name: "" };
  if (!account.id) {
    const accts = await get("/accounts?per_page=50").catch((e: Error) => { throw new Error(`${e.message} Set the account ID in Settings, or give the token Account Settings: Read.`); });
    if (!Array.isArray(accts) || !accts.length) throw new Error("The token can't see any Cloudflare account. Set the account ID in Settings.");
    if (accts.length > 1) notes.push(`The token sees ${accts.length} accounts; showing ${accts[0].name}. Set the account ID in Settings to pick another.`);
    account = { id: String(accts[0].id), name: String(accts[0].name || "") };
  }
  if (!/^[a-f0-9]{32}$/i.test(account.id)) throw new Error("That Cloudflare account ID doesn't look right: it is 32 letters and digits, on the dashboard's Overview page.");
  const A = `/accounts/${account.id}`;
  const dash = (p: string) => `${DASH}/${account.id}${p}`;

  // Tunnels and their routes.
  const rawTunnels = await all(get, `${A}/cfd_tunnel?is_deleted=false`, 100, 5);
  const tunnels: Tunnel[] = [], routes: TunnelRoute[] = [];
  const ingress: { t: Tunnel; rule: any; tunnelAccess: boolean }[] = [];
  for (const t of rawTunnels) {
    const conns = Array.isArray(t.connections) ? t.connections : [];
    const tun: Tunnel = { id: String(t.id), name: String(t.name || t.id), status: String(t.status || "unknown"), connectors: new Set(conns.map((c: any) => c.client_id || c.id)).size,
      colos: [...new Set(conns.map((c: any) => String(c.colo_name || "")).filter(Boolean))] as string[], source: String(t.config_src || (t.remote_config ? "cloudflare" : "local")), version: "", edit: dash(`/access/tunnels/edit/${t.id}`) };
    tunnels.push(tun);
    if (tun.source !== "cloudflare") { notes.push(`Tunnel ${tun.name} is set up in a config file on its machine, so Cloudflare can't list its routes. Orb shows routes for tunnels set up in the dashboard.`); continue; }
    try {
      const c = await get(`${A}/cfd_tunnel/${t.id}/configurations`);
      tun.version = c?.version != null ? String(c.version) : "";
      const ta = !!c?.config?.originRequest?.access?.required;
      for (const rule of c?.config?.ingress || []) if (rule?.hostname) ingress.push({ t: tun, rule, tunnelAccess: ta });
    } catch (e: any) { notes.push(`Tunnel ${tun.name}: ${e.message}`); }
  }

  // Access apps, with their policies (older answers leave them out: ask per app).
  let apps: AccessApp[] = [];
  try {
    const raw = await all(get, `${A}/access/apps`, 100, 10);
    apps = await Promise.all(raw.map(async (a: any) => {
      let pols = Array.isArray(a.policies) ? a.policies : null;
      if (!pols) pols = await get(`${A}/access/apps/${a.id}/policies`).catch(() => []);
      return { id: String(a.id), name: String(a.name || a.domain || a.id), type: String(a.type || "self_hosted"), domains: appDomains(a),
        policies: (pols || []).slice().sort((x: any, y: any) => (x.precedence ?? 0) - (y.precedence ?? 0)).map(policyOf), session: String(a.session_duration || ""), edit: dash(`/access/apps/edit/${a.id}`) };
    }));
  } catch (e: any) { notes.push(`Access apps: ${e.message}`); }

  // Recent sign-ins (optional: needs Access: Audit Logs Read).
  const signIns = new Map<string, SignIns>();
  if (o.logs !== false && apps.length) {
    const since = new Date((o.now?.() ?? new Date()).getTime() - 7 * 86400000).toISOString();
    try {
      const logs = await get(`${A}/access/logs/access_requests?limit=500&direction=desc&since=${encodeURIComponent(since)}`);
      for (const l of Array.isArray(logs) ? logs : []) {
        const key = String(l.app_uid || l.app_domain || "").toLowerCase(); if (!key) continue;
        const s = signIns.get(key) || { last: "", allowed: 0, blocked: 0 };
        if (l.allowed === true) s.allowed++; else s.blocked++;
        const at = String(l.created_at || ""); if (at > s.last) s.last = at;
        signIns.set(key, s);
      }
    } catch (e: any) { notes.push(`Access sign-ins: ${e.message.replace(/ The token needs.*/, "")}. Add Access: Audit Logs Read to the token to see them.`); }
  }

  // NPM's proxy hosts: a route whose name NPM serves, but which the tunnel sends straight to NPM's own
  // target, skips NPM (and the Authentik login NPM adds).
  const npmByName = new Map<string, ProxyRoute>();
  for (const r of o.npm || []) for (const n of r.names) npmByName.set(n.toLowerCase(), r);

  const used = new Set<string>();
  for (const { t, rule, tunnelAccess } of ingress) {
    const hostname = String(rule.hostname).toLowerCase(), path = String(rule.path || ""), service = String(rule.service || "");
    const g = guardFor(apps, hostname, path), host = svcHost(service), notes: string[] = [];
    if (g) used.add(g.app.id);
    const live = g ? g.app.policies : [];
    const allBypass = !!g && live.length > 0 && live.every(p => p.decision === "bypass");
    const state: TunnelRoute["state"] = !g ? "open" : !g.whole ? "part" : allBypass ? "bypass" : "login";
    if (g && !live.length) notes.push("The Access app has no policies, so nobody can get in.");
    if (g && live.some(p => p.who.includes("everyone") && p.decision === "allow")) notes.push("A policy lets everyone in after any sign-in: anyone with an email address can get a code.");
    if (state === "part") notes.push(`Only ${g!.covers} is behind Access; the rest of the hostname is open.`);
    if (/^http_status:/.test(service)) notes.push(`Answers ${service.slice(12)} without reaching any app.`);
    const tokenChecked = tunnelAccess || !!rule.originRequest?.access?.required;
    const n = npmByName.get(hostname);
    if (n && host && host.toLowerCase() === n.host && svcPort(service) === n.port) notes.push("Goes straight to the app, skipping Nginx Proxy Manager and its Authentik login. Point the route at Nginx Proxy Manager.");
    if (rule.originRequest?.noTLSVerify) notes.push("Doesn't check the app's certificate (No TLS Verify).");
    const s = g ? signIns.get(g.app.id.toLowerCase()) || signIns.get(hostname) || null : null;
    routes.push({ hostname, path, service, tunnel: t.name, tunnelId: t.id, state, tokenChecked,
      access: g ? { id: g.app.id, name: g.app.name, policies: live, session: g.app.session, edit: g.app.edit, covers: g.covers } : null,
      system: stackSystem(hostname, host), notes, signIns: s });
  }
  routes.sort((a, b) => a.hostname.localeCompare(b.hostname) || a.path.localeCompare(b.path));
  const accessOnly = apps.filter(a => !used.has(a.id) && a.domains.length && ["self_hosted", "ssh", "vnc", "rdp", "browser_ssh", "browser_vnc", "browser_rdp"].includes(a.type));
  if (!rawTunnels.length) notes.push("The token sees no tunnels in this account. It needs Cloudflare Tunnel: Read.");
  return { account, tunnels, routes, accessOnly, notes,
    links: { tunnels: dash("/access/tunnels"), access: dash("/access/apps") },
    at: (o.now?.() ?? new Date()).toISOString() };
}
