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
- Orb can't send work to Hermes Studio since Studio's accounts change (PR 35). The fix, hermes-studio PR 36, is merged and waits for a Studio rebuild.
- Replace Orb's own API tokens (Wizard); they were shown in a private log. The apps that use them need the new ones.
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
