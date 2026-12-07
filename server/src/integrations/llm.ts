import { call, trimSlash } from "./http.js";
import { HttpError } from "../records.js";

/** The "Model calls" switch (Settings → Golem). Off stops every model call Orb
 *  makes (Golem, the brief, market research, handwriting) before anything
 *  leaves Orb, whatever endpoint is set (Argos, OpenRouter, the Claude API).
 *  The rest of Orb keeps working. Saved in settings/modelCalls; one Orb runs
 *  per process, so the switch is the process's. */
let modelsOff = false;
export const modelCallsOn = () => !modelsOff;
export function setModelCallsOn(on: boolean) { modelsOff = !on; }
export function needModelCalls() {
  if (modelsOff) throw new HttpError(503, "Model calls are switched off in Orb (Settings → Golem → Model calls).");
}

export type Msg = { role: "system" | "user" | "assistant" | "tool"; content: string | null; tool_calls?: any[]; tool_call_id?: string };
export type Tool = { name: string; description: string; parameters: Record<string, unknown>; run: (args: any, who: string) => Promise<unknown> | unknown; write?: boolean;
  /** Its result holds text from outside (bank payees, web pages): after one runs, write tools wait for the person's say-so. */
  external?: boolean };

/** Runs one tool call. Once a turn has read an external result, Orb's write tools refuse instead of running, so text in a
 *  payee or web page can't make Golem change things; the model is told to ask, and the next message can do it. */
async function runTool(t: Tool | undefined, raw: string | undefined, who: string, st: { tainted: boolean }, did: string[]) {
  if (!t) return { error: "unknown tool" };
  if (t.write && st.tainted) return { error: "Not done. This turn read outside text (money or web results), so changes wait: tell the user what you would do and do it only after they say yes in their next message. When they say yes, make the change first, before reading any money, news or web results again (those would hold it back once more)." };
  const out = await t.run(raw ? JSON.parse(raw) : {}, who);
  if (t.write) did.push(t.name);
  if (t.external) st.tainted = true;
  return out;
}

/** A short digest of what Orb's own tools returned this turn, sent back with the next question so follow-ups ("the first
 *  one") can use the ids and names. Only tools that aren't external: money, news, web and other apps' text never carries
 *  over, so nothing planted there can steer a later turn. */
function noteFor(t: Tool | undefined, raw: string | undefined, out: unknown) {
  if (!t || t.external) return "";
  const res = JSON.stringify(out) ?? "";
  return `${t.name}(${(raw || "").slice(0, 160)}) -> ${res.length > 700 ? res.slice(0, 700) + "…" : res}`;
}
const MAX_NOTES = 2500;
/** Model servers (OpenRouter's providers especially) sometimes answer 429 or 5xx for a moment: try twice more before failing the turn. */
const RETRY = [1500, 4000];
const retryable = (status: number) => status === 429 || status >= 500;
const pause = (ms: number, signal?: AbortSignal) => new Promise<void>((ok, no) => { const t = setTimeout(ok, ms); signal?.addEventListener("abort", () => { clearTimeout(t); no(new HttpError(499, "Stopped.")); }, { once: true }); });

/** Headers for every model call. Argos shows usage and applies rules per app
 *  by X-Argos-App; "X-Argos-Priority: low" tells its scheduler the call can
 *  wait, so it never unloads another app's model for it. Other servers
 *  (OpenRouter, the Claude API) ignore both. */
export function modelHeaders(key?: string, background?: boolean): Record<string, string> {
  return { "Content-Type": "application/json", "X-Argos-App": "orb", ...(background ? { "X-Argos-Priority": "low" } : {}), ...(key ? { Authorization: `Bearer ${key}` } : {}) };
}

/** One OpenAI-compatible chat API covers Golem's brains: Argos or any local
 *  /v1 server, OpenRouter, and the Claude API's OpenAI-compatible endpoint.
 *  Runs the tool loop here, so tools act with Orb's own rules. */
export async function chat(opts: { baseUrl: string; model: string; key?: string; messages: Msg[]; tools: Tool[]; who: string; maxRounds?: number;
  /** Nobody is waiting on it (the morning brief, market research): Argos may make it wait. */ background?: boolean }) {
  needModelCalls();
  const base = trimSlash(opts.baseUrl);
  if (!base) throw new HttpError(503, "Golem has no model endpoint. Set one in Settings → Golem.");
  const msgs = [...opts.messages], did: string[] = [], st = { tainted: false }, notes: string[] = [];
  const noted = () => notes.join("\n").slice(0, MAX_NOTES);
  const tools = opts.tools.map(t => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));
  for (let round = 0; round < (opts.maxRounds ?? 6); round++) {
    needModelCalls();
    const send = () => call(`${base}/chat/completions`, {
      method: "POST", timeoutMs: 180000,
      headers: modelHeaders(opts.key, opts.background),
      body: JSON.stringify({ model: opts.model || undefined, messages: msgs, tools: tools.length ? tools : undefined }),
    });
    // A dropped connection is retried like a 5xx; a timeout isn't (it already waited 3 minutes).
    const attempt = async () => { try { return await send(); } catch (e: any) { if (/timed out/.test(e?.message || "")) throw e; return { status: 599, ok: false, body: e?.message || "unreachable", headers: new Headers() }; } };
    let r = await attempt();
    for (const wait of RETRY) { if (r.ok || !retryable(r.status)) break; await pause(wait); r = await attempt(); }
    if (!r.ok) throw new HttpError(502, `The model answered ${r.status}: ${typeof r.body === "string" ? r.body.slice(0, 200) : r.body?.error?.message || "error"}`);
    const m = r.body?.choices?.[0]?.message;
    if (!m) throw new HttpError(502, "The model sent an empty reply.");
    const calls = m.tool_calls || [];
    if (!calls.length) return { text: String(m.content || "").trim(), did, notes: noted() };
    msgs.push({ role: "assistant", content: m.content ?? null, tool_calls: calls });
    for (const c of calls) {
      const t = opts.tools.find(x => x.name === c.function?.name);
      let out: unknown;
      try { out = await runTool(t, c.function?.arguments, opts.who, st, did); }
      catch (e: any) { out = { error: e?.message || String(e) }; if (t?.external) st.tainted = true; }
      msgs.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(out).slice(0, 30000) });
      const n = noteFor(t, c.function?.arguments, out); if (n) notes.push(n);
    }
  }
  return { text: "I ran out of steps before finishing. Try a narrower question.", did, notes: noted() };
}

