# ShareOff

Coupon wallet and marketplace for India. Foundation only.

Use Node 22 and Yarn 1.22.22. Run yarn install, copy apps/api/.env.example to apps/api/.env and configure a local or development MongoDB database. Run yarn dev. Visit http://localhost:3000 and http://localhost:4000/api/v1/ready. Run yarn test before pushing. No payments or real coupon data are enabled.

## Local checks

Run `yarn build` for both workspaces. API tests use Fastify injection and a simulated database connection state. They require no credentials. The web preview uses sample content only.

Keep connection strings in apps/api/.env and never commit credentials. Development defaults to a local MongoDB instance. The API rejects startup if it cannot connect. GET /api/v1/health checks the process and GET /api/v1/ready reports database availability.
