// The Docker gate: a cut-down Docker socket inside Orb's own container, in
// place of a separate socket-proxy container.
//
// The image's entrypoint runs this file as root; it holds the socket and lets
// through only reads (list, inspect, stats). Orb itself runs as the node user,
// which can't open the socket, so it gets only what the gate allows.
//
//   node server/dist/dockergate.js          (listens on 127.0.0.1:2375)
import { createServer, request, type IncomingMessage, type ServerResponse } from "node:http";
import { statSync } from "node:fs";
import { pathToFileURL } from "node:url";

const ID = "[A-Za-z0-9][A-Za-z0-9_.-]*";
export const READ_ONLY: [string, RegExp][] = [
  ["GET", /^\/_ping$/], ["HEAD", /^\/_ping$/], ["GET", /^\/version$/], ["GET", /^\/info$/],
  ["GET", /^\/containers\/json$/],
  ["GET", new RegExp(`^/containers/${ID}/json$`)],
  ["GET", new RegExp(`^/containers/${ID}/stats$`)],
];

/** Whether a call may go through. Paths with "..", "//" or escapes never do. */
export function allowed(method: string, url: string, rules = READ_ONLY): boolean {
  let path = url.split("?")[0];
  if (path.includes("..") || path.includes("//") || path.includes("%")) return false;
  const v = /^\/v1\.\d+(\/.*)$/.exec(path);
  if (v) path = v[1];
  return rules.some(([m, re]) => m === method && re.test(path));
}

export function gate(socket: string, rules = READ_ONLY) {
  return createServer((req: IncomingMessage, res: ServerResponse) => {
    if (!allowed(req.method || "", req.url || "", rules)) {
      console.warn(`docker gate: refused ${req.method} ${req.url}`);
      res.writeHead(403, { "content-type": "text/plain" }).end("not allowed by the docker gate\n");
      return;
    }
    const up = request({ socketPath: socket, path: req.url, method: req.method, headers: { ...req.headers, host: "docker" } }, (r) => {
      res.writeHead(r.statusCode || 502, r.headers);
      r.pipe(res);
    });
    up.on("error", (e) => { if (!res.headersSent) res.writeHead(502).end(`Docker isn't answering: ${e.message}\n`); else res.destroy(); });
    req.pipe(up);
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const socket = process.env.ORB_GATE_SOCKET || "/var/run/docker.sock";
  try {
    if (statSync(socket).mode & 0o006) console.warn(`docker gate: ${socket} is open to every user, so the gate can be skipped; on the host: chmod 660 ${socket}`);
  } catch { console.error(`docker gate: ${socket} isn't mounted`); process.exit(1); }
  const [host, port] = (process.env.ORB_GATE_ADDR || "127.0.0.1:2375").split(":");
  gate(socket).listen(Number(port), host, () => console.log(`docker gate listening on ${host}:${port}`));
}