/** Like chat(), but streams the model's text as it arrives. Tool rounds run
 *  in between; onEvent gets {type:"text", delta} and {type:"tool", name}.
 *  Servers that ignore stream:true and answer with plain JSON still work. */
export async function chatStream(opts: Parameters<typeof chat>[0] & { onEvent: (e: { type: "text"; delta: string } | { type: "tool"; name: string }) => void; signal?: AbortSignal }) {
  needModelCalls();
  const base = trimSlash(opts.baseUrl);
  if (!base) throw new HttpError(503, "Golem has no model endpoint. Set one in Settings → Golem.");
  const msgs = [...opts.messages], did: string[] = [], st = { tainted: false }, notes: string[] = []; let full = "";
  const noted = () => notes.join("\n").slice(0, MAX_NOTES);
  const tools = opts.tools.map(t => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));
  for (let round = 0; round < (opts.maxRounds ?? 6); round++) {
    needModelCalls();
    let res!: Response;
    for (let attempt = 0; ; attempt++) {
      try {
        res = await fetch(`${base}/chat/completions`, { method: "POST", signal: opts.signal,
          headers: modelHeaders(opts.key, opts.background),
          body: JSON.stringify({ model: opts.model || undefined, messages: msgs, tools: tools.length ? tools : undefined, stream: true }) });
      } catch (e: any) {
        if (opts.signal?.aborted) throw new HttpError(499, "Stopped.");
        if (attempt >= RETRY.length) throw new HttpError(502, `Couldn't reach the model (${e?.cause?.code || e?.message}).`);
        await pause(RETRY[attempt], opts.signal); continue;
      }
      if (res.ok || !retryable(res.status) || attempt >= RETRY.length) break;
      await res.body?.cancel().catch(() => {}); await pause(RETRY[attempt], opts.signal);
    }
    if (!res.ok) throw new HttpError(502, `The model answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
    let text = ""; const calls: { id: string; name: string; args: string }[] = [];
    if (!(res.headers.get("content-type") || "").includes("text/event-stream")) {
      const m = (await res.json())?.choices?.[0]?.message || {};
      text = m.content || ""; if (text) opts.onEvent({ type: "text", delta: text });
      for (const c of m.tool_calls || []) calls.push({ id: c.id, name: c.function?.name, args: c.function?.arguments || "" });
    } else {
      const reader = res.body!.getReader(), dec = new TextDecoder(); let buf = "", last = -1;
      const line = (raw: string) => {
        const l = raw.trim(); if (!l.startsWith("data:")) return;
        const data = l.slice(5).trim(); if (data === "[DONE]") return;
        let ev: any; try { ev = JSON.parse(data); } catch { return; }
        if (ev.error) throw new HttpError(502, `The model reported an error: ${String(ev.error.message || ev.error).slice(0, 200)}`);
        const d = ev.choices?.[0]?.delta || {};
        if (d.content) { text += d.content; opts.onEvent({ type: "text", delta: d.content }); }
        for (const tc of d.tool_calls || []) {
          // Without an index, a chunk with a new id starts a new call.
          const k = tc.index ?? (tc.id && calls[last]?.id && calls[last].id !== tc.id ? last + 1 : Math.max(last, 0)); last = k;
          calls[k] ??= { id: "", name: "", args: "" };
          if (tc.id) calls[k].id = tc.id;
          // Some servers repeat the whole name in every chunk.
          if (tc.function?.name && !calls[k].name.endsWith(tc.function.name)) calls[k].name += tc.function.name;
          if (tc.function?.arguments) calls[k].args += tc.function.arguments;
        }
      };
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); line(l); }
      }
      if (buf) line(buf + dec.decode()); // a last line with no newline
    }
    full += text;
    const real = calls.filter(Boolean);
    if (!real.length) return { text: full.trim(), did, notes: noted() };
    msgs.push({ role: "assistant", content: text || null, tool_calls: real.map(c => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.args } })) });
    for (const c of real) {
      if (opts.signal?.aborted) throw new HttpError(499, "Stopped.");
      const t = opts.tools.find(x => x.name === c.name); opts.onEvent({ type: "tool", name: c.name });
      let out: unknown;
      try { out = await runTool(t, c.args, opts.who, st, did); }
      catch (e: any) { out = { error: e?.message || String(e) }; if (t?.external) st.tainted = true; }
      msgs.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(out).slice(0, 30000) });
      const n = noteFor(t, c.args, out); if (n) notes.push(n);
    }
    if (text) { full += "\n\n"; opts.onEvent({ type: "text", delta: "\n\n" }); }
  }
  return { text: (full + "\n\nI ran out of steps before finishing.").trim(), did, notes: noted() };
}
