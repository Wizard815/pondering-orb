import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";

/** Secrets typed into Settings (a key or password where a variable name
 *  goes) are stored sealed: AES-256-GCM under a key that is not in orb.db.
 *  The key is ORB_SECRET_KEY, or else a random key file made next to the
 *  data on first use. Only the server opens them, when it calls the service. */
const PREFIX = "sealed:v1:";
let keyFile = "";
let cached: Buffer | null = null;

export function setKeyFile(path: string) { keyFile = path; cached = null; }

function key(): Buffer {
  if (cached) return cached;
  const env = process.env.ORB_SECRET_KEY || "";
  if (env) return (cached = createHash("sha256").update(env).digest());
  if (!keyFile) throw new Error("No ORB_SECRET_KEY and no key file to seal secrets with.");
  if (!existsSync(keyFile)) { writeFileSync(keyFile, randomBytes(32).toString("base64") + "\n", { mode: 0o600 }); try { chmodSync(keyFile, 0o600); } catch { /* some mounts ignore modes */ } }
  return (cached = createHash("sha256").update(readFileSync(keyFile, "utf8").trim()).digest());
}

export const isSealed = (v: unknown): v is string => typeof v === "string" && v.startsWith(PREFIX);

export function seal(plain: string): string {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return PREFIX + Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64");
}

/** The secret, or "" if it was sealed under another key or was changed. */
export function unseal(v: string): string {
  if (!isSealed(v)) return "";
  try {
    const b = Buffer.from(v.slice(PREFIX.length), "base64"), d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch { return ""; }
}

const ENV_NAME = /^[A-Z_][A-Z0-9_]{0,63}$/;
/** Every *Env field in a settings doc that holds a secret itself (not a
 *  variable name, not already sealed) comes back sealed. */
export function sealEnvFields<T>(o: T): { value: T; changed: boolean } {
  let changed = false;
  const walk = (x: any): any => {
    if (Array.isArray(x)) return x.map(walk);
    if (!x || typeof x !== "object") return x;
    return Object.fromEntries(Object.entries(x).map(([k, v]) => {
      if (/Env$/.test(k) && typeof v === "string" && v.trim() && !ENV_NAME.test(v.trim()) && !v.startsWith(PREFIX)) { changed = true; return [k, seal(v.trim())]; }
      return [k, walk(v)];
    }));
  };
  return { value: walk(o), changed };
}
