# 0016. Host the services on the owner's free VM, behind its Caddy; the web app on Vercel's free tier

Date: 1 Oct 2026. Supersedes the hosting line of ADR 0010 (Fly.io) and ARCHITECTURE.md §4.

## Context

- **The budget is $0** (owner, 1 Oct). Fly.io wants a card and would cost about $6 a month for three
  small machines.
- **The owner has an Oracle Cloud Always Free VM**: ARM64, 2 OCPUs, 12 GB of memory, Docker, and a
  system Caddy that already serves other projects on ports 80 and 443. Only 22, 80 and 443 are open.
- **The services are small**: each maker and the keeper measured about 75 MB and 0.1% CPU.
- **The web app is HTTPS**, so browsers only call makers that are HTTPS too, and its CSP allows only
  their origins.

## Decision

- **Makers A and B and the keeper run as containers** of the one image (`Dockerfile`), with Docker
  Compose (`deploy/vm/compose.yml`), restarted unless stopped, published on loopback only
  (127.0.0.1:18787, 18788, 18790).
- **The VM's Caddy fronts them** under one hostname, by path: `/maker-a`, `/maker-b`, `/keeper`. The
  hostname is `<ip-with-dashes>.sslip.io`, which resolves to the VM with no DNS record, and Caddy
  obtains its certificate. `deploy/vm/deploy.sh` appends the site block after backing up the
  Caddyfile, and reloads Caddy only if the whole file validates, so the other sites are untouched.
- **Secrets stay on the VM**: each service's settings and key in its own mode-600 env file, piped
  over SSH by the deploy script; never in the image (`.dockerignore`) or the repository.
- **The web app is on Vercel's free (Hobby) tier**, with its faucet key and Pyth key as sensitive
  environment values (`deploy/vercel-env.sh`).

## Consequences

- Hosting costs nothing.
- **One VM is a single point of failure.** If it stops, makers stop quoting and real-time proofs
  stop; covers stay safe, since anyone can prove a touch until `window_end + grace` (the CLI or the
  cover page) and settle after.
- **The VM is shared with other projects.** Containers keep them apart; ours use about 225 MB of 12 GB.
- A custom hostname later is one DNS record and one line in the Caddy block.
- The Fly.io configurations are removed.
