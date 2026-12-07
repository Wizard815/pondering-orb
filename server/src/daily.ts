import type { FastifyInstance } from "fastify";
import type { Records } from "./records.js";
import { HttpError } from "./records.js";
import type { OrbConfig } from "./config.js";
import { secret } from "./config.js";
import type { CalDav } from "./integrations/caldav.js";
import { parseEvents, type CalEvent } from "./integrations/ical.js";
import { weather, news, quotes, feed, okFeeds, type NewsItem } from "./integrations/daily.js";
import { chat } from "./integrations/llm.js";
import { companion, omiDays, isOmiEvent } from "./integrations/companions.js";
import { ffBills, ffOverview } from "./integrations/firefly.js";
import { cpSummary } from "./integrations/coinpile.js";
import type { AllGlance } from "./integrations/allglance.js";
import { today, localDay, localClock, isDay, timeZone } from "./dates.js";

/** Settings → Daily page. */
/** location is the favourite place (shown first, used by the brief); places are the others.
 *  coverage links each headline to its coverage on another site (Ground News by default). */
export type DailySettings = { location: string; places: string[]; units: "F" | "C"; feeds: string[]; favFeed: string; watchlist: string[]; briefOn: boolean; briefHour: number;
  coverage: { on: boolean; label: string; template: string } };
export const COVERAGE_DEFAULT = { on: true, label: "Ground News", template: "https://ground.news/search?query={q}" };
export const DAILY_DEFAULTS: DailySettings = {
  location: "", places: [], units: "F", watchlist: ["SPY", "QQQ", "DIA"], briefOn: true, briefHour: 7, favFeed: "", coverage: COVERAGE_DEFAULT,
  feeds: ["https://feeds.npr.org/1001/rss.xml", "https://feeds.bbci.co.uk/news/world/rss.xml", "https://www.cnbc.com/id/100003114/device/rss/rss.html"],
};
export const dailySettings = (records: Records): DailySettings => {
  const s: any = (records.get("settings", "app") as any)?.daily || {};
  const list = (v: unknown, d: string[]) => (Array.isArray(v) ? v.map(String).map(x => x.trim()).filter(Boolean) : d);
  return { ...DAILY_DEFAULTS, ...s, units: s.units === "C" ? "C" : "F", feeds: list(s.feeds, DAILY_DEFAULTS.feeds), watchlist: list(s.watchlist, DAILY_DEFAULTS.watchlist),
    briefOn: s.briefOn !== false, briefHour: Math.max(0, Math.min(23, Number.isFinite(+s.briefHour) ? Math.round(+s.briefHour) : 7)),
    places: list(s.places, []).filter(p => p !== s.location).slice(0, 20), favFeed: typeof s.favFeed === "string" ? s.favFeed : "",
    coverage: { on: s.coverage?.on !== false, label: String(s.coverage?.label || COVERAGE_DEFAULT.label).slice(0, 40),
      template: /^https:\/\/[^\s]*\{q\}/.test(String(s.coverage?.template || "")) ? String(s.coverage.template) : COVERAGE_DEFAULT.template } };
};

/** Start of a local day (in TZ) as a Date. */
const dayStart = (iso: string) => new Date(`${iso}T00:00:00`);
const addDays = (iso: string, n: number) => localDay(dayStart(iso).getTime() + n * 864e5 + 3 * 3600e3); // +3h keeps DST changes on the right day

