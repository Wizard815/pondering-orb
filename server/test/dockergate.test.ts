import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { allowed, gate } from "../src/dockergate.js";

test("docker gate: only reads Orb uses", () => {
  for (const [m, p] of [["GET", "/containers/json?all=1"], ["GET", "/v1.47/containers/json"], ["GET", "/containers/argos/stats?stream=false"], ["HEAD", "/_ping"]])
    assert.ok(allowed(m, p), `${m} ${p}`);
  for (const [m, p] of [["POST", "/containers/argos/restart"], ["POST", "/containers/create"], ["GET", "/containers/argos/../../images/json"], ["GET", "/containers/a%2F..%2Fx/json"], ["GET", "/images/json"], ["DELETE", "/containers/argos"], ["GET", "/containers/argos/logs"]])
    assert.ok(!allowed(m, p), `${m} ${p}`);
});

test("docker gate: forwards to the socket, refuses the rest", async () => {
  const sock = join(mkdtempSync(join(tmpdir(), "orb-gate-")), "d.sock");
  const fake = createServer((req, res) => res.end(`docker:${req.method} ${req.url}`));
  await new Promise<void>((r) => fake.listen(sock, r));
  const g = gate(sock);
  await new Promise<void>((r) => g.listen(0, "127.0.0.1", r));
  const port = (g.address() as AddressInfo).port;
  const call = (method: string, path: string) => new Promise<[number, string]>((resolve, reject) => {
    const r = request({ host: "127.0.0.1", port, path, method }, (res) => { let b = ""; res.on("data", (d) => (b += d)); res.on("end", () => resolve([res.statusCode || 0, b])); });
    r.on("error", reject); r.end();
  });
  assert.deepEqual(await call("GET", "/containers/json?all=1"), [200, "docker:GET /containers/json?all=1"]);
  assert.equal((await call("POST", "/containers/x/restart"))[0], 403);
  g.close(); fake.close();
});
