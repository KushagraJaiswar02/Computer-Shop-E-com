# Single-Host Production Deployment Guide

For the pre-launch checklist, GitHub settings and the 502 investigation, see [RELEASE-CHECKLIST.md](RELEASE-CHECKLIST.md).

This guide covers deploying **ComputerShop** on a single server using:
- **Frontend**: React + Vite static production bundle (`dist/`)
- **Backend**: Node.js + Express API (`server/dist/`) bound to `127.0.0.1:3001`
- **Web Server & Reverse Proxy**: Caddy 2 (`deploy/Caddyfile`) handling automatic HTTPS, static SPA serving, and `/api/*` proxying
- **Database**: MongoDB Atlas

> **Note:** Local development continues to use Vite (`pnpm dev` with `/api` proxy in `vite.config.ts`) and `server/.env` configured from `server/.env.example`.

---

## 1. Prerequisites

- A Linux host (e.g., Ubuntu 22.04/24.04 or Debian 12) with `sudo` access.
- A domain name (e.g., `shop.example.com`) with DNS `A` (and optional `AAAA`) records pointing to the server's public IP.
- Inbound firewall ports **80/tcp** (HTTP -> HTTPS redirect & ACME HTTP-01 challenge) and **443/tcp** (HTTPS) open.
  - Keep port **3001/tcp** closed to the public internet; Express binds strictly to `127.0.0.1`.
- Outbound HTTPS/TLS access to MongoDB Atlas (and Razorpay APIs if payment integration is enabled).

---

## 2. Install Node.js, pnpm, and Build Tools

The backend requires **Node.js >= 22.18.0** (`server/package.json`) and uses `argon2` (a native dependency allowed in `pnpm-workspace.yaml`).

```bash
# Install build essentials (needed if argon2 compiles from source)
sudo apt-get update && sudo apt-get install -y curl git build-essential python3

# Install Node.js 24.x (NodeSource example for Debian/Ubuntu); the version Render uses
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs

# Enable corepack / pnpm
corepack enable
corepack prepare pnpm@11.25.0 --activate

node -v   # >= v22.18.0
pnpm -v
```

---

## 3. Install Caddy

Install Caddy 2 using the official repository for Debian/Ubuntu:

```bash
sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.types.deb' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt-get update && sudo apt-get install -y caddy
caddy version
```

---

## 4. Configure MongoDB Atlas

1. Create a MongoDB Atlas cluster (M0/M2/M5 or dedicated replica set — Atlas clusters run as replica sets, which ComputerShop requires for checkout, inventory, payment, and refund transactions).
2. In **Network Access**, add the server's public IP address to the IP Access List.
3. In **Database Access**, create a dedicated database user scoped **only** to your target production database (avoid cluster-wide roles such as `atlasAdmin`).
   - On startup and admin provisioning, the API runs:
     - `hello` (`db.admin().command({ hello: 1 })` in `server/src/catalog/models.ts`)
     - `createCollection`, `collMod` (schema validation), and `createIndex` across collections (`server/src/config/database.ts`, `server/src/app.ts`, `server/src/catalog/models.ts`, `server/src/cart/service.ts`, `server/src/orders/model.ts`, `server/src/payments/records.ts`, `server/src/auth/rateLimit.ts`, `server/src/config/session.ts`)
     - `find`, `insert`, `update`, `remove`, and multi-document transactions (`adminProvisioning`, `users`, and runtime collections)
   - **Preferred (least-privilege custom role)**: Create a custom Atlas role scoped strictly to `<database>` combining `readWrite@<database>` with **only** the `createCollection`, `collMod`, and `createIndex` actions on `<database>`.
   - **Fallback**: Built-in `readWrite` + `dbAdmin` scoped strictly to `<database>` works if custom roles cannot be used, but `dbAdmin` is broader than needed because it also grants destructive actions (`dropDatabase`, `dropCollection`, `dropIndex`, `renameCollection`).
