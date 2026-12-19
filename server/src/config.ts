import { readFileSync, existsSync } from "node:fs";
import { parse } from "yaml";
import { isSealed, unseal } from "./sealed.js";

/** Settings that come from orb.yaml. Secrets never live here: the YAML names
 *  environment variables (`*_env`) and the server reads them at call time. */
export interface OrbConfig {
  port: number;
  logMax: number;
  golem: { baseUrl: string; model: string; keyEnv: string; canWrite: boolean };
  upstream: { baseUrl: string; headerEnv?: string };
  uptime: { baseUrl: string; statusPage: string; userEnv: string; passwordEnv: string; ignore?: string[] };
  system: { proc: string; docker: string; disks: string[] };
  caldav: { url: string; userEnv: string; passwordEnv: string; choresList: string };
  wiki: { baseUrl: string; tokenEnv: string; vault: string };
  hermes: { baseUrl: string; userEnv: string; passwordEnv: string; publicUrl?: string };
  allglance: { baseUrl: string; tokenEnv: string };
  unraid: { baseUrl: string; tokenEnv: string; linkHost: string };
  /** Milaclone (Miladash): its address as your browser reaches it, shown in the Ideas tab. Golem reads its boards at apiUrl
   *  (default: url) with the key in keyEnv when Milaclone has API_KEY set. */
  milaclone: { url: string; apiUrl?: string; keyEnv?: string };
  /** Reverse proxy and DNS, read only, so app links use names that work (see integrations/proxies.ts). */
  npm: { baseUrl: string; emailEnv: string; passwordEnv: string };
  nginx: { confDir: string; domain: string };
  technitium: { baseUrl: string; tokenEnv: string };
  /** Cloudflare tunnel and Access, read only, for the Tunnel page (integrations/cloudflare.ts). apiUrl is fixed by
   *  orb.yaml (tests point it at a fake); Settings only sets the account and the token's variable. */
  cloudflare: { accountId: string; tokenEnv: string; apiUrl: string };
  /** ntfy push notifications: the server's address, one protected topic, and the variable holding an access token
   *  with write access to it. events: which alerts to send (uptime, outbox, brief, media; empty = all). */
  ntfy: { url: string; topic: string; tokenEnv: string; events: string };
  pollMinutes: number;
}

const DEFAULTS: OrbConfig = {
  port: 8095,
  logMax: 50,
  golem: { baseUrl: "http://argos:8080/v1", model: "", keyEnv: "", canWrite: true },
  upstream: { baseUrl: "" },
  uptime: { baseUrl: "", statusPage: "orb", userEnv: "UPTIME_KUMA_USER", passwordEnv: "UPTIME_KUMA_PASSWORD" },
  system: { proc: "/proc", docker: "", disks: ["/"] },
  caldav: { url: "", userEnv: "CALDAV_USER", passwordEnv: "CALDAV_PASSWORD", choresList: "Chores" },
  wiki: { baseUrl: "http://llmwiki:27123", tokenEnv: "WIKI_API_KEY", vault: "/vault" },
  hermes: { baseUrl: "", userEnv: "HERMES_USER", passwordEnv: "HERMES_PASSWORD", publicUrl: "" },
  allglance: { baseUrl: "", tokenEnv: "ALLGLANCE_TOKEN" },
  unraid: { baseUrl: "", tokenEnv: "UNRAID_TOKEN", linkHost: "" },
  milaclone: { url: "", apiUrl: "", keyEnv: "MILACLONE_API_KEY" },
  npm: { baseUrl: "", emailEnv: "NPM_EMAIL", passwordEnv: "NPM_PASSWORD" },
  nginx: { confDir: "", domain: "" },
  technitium: { baseUrl: "", tokenEnv: "TECHNITIUM_TOKEN" },
  cloudflare: { accountId: "", tokenEnv: "CLOUDFLARE_API_TOKEN", apiUrl: "https://api.cloudflare.com/client/v4" },
  ntfy: { url: "", topic: "", tokenEnv: "NTFY_TOKEN", events: "" },
  pollMinutes: 15,
};

type Raw = Record<string, any>;
const camel = (s: string) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
function camelize(v: any): any {
  if (Array.isArray(v)) return v.map(camelize);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [camel(k), camelize(x)]));
  return v;
}

/** golem: either flat (base_url, model, key_env, can_write) or
 *  provider: local|frontier with a block for each; can_write applies to both. */
function golemFrom(g: any): OrbConfig["golem"] {
  if (!g || typeof g !== "object") return { ...DEFAULTS.golem };
  const { provider, local, frontier, ...flat } = g;
  const pick = provider === "frontier" ? frontier : local;
  return { ...DEFAULTS.golem, ...flat, ...(pick && typeof pick === "object" ? pick : {}), ...(g.canWrite !== undefined ? { canWrite: g.canWrite !== false } : {}) };
}

