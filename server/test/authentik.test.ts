import { test } from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";

const GATE = "gate-secret-0123456789abcdef";

test("TestAuth_AuthentikHeadersNeedTheGateSecret", async () => {
  process.env.ORB_AUTHENTIK_GATE_SECRET = GATE;
  process.env.ORB_AUTHENTIK_USERS = "blake";
  try {
    const { app } = await buildApp({ config: { ...loadConfig("/nonexistent.yaml", {}) }, password: "a long password here" });
    const me = (h: Record<string, string>) => app.inject({ url: "/api/me", headers: h });
    assert.equal((await me({})).statusCode, 401, "password-only as before");
    assert.equal((await me({ "x-authentik-username": "blake", "x-authentik-groups": "admin" })).statusCode, 401, "no secret");
    assert.equal((await me({ "x-authentik-gate": "nope", "x-authentik-username": "blake", "x-authentik-groups": "admin" })).statusCode, 401, "wrong secret");
    assert.equal((await me({ "x-authentik-gate": GATE, "x-authentik-username": "madi", "x-authentik-groups": "admin" })).statusCode, 401, "not on the user list");
    assert.equal((await me({ "x-authentik-gate": GATE, "x-authentik-username": "blake", "x-authentik-groups": "parent" })).statusCode, 401, "not admin");
    const ok = await me({ "x-authentik-gate": GATE, "x-authentik-username": "blake", "x-authentik-groups": "authentik Admins|admin" });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.json().who, "you");
    await app.close();
  } finally {
    delete process.env.ORB_AUTHENTIK_GATE_SECRET;
    delete process.env.ORB_AUTHENTIK_USERS;
  }
});