export function dailyApi(app: FastifyInstance, deps: { records: Records; dav: CalDav; cfg: () => OrbConfig; guard: any; who: (req: any) => string; glance?: AllGlance; onBrief?: (day: string) => void }) {
  const { records, dav, cfg, guard } = deps;

  /** CalDAV events (every calendar) plus Orb's own events, from a day for n days. */
  async function events(from: string, days: number): Promise<(CalEvent & { day: string })[]> {
    const out: (CalEvent & { day: string })[] = [];
    if (dav.configured) {
      // A CalDAV problem drops only the CalDAV events, not the family calendar or Orb's own.
      const lists = await dav.eventLists().catch(() => []);
      const a = dayStart(from), b = dayStart(addDays(from, days));
      // Omi's day reviews and conversation events are logs of what happened, not plans: the Omi panel shows them.
      for (const l of lists) for (const ics of await dav.events(l, a, b).catch(() => [] as string[])) for (const e of parseEvents(ics)) if (!isOmiEvent(e.uid)) out.push({ ...e, calendar: l.name, day: e.allDay ? e.start : localDay(Date.parse(e.start.endsWith("Z") ? e.start : e.start)) });
    }
    const last = addDays(from, days - 1);
    // The family calendar: dayGLANCE blocks through the ALLGlance gateway (Vikunja has no events calendar).
    const g = deps.glance;
    if (g?.configured) {
      const names = new Map((await g.users().catch(() => [])).map(u => [u.id, u.name]));
      const dates = Array.from({ length: days }, (_, k) => addDays(from, k));
      const plans = await Promise.all(dates.map(d => g.day(d).catch(() => null)));
      for (const p of plans) for (const b of p?.blocks || []) out.push({ uid: `dayglance-${b.id}`, title: b.title + (b.owner && names.get(String(b.owner)) ? ` (${names.get(String(b.owner))})` : ""),
        start: b.start ? `${p!.date}T${b.start}:00` : p!.date, end: "", allDay: !b.start, location: "", calendar: "Family", day: p!.date });
    }
    for (const e of records.list("events") as any[]) if (e.date >= from && e.date <= last) out.push({ uid: e.id, title: e.title, start: e.time ? `${e.date}T${e.time}:00` : e.date, end: "", allDay: !e.time, location: "", calendar: "Orb", day: e.date });
    // An all-day event that spans several days shows on each of them.
    const spread = out.flatMap(e => {
      if (!e.allDay || !e.end || e.end <= addDays(e.start, 1)) return [e];
      const days: typeof out = []; for (let d = e.start; d < e.end && days.length < 31; d = addDays(d, 1)) if (d >= from && d <= last) days.push({ ...e, day: d });
      return days;
    });
    return spread.filter(e => e.day >= from && e.day <= last).sort((x, y) => x.day.localeCompare(y.day) || Number(y.allDay) - Number(x.allDay) || (Date.parse(x.start) || 0) - (Date.parse(y.start) || 0) || x.start.localeCompare(y.start));
  }

  const PRIO: Record<number, string> = { 1: "Do now", 2: "Urgent", 3: "High", 4: "High", 5: "Medium", 6: "Low", 7: "Low", 8: "Low", 9: "Low" };
  /** Everything the brief is written from. Any one source failing leaves a note, not a failed brief. */
  async function gather(day = today()) {
    const s = dailySettings(records), notes: string[] = [];
    const safe = async <T>(what: string, f: () => Promise<T>): Promise<T | null> => { try { return await f(); } catch (e: any) { notes.push(`${what}: ${e.message}`); return null; } };
    const [wx, headlines, prices, cal] = await Promise.all([
      s.location ? safe("Weather", () => weather(s.location, s.units)) : Promise.resolve(null),
      safe("News", () => news(s.feeds, 15)),
      s.watchlist.length ? safe("Stocks", () => quotes(s.watchlist)) : Promise.resolve([]),
      safe("Calendar", () => events(day, 7)),
    ]);
    const tasks = (records.list("tasks") as any[]).filter(t => !t.done)
      .sort((a, b) => (a.priority || 10) - (b.priority || 10) || String(a.due || "9").localeCompare(String(b.due || "9"))).slice(0, 15)
      .map(t => ({ title: t.title, list: t.list, due: t.due || "", priority: PRIO[t.priority] || "", overdue: !!t.due && t.due < day, dueToday: t.due === day, fromOmi: t.source === "omi" }));
    const chores = (records.list("chores") as any[]).map(c => ({ name: c.name, due: c.lastDone ? addDays(c.lastDone, Number(c.everyDays) || 7) : day })).filter(c => c.due <= addDays(day, 2)).sort((a, b) => a.due.localeCompare(b.due));
    // Your own apps, read only: Firefly III's month and Omi's recap of yesterday.
    const yaml = String((records.get("settings", "apps") as any)?.yaml || ""), ff = companion(yaml, "firefly"), om = companion(yaml, "omi");
    const fin = ff ? await safe("Firefly III", () => ffOverview(ff)) : null;
    // Coinpile adds what Firefly has no place for: savings, goals, alerts (CD maturities), the forecast, Robinhood.
    const cp = companion(yaml, "coinpile"), coin = cp ? await safe("Coinpile", () => cpSummary(cp)) : null;
    const omi = om ? await safe("Omi", async () => (await omiDays(om, 1, addDays(day, -1)))[0] || null) : null;
    const omiTasks = tasks.filter(t => t.fromOmi).length;
    return { day, timeZone: timeZone(), weather: wx, news: headlines || [], stocks: prices || [], events: cal || [], tasks, chores, notes,
      finances: fin && { currency: fin.summary.currency, netWorth: fin.summary.netWorth, spentThisMonth: fin.summary.spent, earnedThisMonth: fin.summary.earned, leftToSpend: fin.summary.leftToSpend, billsUnpaid: fin.summary.billsUnpaid,
        billsThisWeek: fin.bills.filter(b => !b.paid && b.date <= addDays(day, 6)).map(b => ({ day: b.date, name: b.name, amount: b.amount })),
        budgetsNearLimit: fin.budgets.filter(b => b.pct >= 90).map(b => ({ name: b.name, spent: b.spent, limit: b.amount, pctUsed: b.pct })) },
      coinpile: coin && { netWorth: fin ? undefined : coin.netWorth, savings: coin.savings, goals: coin.goals?.map(g => ({ name: g.name, pctFunded: g.pct !== null ? Math.round(g.pct * 100) : null })),
        spendingForecast: coin.spending && { soFar: coin.spending.soFar, projected: coin.spending.projected, pctOfIncome: coin.spending.pctOfIncome !== null ? Math.round(coin.spending.pctOfIncome * 100) : null, leftAfter: coin.spending.leftAfter },
        alerts: (coin.alertList || []).filter(a => a.severity !== "info").map(a => ({ severity: a.severity, title: a.title })),
        maturitiesThisWeek: coin.maturities.filter(m => m.date <= addDays(day, 6)).map(m => ({ day: m.date, title: m.title, detail: m.detail })),
        billsThisWeek: fin ? undefined : (coin.billList || []).filter(b => b.date >= day && b.date <= addDays(day, 6)).map(b => ({ day: b.date, name: b.name, amount: b.amount })),
        budgetsNearLimit: fin || !coin.budgets ? undefined : coin.budgets.items.filter(b => b.limit && b.spent !== null && b.spent / b.limit >= 0.9).map(b => ({ name: b.name, spent: b.spent, limit: b.limit, pctUsed: Math.round((b.spent as number) / (b.limit as number) * 100) })),
        nextPaycheck: coin.paycheck && coin.paycheck.date <= addDays(day, 6) ? coin.paycheck : undefined,
        thisWeek: coin.week && { moneyOut: coin.week.moneyOut, moneyIn: coin.week.moneyIn, vsLastWeek: coin.week.outChange, netWorthChange: coin.week.netWorthChange, biggest: coin.week.biggest } },
      omiYesterday: omi && { headline: omi.headline, overview: omi.overview.slice(0, 800), decisions: omi.decisions, questions: omi.questions }, omiOpenTasks: omiTasks };
  }

  /** The morning brief, written by Golem's model from gather(). Stored per day in "daily". */
  async function writeBrief(day = today(), who = "orb") {
    const g = cfg().golem, data = await gather(day);
    const compact = {
      ...data,
      news: data.news.slice(0, 12).map((n: NewsItem) => ({ title: n.title, source: n.source })),
      stocks: data.stocks.map((q: any) => q.error ? { symbol: q.symbol, error: q.error } : { symbol: q.symbol, price: +q.price.toFixed(2), changePct: +q.changePct.toFixed(2) }),
      events: data.events.map(e => ({ day: e.day, time: e.allDay ? "all day" : localClock(e.start) || e.start, title: e.title, calendar: e.calendar })),
    };
    let text = "";
    try {
      const r = await chat({ baseUrl: g.baseUrl, model: g.model, key: secret(g.keyEnv), who, background: who === "orb", tools: [], maxRounds: 1, messages: [
        { role: "system", content: "You are Golem, the stone servant of the Pondering Orb, writing the user's morning brief. Plain, warm and short, with a light touch of wizard flavour. Markdown. Sections in this order: a one-line greeting with the weather; **Today** (events with times, tasks due or overdue, chores due); **This week** (the notable events); **Tasks to pick up** (top 3 by priority; tasks marked fromOmi came from Omi); **Money** (only if finances or coinpile is present: bills due this week with amounts, budgets near or over their limit, one line on this month (spent, earned, left to spend), the spending forecast as a share of income, critical or warning alerts, CDs maturing this week, the next paycheck split if it lands this week (amount, bills before the next one, what is left), and from coinpile.thisWeek one line on this week against last); **Yesterday, per Omi** (two lines from omiYesterday, only if present); **News** (5 bullets, one line each, most important first); **Markets** (one line on the watchlist, and net worth from finances only if present). Use only the data given; never invent events, tasks or prices. If a source failed, say so in one short line." },
        { role: "user", content: `Today is ${day} (${data.timeZone}). Data:\n${JSON.stringify(compact).slice(0, 24000)}` }] });
      text = r.text;
    } catch (e: any) { text = `_The Golem couldn't write today's brief: ${e.message}_`; }
    const id = day, doc = { date: day, brief: text, generatedAt: Date.now(), by: who, notes: data.notes };
    return records.get("daily", id) ? records.put("daily", id, doc) : records.create("daily", doc, id);
  }

  /** Firefly III's bills still to pay, for Today and This week. */
  app.get("/api/daily/bills", { preHandler: guard }, async (req: any) => {
    const yaml = String((records.get("settings", "apps") as any)?.yaml || ""), ff = companion(yaml, "firefly");
    const from = today(), to = addDays(from, Math.max(1, Math.min(31, Number(req.query.days) || 7)) - 1);
    // Firefly's bills when it's set up (Coinpile's list holds the same bills); Coinpile's list otherwise.
    if (ff) return (await ffBills(ff, from, to)).filter(b => !b.paid).map(b => ({ date: b.date, name: b.name, amount: b.amount, person: "", paidBy: "me" }));
    const cp = companion(yaml, "coinpile"); if (!cp) return [];
    return ((await cpSummary(cp)).billList || []).filter(b => b.date >= from && b.date <= to).map(b => ({ date: b.date, name: b.name, amount: b.amount, person: "", paidBy: "me" }));
  });
  /** CDs and bonds maturing (or matured and sitting idle), from Coinpile's shared alert list, for Today and This week. */
  app.get("/api/daily/maturities", { preHandler: guard }, async (req: any) => {
    const cp = companion(String((records.get("settings", "apps") as any)?.yaml || ""), "coinpile"); if (!cp) return [];
    const from = today(), to = addDays(from, Math.max(1, Math.min(60, Number(req.query.days) || 7)) - 1);
    // A matured CD still sitting there stays on Today until it is handled.
    return (await cpSummary(cp)).maturities.filter(m => (m.kind === "matured_idle" ? m.date <= to : m.date >= from && m.date <= to)).map(m => ({ ...m, date: m.kind === "matured_idle" && m.date < from ? from : m.date }));
  });
  // Weather for the favourite place, or another of your places.
  app.get("/api/daily/weather", { preHandler: guard }, async (req: any) => {
    const s = dailySettings(records), want = String(req.query.place || "").trim();
    if (want && want !== s.location && !s.places.includes(want)) throw new HttpError(400, "That place isn't in your list (Settings → Daily page).");
    return weather(want || s.location, s.units);
  });
  /** Your feeds with their names and sites (and how many items each has now). */
  app.get("/api/daily/feeds", { preHandler: guard }, async () => {
    const s = dailySettings(records);
    return { favourite: s.favFeed, coverage: s.coverage, feeds: (await Promise.all(okFeeds(s.feeds).map(f => feed(f)))).map(f => ({ url: f.url, title: f.title, site: f.site, count: f.items.length, error: f.error })) };
  });
  /** News from one of your feeds (?feed=<its address>), or all of them. */
  app.get("/api/daily/news", { preHandler: guard }, async (req: any) => {
    const s = dailySettings(records), one = String(req.query.feed || "");
    if (!one) return news(s.feeds, 25);
    if (!okFeeds(s.feeds).includes(one)) throw new HttpError(400, "That feed isn't in your list.");
    const f = await feed(one); if (f.error && !f.items.length) throw new HttpError(502, `${f.title}: ${f.error}`);
    return f.items.slice(0, 40);
  });
  // ?w=A,B: the list the page shows right now (it may be saving a change); else the saved watchlist.
  app.get("/api/daily/quotes", { preHandler: guard }, async (req: any) => { const w = String(req.query.w || "").split(",").map(x => x.trim()).filter(Boolean).slice(0, 40); return quotes(w.length ? w : dailySettings(records).watchlist); });
  app.get("/api/daily/events", { preHandler: guard }, async (req: any) => {
    const from = req.query.from ? String(req.query.from) : today(); if (!isDay(from)) throw new HttpError(400, "from must be YYYY-MM-DD.");
    return events(from, Math.max(1, Math.min(42, Number(req.query.days) || 7)));
  });
  app.post("/api/daily/brief", { preHandler: guard }, async (req: any) => {
    const day = req.body?.date ? String(req.body.date) : today(); if (!isDay(day)) throw new HttpError(400, "date must be YYYY-MM-DD.");
    return writeBrief(day, deps.who(req));
  });

  let running = false;
  /** Called every few minutes: writes today's brief once the morning hour has passed. */
  async function morningTick() {
    const s = dailySettings(records), day = today();
    if (!s.briefOn || running || records.get("daily", day) || new Date().getHours() < s.briefHour) return;
    running = true; try { await writeBrief(day); deps.onBrief?.(day); } finally { running = false; }
  }
  return { gather, writeBrief, morningTick, events };
}
