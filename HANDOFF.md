# Handoff: pondering-orb

For any model or person picking this repo up without the earlier chats. Written 2026-12-24. Code and docs in this repo win over this page when they differ.

Orb: the personal dashboard, with desktop and Android apps.

## Read first
- `README.md`, `docs/apps.md`.
- Handoff share: `memory/accounts-and-network.md` (Tunnel page), `memory/apps-and-releases.md`.

## Where things stand
- On `main`, with numbered app releases.
- The Tunnel page needs a new read-only Cloudflare token (Wizard).

## Next steps
- Orb signs in to Hermes Studio but gets a 403 until Wizard puts its account in a permission group there. Then send one small task to test it.
- Set the token, then check the Tunnel page live.

## Build and check
- See `package.json` for tests.

## Don't
- Don't run `git add -A` in the live checkout: it holds untracked backup files with secrets.
- Don't change the app's signing key.
- Don't put addresses, hostnames, logins, people's names or keys in this repo. Secrets live in environment files on the servers; docs name the variable only.
- Don't deploy, restart or change live settings without Wizard's OK. Tag the running image first so there is a way back.

## The rest of the notes
The full handoff (all systems, live paths, per-topic notes, project memory) is on the homelab NAS share: `HomeLab/handoff/START-HERE.md`. It isn't in this repo because it holds private details.
