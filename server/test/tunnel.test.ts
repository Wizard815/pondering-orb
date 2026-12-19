import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { guardFor, policyOf, stackSystem, appDomains } from "../src/integrations/cloudflare.js";

const serve = (h: (req: any, res: any, body: string) => void) => new Promise<{ url: string; close: () => void }>(ok => {
  const s = createServer((req, res) => { let b = ""; req.on("data", c => (b += c)); req.on("end", () => h(req, res, b)); }).listen(0, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${(s.address() as any).port}`, close: () => s.close() }));
});
const J = (res: any, o: unknown, c = 200) => { res.writeHead(c, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
const ACCT = "0123456789abcdef0123456789abcdef";

/** A stand-in Cloudflare API: one dashboard tunnel, one tunnel set up in a file, four Access apps. */
async function fakeCloudflare(opts: { logs?: boolean } = {}) {
  const seen: string[] = [];
  const s = await serve((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    if (req.headers.authorization !== "Bearer cf-read") return J(res, { success: false, errors: [{ message: "Invalid API Token" }] }, 401);
    const u = new URL(req.url, "http://x"), p = u.pathname, page = Number(u.searchParams.get("page") || 1);
    const list = (r: any[]) => J(res, { success: true, result: page === 1 ? r : [] });
    if (p === "/accounts") return list([{ id: ACCT, name: "Fellas" }]);
    if (p === `/accounts/${ACCT}/cfd_tunnel`) return list([
      { id: "t1", name: "raidlab", status: "healthy", config_src: "cloudflare", connections: [{ client_id: "c1", colo_name: "ord01" }, { client_id: "c1", colo_name: "ord08" }] },
      { id: "t2", name: "old-yaml", status: "down", config_src: "local", connections: [] },
    ]);
    if (p === `/accounts/${ACCT}/cfd_tunnel/t1/configurations`) return J(res, { success: true, result: { version: 42, source: "cloudflare", config: { ingress: [
      { hostname: "argos.example.com", service: "http://nginx-proxy-manager:80" },
      { hostname: "faith.example.com", service: "http://faith:8097" },
      { hostname: "plex.example.com", service: "http://192.168.1.5:32400" },
      { hostname: "studiohermes.example.com", service: "http://hermes-studio:8648", originRequest: { access: { required: true, teamName: "fellas", audTag: ["x"] } } },
      { hostname: "files.example.com", service: "http://copyparty:3923" },
      { hostname: "spotify.example.com", service: "http://spotiarr:3000" },
      { service: "http_status:404" },
    ] } } });
    if (p === `/accounts/${ACCT}/access/apps`) return list([
      { id: "a-argos", name: "Argos", type: "self_hosted", domain: "argos.example.com", session_duration: "24h",
        policies: [{ name: "Admin", decision: "allow", precedence: 1, include: [{ oidc: { claim_name: "groups", claim_value: "admin" } }, { email: { email: "me@example.com" } }] }] },
      // No policies in the list answer: Orb asks for them.
      { id: "a-studio", name: "Studio", type: "self_hosted", destinations: [{ type: "public", uri: "studiohermes.example.com" }] },
      { id: "a-files", name: "Files share", type: "self_hosted", self_hosted_domains: ["files.example.com/share"], policies: [{ name: "Admin", decision: "allow", include: [{ email: { email: "me@example.com" } }] }] },
      { id: "a-spot", name: "Spotify", type: "self_hosted", domain: "spotify.example.com", policies: [{ name: "Open", decision: "bypass", include: [{ everyone: {} }] }] },
      { id: "a-gone", name: "Old Grafana", type: "self_hosted", domain: "grafana.example.com", policies: [] },
    ]);
    if (p === `/accounts/${ACCT}/access/apps/a-studio/policies`) return J(res, { success: true, result: [{ name: "Admin", decision: "allow", include: [{ group: { id: "g-admins" } }] }] });
    if (p === `/accounts/${ACCT}/access/logs/access_requests`) {
      if (opts.logs === false) return J(res, { success: false, errors: [{ message: "Authentication error" }] }, 403);
      return J(res, { success: true, result: [
        { app_uid: "a-argos", app_domain: "argos.example.com", allowed: true, created_at: "2026-12-19T10:00:00Z", user_email: "me@example.com" },
        { app_uid: "a-argos", app_domain: "argos.example.com", allowed: false, created_at: "2026-12-18T10:00:00Z", user_email: "x@bad.com" },
      ] });
    }
    J(res, { success: false, errors: [{ message: "no route" }] }, 404);
  });
  return { ...s, seen };
}
async function fakeNpm() {
  return serve((req, res) => {
    if (req.url === "/api/tokens") return J(res, { token: "t" });
    if (req.url === "/api/nginx/proxy-hosts") return J(res, [
      { domain_names: ["argos.example.com"], forward_host: "argos", forward_port: 8080, certificate_id: 1, enabled: true },
      { domain_names: ["faith.example.com"], forward_host: "faith", forward_port: 8097, certificate_id: 1, enabled: true },
    ]);
    J(res, {}, 404);
  });
}

test("TestTunnel_RoutesAccessStackAndFindings", async () => {
  const cf = await fakeCloudflare(), npm = await fakeNpm();
  Object.assign(process.env, { TUN_CF: "cf-read", TUN_A: "a", TUN_B: "b" });
  try {
    const base = loadConfig("/nonexistent.yaml", { NPM_URL: npm.url });
    const config = { ...base, npm: { ...base.npm, emailEnv: "TUN_A", passwordEnv: "TUN_B" }, cloudflare: { ...base.cloudflare, tokenEnv: "TUN_CF", apiUrl: cf.url } };
    const { app } = await buildApp({ config });
    const v = (await app.inject({ method: "GET", url: "/api/tunnel" })).json();
    assert.deepEqual(v.account, { id: ACCT, name: "Fellas" }, "the only account the token sees");
    assert.equal(v.tunnels.length, 2);
    assert.deepEqual([v.tunnels[0].name, v.tunnels[0].status, v.tunnels[0].connectors, v.tunnels[0].colos, v.tunnels[0].version], ["raidlab", "healthy", 1, ["ord01", "ord08"], "42"]);
    assert.ok(v.notes.some((n: string) => /old-yaml.*config file/.test(n)), "a file-managed tunnel is named, not guessed at");
    assert.equal(v.routes.length, 6, "the catch-all rule isn't a route");
    const by = Object.fromEntries(v.routes.map((r: any) => [r.hostname.split(".")[0], r]));

    assert.equal(by.argos.state, "login");
    assert.equal(by.argos.access.name, "Argos");
    assert.deepEqual(by.argos.access.policies[0].who, ["OIDC groups=admin", "email me@example.com"]);
    assert.match(by.argos.access.edit, new RegExp(`one\\.dash\\.cloudflare\\.com/${ACCT}/access/apps/edit/a-argos$`));
    assert.deepEqual(by.argos.signIns, { last: "2026-12-19T10:00:00Z", allowed: 1, blocked: 1 });
    assert.equal(by.argos.system.slug, "argos");
    assert.match(by.argos.system.page, /C\.E\.N\.T\.E\.R\/blob\/main\/systems\/argos\.md$/);
    assert.deepEqual(by.argos.notes, [], "goes to NPM: fine");

    assert.equal(by.faith.state, "open", "no Access app");
    assert.ok(by.faith.notes.some((n: string) => /skipping Nginx Proxy Manager/.test(n)), "the route goes to NPM's own target, so it skips NPM's login");
    assert.equal(by.faith.system.slug, "faith");

    assert.equal(by.plex.state, "open"); assert.equal(by.plex.system, null, "not one of the stack's systems");
    assert.equal(by.studiohermes.state, "login"); assert.equal(by.studiohermes.tokenChecked, true);
    assert.deepEqual(by.studiohermes.access.policies[0].who, ["Access group g-admins"], "policies asked for when the list leaves them out");
    assert.equal(by.studiohermes.system.slug, "hermes");
    assert.equal(by.files.state, "part"); assert.ok(by.files.notes.some((n: string) => /Only files\.example\.com\/share/.test(n)));
    assert.equal(by.spotify.state, "bypass");
    assert.deepEqual(v.accessOnly.map((a: any) => a.name), ["Old Grafana"], "an Access app no route uses");

    // Read only: nothing but GETs ever reached Cloudflare.
    assert.ok(cf.seen.every(s => s.startsWith("GET ")), cf.seen.join("\n"));
    // Cached: a second look doesn't ask Cloudflare again; fresh=1 does.
    const n = cf.seen.length; await app.inject({ method: "GET", url: "/api/tunnel" }); assert.equal(cf.seen.length, n);
    await app.inject({ method: "GET", url: "/api/tunnel?fresh=1" }); assert.ok(cf.seen.length > n);

    const t = (await app.inject({ method: "POST", url: "/api/connections/test/cloudflare" })).json();
    assert.equal(t.ok, true); assert.match(t.detail, /2 tunnels, 6 public hostnames, 4 behind Access/);
    const c = (await app.inject({ method: "GET", url: "/api/config" })).json();
    assert.deepEqual(c.cloudflare, { accountId: "", tokenEnv: "TUN_CF", keySet: true });
    assert.ok(!JSON.stringify(c).includes("cf-read"), "never the token");
    await app.close();
  } finally { cf.close(); npm.close(); for (const k of ["TUN_CF", "TUN_A", "TUN_B"]) delete process.env[k]; }
});

test("TestTunnel_OnlyYouAndClearErrors", async () => {
  const cf = await fakeCloudflare({ logs: false });
  Object.assign(process.env, { TUN_CF: "cf-read", TUN_BAD: "nope" });
  try {
    const base = loadConfig("/nonexistent.yaml", {});
    // A device key (not you) can't read the tunnel.
    const { app: locked } = await buildApp({ config: { ...base, cloudflare: { ...base.cloudflare, tokenEnv: "TUN_CF", apiUrl: cf.url } }, password: "pw", tokens: "phone:0123456789abcdef0123" });
    const r = await locked.inject({ method: "GET", url: "/api/tunnel", headers: { authorization: "Bearer 0123456789abcdef0123" } });
    assert.equal(r.statusCode, 403, r.body);
    await locked.close();

    // No token: says what to set. A bad token: says Cloudflare refused it.
    const { app: none } = await buildApp({ config: { ...base, cloudflare: { ...base.cloudflare, tokenEnv: "TUN_NONE", apiUrl: cf.url } } });
    const n = await none.inject({ method: "GET", url: "/api/tunnel" }); assert.equal(n.statusCode, 400); assert.match(n.json().error || n.body, /TUN_NONE/);
    await none.close();
    const { app: bad } = await buildApp({ config: { ...base, cloudflare: { ...base.cloudflare, tokenEnv: "TUN_BAD", apiUrl: cf.url } } });
    const b = await bad.inject({ method: "GET", url: "/api/tunnel" }); assert.equal(b.statusCode, 502); assert.match(b.body, /Cloudflare refused/);
    await bad.close();

    // Sign-ins are optional: without the log permission the page still works and says what to add.
    cf.seen.length = 0;
    const { app } = await buildApp({ config: { ...base, cloudflare: { ...base.cloudflare, tokenEnv: "TUN_CF", apiUrl: cf.url, accountId: ACCT } } });
    const v = (await app.inject({ method: "GET", url: "/api/tunnel" })).json();
    assert.equal(v.routes.length, 6); assert.ok(v.routes.every((x: any) => x.signIns === null));
    assert.ok(v.notes.some((x: string) => /Audit Logs Read/.test(x)));
    assert.ok(!cf.seen.some(s => s.includes("GET /accounts?")), "a set account ID skips the lookup");
    await app.close();
  } finally { cf.close(); delete process.env.TUN_CF; delete process.env.TUN_BAD; }
});

test("TestTunnel_Matching", () => {
  const app = (domains: string[]) => ({ id: domains[0], name: domains[0], type: "self_hosted", domains, policies: [], session: "", edit: "" });
  const apps = [app(["*.example.com"]), app(["argos.example.com"]), app(["argos.example.com/admin"])];
  assert.equal(guardFor(apps, "argos.example.com", "")!.covers, "argos.example.com", "exact host beats a wildcard");
  assert.equal(guardFor(apps, "argos.example.com", "/admin/x")!.covers, "argos.example.com/admin", "a longer path wins when the route is under it");
  assert.equal(guardFor(apps, "plex.example.com", "")!.covers, "*.example.com");
  assert.equal(guardFor(apps, "example.org", ""), null);
  assert.deepEqual(appDomains({ destinations: [{ type: "public", uri: "https://a.example.com/" }, { type: "private", cidr: "10.0.0.0/8" }], domain: "ignored.example.com" }), ["a.example.com/"]);
  assert.deepEqual(policyOf({ name: "x", decision: "allow", include: [{ email_domain: { domain: "example.com" } }], require: [{ login_method: { id: "otp" } }], exclude: [{ geo: { country_code: "RU" } }] }).who,
    ["anyone @example.com", "and must be: login method otp", "except: country RU"]);
  assert.equal(stackSystem("audio.example.com", "omi")!.slug, "omi");
  assert.equal(stackSystem("thing.example.com", "radio-tower")!.slug, "radio-tower", "the service's container name counts too");
  assert.equal(stackSystem("plex.example.com", "plex"), null);
});
