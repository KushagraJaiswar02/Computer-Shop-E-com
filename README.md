# ComputerShop

ComputerShop is a full-stack computer hardware storefront with a responsive React and TypeScript frontend and a Node.js API backed by MongoDB. It includes customer shopping and account flows, an administration area, inventory and order management, and Razorpay Test Mode support.

**Live demo:** [compshop-owner-demo.onrender.com](https://compshop-owner-demo.onrender.com/)

> The live demo uses Render's free web service plan. It may take about a minute to respond after inactivity. The application is configured for Razorpay Test Mode; do not use it for real payments.

## Features

- Browse and search computer components, brands, categories, and gaming products.
- Manage a cart, compare products, save a wishlist, and use customer account and order pages.
- Sign in with server-backed sessions and CSRF protection.
- Manage catalogue items, inventory, orders, customers, homepage content, and enquiries through the admin area.
- Preview checkout, reserve stock, and exercise the Razorpay Test Mode payment and refund flows when test credentials are configured.
- Serve the frontend and API from one Render web service, with MongoDB as the persistent data store.

## Technology

- **Frontend:** React 18, TypeScript, Vite, React Router, Tailwind CSS
- **API:** Node.js, Express 5, TypeScript
- **Database:** MongoDB replica set, Mongoose, and MongoDB driver
- **Payments:** Razorpay Test Mode
- **Hosting:** Render web service; optional GitHub Actions keep-awake workflow

## Requirements

- Node.js 22.18 or newer
- pnpm 11 (the Render build uses pnpm 11.25.0)
- A local MongoDB replica set for the API and database-backed tests

## Run locally

Install the workspace dependencies from the repository root:

```sh
pnpm install --frozen-lockfile
```

Create a local MongoDB replica set named `rs0`, then configure the API environment:

```sh
Copy-Item server/.env.example server/.env
```

Set `MONGODB_URI` to your local replica set connection string and replace `SESSION_SECRET` with a fresh secret. For example, generate one with:

```sh
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

Keep `server/.env` local; it is ignored by Git. The API validates its environment at startup. See [server/.env.example](server/.env.example) and the [backend guide](server/README.md) for configuration, database seeding, and administrator provisioning.

Build and start the API in one terminal:

```sh
pnpm --filter @compshop/server build
pnpm --filter @compshop/server start
```

Start the Vite frontend in another terminal:

```sh
pnpm dev
```

Open [http://localhost:5173](http://localhost:5173). Vite proxies `/api` requests to the API on `http://127.0.0.1:3001`.

## Common commands

| Command | Description |
| --- | --- |
| `pnpm dev` | Start the Vite development server. |
| `pnpm build` | Type-check and build the frontend. |
| `pnpm preview` | Preview the built frontend locally. |
| `pnpm --filter @compshop/server build` | Compile the API. |
| `pnpm --filter @compshop/server typecheck` | Type-check the API without emitting files. |
| `pnpm --filter @compshop/server test` | Build the API and run its Node test suite. |
| `pnpm test:browser` | Build everything and run the browser tests against the built site. |
| `pnpm check:demo` | Check the demo data and configuration. |

Database integration tests need `MONGODB_TEST_PORT` set to the primary port of a disposable local replica set. Browser tests also need `CHROMIUM_PATH`. See the [backend guide](server/README.md) and the [deployment guide](docs/DEPLOYMENT.md) for the full verification setup.

## Deploy

The checked-in [Render Blueprint](render.yaml) builds the frontend and API, starts the API server, and checks `GET /api/health`. Configure the required `MONGODB_URI` and `SESSION_SECRET` in the Render service environment. Configure Razorpay variables together when enabling Test Mode; see the [Razorpay setup guide](server/RAZORPAY.md). Keep production credentials and database access settings in the hosting provider, never in the repository.

For a single-host deployment with Caddy and MongoDB Atlas, follow the [production deployment guide](docs/DEPLOYMENT.md). The API expects a MongoDB replica set for transactions and server-side sessions.

## Render keep-awake workflow

The [keep-awake workflow](.github/workflows/render-keepawake.yml) requests the Render health endpoint every 10 minutes and can also be started manually from GitHub's **Actions** tab. Scheduled runs start only after the workflow is on the repository's default branch. GitHub may delay scheduled runs, so the workflow cannot guarantee zero cold starts. Keeping a Render free instance active consumes its monthly instance-hour allowance; consult [Render's free service limits](https://render.com/docs/free).

## Project layout

```text
src/                 React storefront, account, and admin UI
server/src/          Express API, auth, catalogue, cart, orders, and payments
server/test/         API tests
scripts/             Browser test and demo-check scripts
docs/                Deployment and project documentation
deploy/              Caddy configuration and production environment template
render.yaml          Render service definition
```

## More documentation

- [Backend setup and API notes](server/README.md)
- [Razorpay Test Mode setup](server/RAZORPAY.md)
- [Single-host production deployment](docs/DEPLOYMENT.md)
- [Release checklist, GitHub settings and 502 investigation](docs/RELEASE-CHECKLIST.md)
- [Production readiness notes](docs/production-readiness.md)
