# Computer Shop

The storefront runs on React and Vite. The Express API uses a MongoDB replica set for checkout, inventory, payment and refund transactions.

1. Install Node.js 22.18 or later and pnpm, then run `pnpm install --frozen-lockfile`.
2. Start a local replica set and configure the ignored `server/.env` using `server/.env.example`. The backend guide covers the connection, seeding and development admin setup. [Backend setup](server/README.md)
3. Run `pnpm --filter @compshop/server build` and `pnpm --filter @compshop/server start`. Start the frontend separately with `pnpm dev`.

For replica set tests, set `MONGODB_TEST_PORT` to a disposable loopback replica set primary and run `pnpm --filter @compshop/server test:live`. Browser tests also need `CHROMIUM_PATH` and use isolated databases. Use the Razorpay guide to configure Test Mode, webhooks and capture settings. [Razorpay setup](server/RAZORPAY.md)