4. Copy the connection string (`mongodb+srv://...`) and ensure it satisfies all production checks enforced by `server/src/config/env.ts`:
   - Uses TLS (`mongodb+srv://` enables TLS automatically).
   - Includes an explicit non-development, non-test database name in the path (e.g., `/compshop` — `compshop_dev`, `compshop-dev`, `test`, `dev`, `*_dev`, `*_test`, `*-dev`, `*-test`, `dev_*`, `dev-*`, `test_*`, and `test-*` are rejected when `NODE_ENV=production`).
   - Specifies `readPreference=primary`, `w=majority`, `journal=true`, and `readConcernLevel=majority`.

---

## 5. Configure Production Environment Variables

A template is provided at `deploy/.env.production.example`. Create `server/.env` on the production host (never commit `server/.env`):

```bash
cp deploy/.env.production.example server/.env
chmod 600 server/.env
```

Generate a 64-character hex `SESSION_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### Validated Production Variables (`server/src/config/env.ts`)

| Variable | Required in Production | Description |
| --- | --- | --- |
| `NODE_ENV` | Yes | Must be `production`. |
| `PORT` | No (default `3001`) | Loopback port Express listens on (`127.0.0.1`). |
| `MONGODB_URI` | Yes | Atlas `mongodb+srv://` URI with DB name, TLS, `readPreference=primary`, `w=majority`, `journal=true`, `readConcernLevel=majority`. |
| `FRONTEND_ORIGINS` | Yes | **Exactly one** `https://` origin matching your domain (e.g., `https://shop.example.com`). |
| `SESSION_SECRET` | Yes | 64-character hex string used to sign session cookies. |
| `SESSION_MAX_AGE_SECONDS` | No (default `28800`) | Session lifetime in seconds (8 hours by default). |
| `SESSION_SAME_SITE` | No (default `lax`) | Session cookie `SameSite` policy (`lax`). |
| `TRUST_PROXY` | Yes behind Caddy | Set to `127.0.0.1`. Accepts addresses, CIDR ranges and the names `private` and `cloudflare`, never a hop count. If Cloudflare proxies the domain in front of Caddy, use `127.0.0.1,cloudflare` and make Caddy trust Cloudflare as well. On Render the default is `private,cloudflare`. |
| `MAIL_PROVIDER` | Yes to take orders | `smtp` or `resend`. Without it customers cannot confirm their address, and unconfirmed customers cannot order. |
| `MAIL_FROM` | With mail | Sender, for example `Shridhi Computech <orders@shop.example.com>`. |
| `MAIL_REPLY_TO` | No | Where customer replies go. |
| `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD` | With `smtp` | `SMTP_PORT` defaults to 587. |
| `RESEND_API_KEY` | With `resend` | Sends over HTTPS, for hosts that block SMTP. |
| `ADMIN_NOTIFICATION_EMAILS` | Recommended | Comma-separated staff addresses for new paid orders, enquiries and admin security notices. |
| `RAZORPAY_MODE` | To take payments | `test` or `live`. All four Razorpay values are set together. |
| `RAZORPAY_KEY_ID` | Optional group | Razorpay key ID. Its prefix must match the mode. |
| `RAZORPAY_KEY_SECRET` | Optional group | Razorpay key secret. |
| `RAZORPAY_WEBHOOK_SECRET` | Optional group | Distinct webhook signing secret. |

> **Important:**
> - Do **not** set `DEBUG`, `NODE_DEBUG`, `MONGODB_LOG_COMMAND`, `MONGODB_LOG_ALL`, or `NODE_TLS_REJECT_UNAUTHORIZED=0` in production — `server/src/config/env.ts` rejects startup if any of these are set.
> - **Live payments** need `RAZORPAY_MODE=live`, live keys, and a database that has never held test payments. The server refuses to start if the two are mixed. Without the four `RAZORPAY_*` values, production checkout is refused.

---

## 6. Install Dependencies & Build Frontend + Backend

From the repository root (e.g., `/opt/compshop`):

