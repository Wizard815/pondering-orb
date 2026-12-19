# The Tunnel page (Cloudflare tunnel and Access)

The **Tunnel** tab ("The Gatehouse") shows every public hostname on your
Cloudflare tunnels, where each one goes, and who Cloudflare Access lets in.
Only you see it: a device key or another app's token gets a 403.

Orb only **reads** Cloudflare. It never changes a tunnel, a route, an Access
app or a policy. Every name links to the Cloudflare dashboard so you change
things there.

## What it shows

- **At a glance:** how many hostnames ask for a sign-in, are partly guarded,
  bypass Access, or are open; your tunnels with their health, connectors and
  config version.
- **Your stack (C.E.N.T.E.R):** routes that belong to one of the systems in
  the [C.E.N.T.E.R wiki](https://github.com/Wizard815/C.E.N.T.E.R), grouped by
  system, each group linking to its wiki page.
- **Other apps:** every other route (Plex, the media stack, file shares...).
- **Access apps without a route:** Access apps whose hostname no tunnel route
  serves. Usually old ones to delete.

For each route: the hostname, the service it goes to, the gate, the Access
app (link: edit it in Cloudflare) with its policies in words ("Admin allow:
OIDC groups=admin"), the session length, and sign-ins over the last 7 days.

### The gate

| Gate | Means |
|---|---|
| Sign-in | an Access app covers the whole hostname and asks for a login |
| Partly | the Access app covers only a path (e.g. `/admin`); the rest is open |
| Bypass | an Access app lets everyone in with no login |
| Open | no Access app; the app's own login (if any) is all that's left |

"token checked" means cloudflared itself refuses requests without a valid
Access token (the route's **Protect with Access** setting), so nobody can
reach the app around Access.

### Things it points out

- A route that goes straight to the app when Nginx Proxy Manager serves the
  same name with the same target. That route skips NPM and the Authentik
  login NPM adds. Point it at NPM. (Needs the NPM connection.)
- An Access app with no policies (nobody gets in), or a policy that allows
  "everyone" (anyone with an email address can get a code).
- A route that only answers with an HTTP status, and a route that skips the
  app's certificate check (No TLS Verify).
- A tunnel set up in a config file on its machine: Cloudflare can't list its
  routes, so Orb names the tunnel and says so.

### How a route is matched to the stack

By the hostname's first label (`argos.…`, `audio.…` for Omi, `studiohermes.…`
for Hermes), else by the service's host (the container name). The word list
is `STACK` in `server/src/integrations/cloudflare.ts`. A route that goes to
NPM and has an unusual name lands in **Other apps**; add its word there.

## Set it up

1. In Cloudflare: **My Profile → API Tokens → Create Token → Custom token**.
   Give it **Account** permissions, all **Read**:
   - Cloudflare Tunnel: Read
   - Access: Apps and Policies: Read
   - Access: Audit Logs: Read (for sign-ins; optional)
   - Account Settings: Read (optional; only to find the account by itself)

   Make a new read-only token for Orb. Don't reuse a token that can edit DNS
   or tunnels.
2. In `.env`: `CLOUDFLARE_API_TOKEN=<the token>` and
   `CLOUDFLARE_ACCOUNT_ID=<your account ID>` (the dashboard's Overview page,
   right side). Or **Settings → Connections → Cloudflare tunnel and Access**:
   paste the token there and Orb keeps it encrypted.
3. Press **Test**: it names the account and counts tunnels, hostnames and
   those behind Access. The Tunnel tab shows up once a token is set.

Orb reads Cloudflare at most every 2 minutes (the page refreshes every 5);
**Refresh** asks again now.

## What goes wrong

- "Cloudflare refused /cfd_tunnel (403)": the token is missing Cloudflare
  Tunnel: Read, or it's for another account.
- "Access sign-ins: … Add Access: Audit Logs Read": the page works without
  sign-ins; add that permission to see them.
- No routes but a tunnel shows: the tunnel is set up in a config file
  (`config.yml` on its machine), not in the dashboard.
- Dashboard links go to `one.dash.cloudflare.com`; Cloudflare forwards them
  to the new `dash.cloudflare.com/<account>/one/…` pages.
