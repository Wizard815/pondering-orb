import { parse } from "yaml";
import { call, trimSlash } from "./http.js";
import { secret } from "../config.js";
import { HttpError } from "../records.js";
import { omiDays, omiConversations } from "./companions.js";
import { ffOverview } from "./firefly.js";
import { cpSummary } from "./coinpile.js";
import { immichWidget } from "./immich.js";
import { arrWidget, tautulliWidget, seerrWidget } from "./media.js";
import type { Store } from "../db.js";

/** Live app panels. Each app in the apps YAML may have
 *    widget: { type: plex | sabnzbd | immich | sonarr | radarr | tautulli | seerr | mediacheck | custom | ..., url: http://..., key_env: NAME }
 *  The server calls the app with the key from the named environment variable
 *  and hands the browser a small JSON shape; the key never reaches the page.
 *
 *  `custom` is the escape hatch for any app with no dedicated type: the
 *  server GETs `url` (sending `key_env`'s value as a Bearer token, if given)
 *  and expects back { title?, status?: "ok"|"warn"|"err", lines?: string[] }.
 *  `mediacheck` has no url - it just reads a doc this Orb's own DB already
 *  holds (written by an external script, no HTTP round trip needed). */
export type WidgetCfg = { type: string; url: string; keyEnv?: string; link?: string };
export function widgetsFrom(yaml: string): Record<string, WidgetCfg> {
  const out: Record<string, WidgetCfg> = {};
  let c: any = {}; try { c = parse(yaml || "") || {}; } catch { return out; }
  for (const g of Array.isArray(c.groups) ? c.groups : []) for (const a of Array.isArray(g?.apps) ? g.apps : []) {
    const w = a?.widget; if (!a?.name || !w || typeof w !== "object" || !w.type) continue;
    out[String(a.name)] = { type: String(w.type), url: String(w.url || a.url || ""), keyEnv: w.key_env || w.keyEnv, ...(a.url ? { link: String(a.url) } : {}) };
  }
  return out;
}

const cache = new Map<string, { at: number; data: unknown }>();
export async function widgetData(name: string, w: WidgetCfg, store?: Store) {
  // Keyed by the address too, so pointing a widget somewhere else shows the change at once.
  const ck = `${name}|${w.type}|${w.url}`;
  const hit = cache.get(ck); if (hit && Date.now() - hit.at < 10000) return hit.data;

  if (w.type === "mediacheck") {
    const doc = store?.get("status", "media_check") as any;
    const data = doc ? { type: "mediacheck", ...doc } : { type: "mediacheck", lines: ["No run recorded yet."] };
    cache.set(ck, { at: Date.now(), data }); return data;
  }

  const base = trimSlash(w.url); if (!base) throw new HttpError(400, `${name}'s widget has no url.`);
  const key = secret(w.keyEnv);
  let data: unknown;
  if (w.type === "plex") {
    const r = await call(`${base}/status/sessions`, { headers: { Accept: "application/json", ...(key ? { "X-Plex-Token": key } : {}) } });
    if (r.status === 401) throw new HttpError(502, `Plex refused the token${w.keyEnv ? ` in ${w.keyEnv}` : ""}.`);
    if (!r.ok) throw new HttpError(502, `Plex answered ${r.status}.`);
    const md: any[] = r.body?.MediaContainer?.Metadata || [];
    data = { type: "plex", sessions: md.map(m => ({
      title: m.type === "episode" ? `${m.grandparentTitle} · S${String(m.parentIndex ?? "").padStart(2, "0")}E${String(m.index ?? "").padStart(2, "0")} ${m.title}` : m.title,
      user: m.User?.title || "", player: m.Player?.title || m.Player?.product || "", state: m.Player?.state || "",
      progress: m.duration ? Math.round(((m.viewOffset || 0) / m.duration) * 100) : 0,
      transcode: !!m.TranscodeSession, })) };
  } else if (w.type === "sabnzbd") {
    const r = await call(`${base}/api?mode=queue&output=json&apikey=${encodeURIComponent(key)}`);
    if (!r.ok || r.body?.status === false) throw new HttpError(502, `SABnzbd answered ${r.status}${r.body?.error ? ": " + r.body.error : ""}.`);
    const q = r.body?.queue || {};
    data = { type: "sabnzbd", speed: q.speed ? `${q.speed}B/s` : "", timeleft: q.timeleft || "", paused: !!q.paused, sizeLeft: q.sizeleft || "",
      queue: (q.slots || []).slice(0, 8).map((s: any) => ({ name: s.filename, pct: Number(s.percentage) || 0, size: s.size || "", status: s.status || "" })) };
  } else if (w.type === "firefly") {
    data = { type: "firefly", ...(await ffOverview({ name, url: w.url, keyEnv: w.keyEnv })) };
  } else if (w.type === "coinpile") {
    data = { type: "coinpile", ...(await cpSummary({ name, url: w.url, keyEnv: w.keyEnv })) };
  } else if (w.type === "radio") {
    // Radio Tower: the assistants' morning stand-ups, newest first. Its token reads only these.
    if (!key) throw new HttpError(400, `${w.keyEnv || "The stand-up token"} is empty. Make one with \`radio-tower key orb\` and put it in RADIO_STANDUP_TOKEN on both sides.`);
    const r = await call(`${base}/v1/standups?limit=7`, { headers: { Authorization: `Bearer ${key}` } });
    if (r.status === 401) throw new HttpError(502, `Radio Tower refused the token${w.keyEnv ? ` in ${w.keyEnv}` : ""}. It must match RADIO_STANDUP_TOKEN there.`);
    if (!r.ok) throw new HttpError(502, `Radio Tower answered ${r.status}.`);
    const list: any[] = Array.isArray(r.body?.standups) ? r.body.standups : [];
    data = { type: "radio", link: w.link || base, standupAt: String(r.body?.standup_at || ""),
      standups: list.slice(0, 7).map(s => ({ id: Number(s.id) || 0, at: new Date(Number(s.created) * 1000).toISOString(), text: String(s.text || "").slice(0, 4000) })) };
  } else if (w.type === "omi") {
    const c = { name, url: w.url, keyEnv: w.keyEnv };
    const [days, convs] = await Promise.all([omiDays(c, 2), omiConversations(c, 5)]);
    data = { type: "omi", day: days[0] || null, conversations: convs };
  } else if (w.type === "immich") {
    data = await immichWidget(w);
  } else if (w.type === "sonarr" || w.type === "radarr") {
    data = await arrWidget(w.type, w);
  } else if (w.type === "tautulli") {
    data = await tautulliWidget(w);
  } else if (w.type === "seerr" || w.type === "jellyseerr" || w.type === "overseerr") {
    data = await seerrWidget(w);
  } else if (w.type === "custom") {
    const r = await call(base, { headers: key ? { Authorization: `Bearer ${key}` } : {} });
    if (!r.ok) throw new HttpError(502, `${name} answered ${r.status}.`);
    const b: any = r.body || {};
    data = { type: "custom", title: b.title || name, status: b.status || "ok", lines: Array.isArray(b.lines) ? b.lines.slice(0, 10) : [] };
  } else throw new HttpError(400, `No live view for widget type ${w.type}.`);
  cache.set(ck, { at: Date.now(), data }); return data;
}