```bash
# 1. Install workspace dependencies strictly from pnpm-lock.yaml
pnpm install --frozen-lockfile

# 2. Verify native argon2 loads cleanly in the server workspace
pnpm --filter @compshop/server exec node -e "import('argon2').then(() => console.log('argon2 ok'))"

# 3. Build React + Vite frontend into ./dist
pnpm build

# 4. Compile TypeScript backend into ./server/dist
pnpm --filter @compshop/server build
```

### Initial Database Seeding & Admin Provisioning (First Deploy Only)

Run these once from `/opt/compshop` after `server/.env` is configured and Atlas is reachable:

```bash
pnpm --filter @compshop/server seed:categories
```

Create the first administrator using the production-only provisioning command (`provision:admin:prod`), confirming the exact production database name (the development `provision:admin` script remains locked to `NODE_ENV=development` and `compshop_dev`):

```bash
(
  trap 'unset ADMIN_PASSWORD' EXIT
  read -r -s -p "Admin password: " ADMIN_PASSWORD && echo
  export ADMIN_PASSWORD
  ADMIN_CONFIRM_DATABASE=compshop \
  ADMIN_NAME="Store Admin" \
  ADMIN_EMAIL="admin@shop.example.com" \
  pnpm --filter @compshop/server provision:admin:prod
)
```

Sign in as the new administrator straight away. In production the admin area stays closed until two-step verification is set up with an authenticator app; save the recovery codes it shows. If both the phone and the codes are lost, an operator with server access runs:

```bash
ADMIN_EMAIL="admin@shop.example.com" ADMIN_CONFIRM_DATABASE=compshop pnpm --filter @compshop/server reset:admin-mfa
```

For a lost administrator password, use **Administrator recovery** on the website (it needs the emailed code and the authenticator or a recovery code), or on the server:

```bash
ADMIN_EMAIL="admin@shop.example.com" ADMIN_CONFIRM_DATABASE=compshop ADMIN_PASSWORD=<new password> pnpm --filter @compshop/server reset:admin-password
```

The authenticator secret is encrypted with a key derived from `SESSION_SECRET`. Changing that value means every administrator must be reset and set up again.

`provision:admin:prod` uses the transactional `first-admin` guard in `server/src/auth/provisionAdmin.ts`, hashes the password with Argon2id, refuses `compshop_dev`, and refuses to overwrite or reset an existing administrator.

---

## 7. Configure Caddy (`deploy/Caddyfile`)

`deploy/Caddyfile` is parameterized with two environment variables:
- `SHOP_HOST`: your public domain (e.g., `shop.example.com`)
- `SHOP_DIST`: absolute path to the built frontend `dist` directory (e.g., `/opt/compshop/dist`)

It performs:
- Compression (`encode zstd gzip`)
- Reverse proxying `/api` and `/api/*` to `127.0.0.1:3001` (preserving paths, query strings, `Host`, `X-Forwarded-For`, and `X-Forwarded-Proto`)
- Static file serving with React SPA fallback (`try_files {path} /index.html`)

Copy `deploy/Caddyfile` into place (or reference it from `/etc/caddy/Caddyfile`) and set `SHOP_HOST` / `SHOP_DIST` in `/etc/caddy/caddy.env` or systemd override:

```bash
sudo cp deploy/Caddyfile /etc/caddy/Caddyfile
```

Example `/etc/systemd/system/caddy.service.d/override.conf`:

```ini
[Service]
Environment="SHOP_HOST=shop.example.com"
Environment="SHOP_DIST=/opt/compshop/dist"
```

Validate the Caddyfile before starting:

```bash
SHOP_HOST=shop.example.com SHOP_DIST=/opt/compshop/dist caddy validate --config /etc/caddy/Caddyfile
```

Ensure the `caddy` user can traverse and read `/opt/compshop/dist` (`chmod o+rx /opt/compshop /opt/compshop/dist`).

---

## 8. Run Backend as a Persistent Service (`systemd`)

Create a dedicated non-root user (e.g., `compshop`) and a systemd unit `/etc/systemd/system/compshop-api.service` (verify the Node.js path with `command -v node` if not `/usr/bin/node`, and ensure `compshop` owns/reads `server/.env`):