export function loadConfig(path = process.env.ORB_CONFIG || "/config/orb.yaml", env = process.env): OrbConfig {
  let raw: Raw = {};
  if (existsSync(path)) raw = camelize(parse(readFileSync(path, "utf8")) || {});
  const c: OrbConfig = {
    ...DEFAULTS, ...raw,
    golem: golemFrom(raw.golem),
    upstream: { ...DEFAULTS.upstream, ...(raw.upstream ?? {}) },
    uptime: { ...DEFAULTS.uptime, ...(raw.uptime ?? {}) },
    system: { ...DEFAULTS.system, ...(raw.system ?? {}) },
    caldav: { ...DEFAULTS.caldav, ...(raw.caldav ?? {}) },
    wiki: { ...DEFAULTS.wiki, ...(raw.wiki ?? {}) },
    hermes: { ...DEFAULTS.hermes, ...(raw.hermes ?? {}) },
    allglance: { ...DEFAULTS.allglance, ...(raw.allglance ?? {}) },
    unraid: { ...DEFAULTS.unraid, ...(raw.unraid ?? {}) },
    milaclone: { ...DEFAULTS.milaclone, ...(raw.milaclone ?? {}) },
    npm: { ...DEFAULTS.npm, ...(raw.npm ?? {}) },
    nginx: { ...DEFAULTS.nginx, ...(raw.nginx ?? {}) },
    technitium: { ...DEFAULTS.technitium, ...(raw.technitium ?? {}) },
    cloudflare: { ...DEFAULTS.cloudflare, ...(raw.cloudflare ?? {}) },
    ntfy: { ...DEFAULTS.ntfy, ...(raw.ntfy ?? {}) },
  };
  // Addresses can also come from the environment (docker-compose.example.yml).
  // orb.yaml wins when it sets the same thing, so editing the YAML always works.
  const has = (sec: string, key: string) => raw[sec] && raw[sec][key] !== undefined && raw[sec][key] !== null && raw[sec][key] !== "";
  if (env.PORT && raw.port === undefined) c.port = Number(env.PORT);
  if (env.UPSTREAM_URL && !has("upstream", "baseUrl")) c.upstream.baseUrl = env.UPSTREAM_URL;
  if (env.UPTIME_URL && !has("uptime", "baseUrl")) c.uptime.baseUrl = env.UPTIME_URL;
  if (env.ARGOS_URL && !raw.golem?.baseUrl && !raw.golem?.local?.baseUrl && raw.golem?.provider !== "frontier") c.golem.baseUrl = env.ARGOS_URL.replace(/\/$/, "") + "/v1";
  if (env.WIKI_URL && !has("wiki", "baseUrl")) c.wiki.baseUrl = env.WIKI_URL;
  if (env.HERMES_URL && !has("hermes", "baseUrl")) c.hermes.baseUrl = env.HERMES_URL;
  // Links people click (Watch, Chat) need Studio's browser address, which can differ from the container one.
  if (env.HERMES_PUBLIC_URL && !has("hermes", "publicUrl")) c.hermes.publicUrl = env.HERMES_PUBLIC_URL;
  if (env.ALLGLANCE_URL && !has("allglance", "baseUrl")) c.allglance.baseUrl = env.ALLGLANCE_URL;
  if (env.NPM_URL && !has("npm", "baseUrl")) c.npm.baseUrl = env.NPM_URL;
  if (env.NGINX_CONF_DIR && !has("nginx", "confDir")) c.nginx.confDir = env.NGINX_CONF_DIR;
  if (env.NGINX_DOMAIN && !has("nginx", "domain")) c.nginx.domain = env.NGINX_DOMAIN;
  if (env.NTFY_URL && !has("ntfy", "url")) c.ntfy.url = env.NTFY_URL;
  if (env.NTFY_TOPIC && !has("ntfy", "topic")) c.ntfy.topic = env.NTFY_TOPIC;
  if (env.TECHNITIUM_URL && !has("technitium", "baseUrl")) c.technitium.baseUrl = env.TECHNITIUM_URL;
  if (env.CLOUDFLARE_ACCOUNT_ID && !has("cloudflare", "accountId")) c.cloudflare.accountId = env.CLOUDFLARE_ACCOUNT_ID;
  if (env.MILACLONE_URL && !has("milaclone", "url")) c.milaclone.url = env.MILACLONE_URL;
  if (env.MILACLONE_API_URL && !has("milaclone", "apiUrl")) c.milaclone.apiUrl = env.MILACLONE_API_URL;
  if (env.UNRAID_URL && !has("unraid", "baseUrl")) c.unraid.baseUrl = env.UNRAID_URL;
  if (env.UNRAID_LINK_HOST && !has("unraid", "linkHost")) c.unraid.linkHost = env.UNRAID_LINK_HOST;
  if (env.DOCKER_HOST && !has("system", "docker")) c.system.docker = env.DOCKER_HOST;
  if (env.ORB_PROC && !has("system", "proc")) c.system.proc = env.ORB_PROC;
  return c;
}

/** Env var names a setting may point a key at: plain upper-case names, and
 *  never Orb's own (ORB_PASSWORD, ORB_API_TOKENS ...). */
export const okEnvName = (n: unknown) => typeof n === "string" && /^[A-Z_][A-Z0-9_]{0,63}$/.test(n) && !n.startsWith("ORB_");
/** A variable name, or a secret sealed from Settings (see sealed.ts). */
export const okSecretRef = (n: unknown) => okEnvName(n) || isSealed(n);
export const secret = (name?: string) => (isSealed(name) ? unseal(name) : okEnvName(name) ? process.env[name!] || "" : "");
/** Settings from the web app with any unsafe *Env name dropped. */
export function envSafe(o: unknown): Record<string, any> {
  if (!o || typeof o !== "object") return {};
  return Object.fromEntries(Object.entries(o as Record<string, any>).filter(([k, v]) => !/Env$/.test(k) || okSecretRef(v))); // an empty name keeps the default
}