```ini
[Unit]
Description=ComputerShop Express API
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=compshop
Group=compshop
WorkingDirectory=/opt/compshop/server
ExecStart=/usr/bin/node --env-file-if-exists=.env dist/server.js
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

Enable and start the backend service:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now compshop-api
sudo systemctl status compshop-api
```

Verify Express is listening only on loopback:

```bash
curl -fsS http://127.0.0.1:3001/api/health
```

---

## 9. Start Caddy & Verify End-to-End

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now caddy
sudo systemctl status caddy
```

Verify HTTPS routing and SPA fallback:

```bash
curl -fsS https://shop.example.com/api/health
curl -I https://shop.example.com/
```

---

## 10. Domain & HTTPS Architecture Notes

- Caddy automatically obtains and renews Let's Encrypt TLS certificates for `{$SHOP_HOST}` once DNS resolves to the server and ports 80/443 are reachable.
- Because Express receives plain HTTP from Caddy over `127.0.0.1:3001`, `TRUST_PROXY=127.0.0.1` is essential:
  - Express reads `X-Forwarded-Proto: https` from Caddy and sets `req.secure = true`.
  - `checkOrigin` (`server/src/auth/security.ts`) allows the HTTPS request and verifies `Origin` against `FRONTEND_ORIGINS`.
  - Session cookies use `__Host-compshop.sid` with `secure: true`, `httpOnly: true`, `path: '/'`, and `sameSite: lax` (`server/src/config/session.ts`).

---

## Images, backups and monitoring

- Uploaded product and brand images are stored in MongoDB (`mediaFiles`), so they survive redeploys and are included in database backups. No upload directory or storage credential is needed. Each image is up to 5 MB, so watch the database size against your cluster's limit.
- A server upgraded from the disk-based version must copy old files once: `pnpm --filter @compshop/server build`, then `MEDIA_DIR=<old uploads folder> pnpm --filter @compshop/server migrate:media`. Files already lost from a temporary disk must be uploaded again.
- Turn on automated backups in MongoDB Atlas (check that your tier includes them) and rehearse a restore into a separate database before taking real orders.
- Run one always-on instance or more. Payment recovery and refunds are sent by a timer inside the server, so a plan that sleeps when idle (including Render's free plan in `render.yaml`) delays them until the next request.
- `/api/health/live` says the process has started and is what a host should restart on. `/api/health` also checks the database.
- Point an uptime monitor at `/api/health` and keep server logs. Unexpected errors are logged with a request ID that is also returned in the `X-Request-ID` header. Review Payment exceptions daily.

## Backup and restore

Everything the shop needs to restore is in the one MongoDB database, including uploaded images. Keep `SESSION_SECRET` and the other environment values in a password manager; they are not in the database.

```bash
mongodump --uri="$MONGODB_URI" --gzip --archive=shop-$(date +%F).archive
```

Restore into a new, empty database first, check it, then point `MONGODB_URI` at it:

```bash
mongorestore --uri="<target cluster URI without a database name>" --gzip --archive=shop-YYYY-MM-DD.archive --nsFrom='compshop.*' --nsTo='compshop_restored.*'
```

Then check that order and product counts match, that a product image loads, and that an administrator can sign in (with the same `SESSION_SECRET`). Archives contain customer data: store them encrypted and delete old ones.

---

## 11. Updating and Redeploying

To deploy a new release safely (`dist/`, `server/dist/`, `tsconfig.tsbuildinfo`, and `server/.env` are gitignored so local builds and production configuration do not conflict with `git pull`):

```bash
cd /opt/compshop

# 1. Pull latest code
git pull --ff-only

# 2. Install any updated dependencies
pnpm install --frozen-lockfile

# 3. Rebuild frontend and backend
pnpm build
pnpm --filter @compshop/server build

# 4. Restart the API and reload Caddy
sudo systemctl restart compshop-api
sudo systemctl reload caddy

# 5. Verify health
curl -fsS https://shop.example.com/api/health
```
