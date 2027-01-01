# ShareOff

Coupon wallet and marketplace for India. Authentication and wallet preview.

Use Node 22 and Yarn 1.22.22. Run yarn install, copy apps/api/.env.example to apps/api/.env and configure a local or development MongoDB database and a random AUTH_SECRET of at least 32 characters. Run yarn dev. Visit http://localhost:3000 and http://localhost:4000/api/v1/ready. Run yarn test before pushing. No payments or real coupon data are enabled.

## Local checks

Run `yarn build` for both workspaces. API tests use Fastify injection and a simulated database connection state. The account integration suite requires TEST_MONGO_URI pointing to a disposable MongoDB server. It creates and drops a randomly named test database. GitHub Actions runs it against MongoDB 8 with test delivery adapters. The web preview uses sample content only.

Keep connection strings in apps/api/.env and never commit credentials. Development defaults to a local MongoDB instance. The API rejects startup if it cannot connect. GET /api/v1/health checks the process and GET /api/v1/ready reports database availability.

## Account setup

Open /account on the web app. Use the same host as APP_ORIGIN (default http://localhost:3000, no trailing slash). Next forwards auth requests to API_ORIGIN (default http://127.0.0.1:4000). Set API_ORIGIN in the web environment before building for separate hosting. Use HTTPS in deployment. Generate AUTH_SECRET with node -e "console.log(require('crypto').randomBytes(48).toString('hex'))" and store it only in the API environment.

- Email registration and password recovery require RESEND_API_KEY and EMAIL_FROM on a verified sending domain. Links expire in 20 minutes. Verify registration with the original password.
- Set GOOGLE_CLIENT_ID for a web client with APP_ORIGIN registered as an authorized JavaScript origin. Existing email accounts are never linked automatically.
- Indian mobile sign-in uses Twilio Verify with six-digit SMS codes. Configure TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_VERIFY_SID. Enable provider abuse controls and spending limits before public use.
- Session cookies use a 15-minute access JWT and rotating refresh token with an absolute 30-day session limit. Open /account to renew. Users can edit their name, revoke other sessions and sign out. The admin access probe is GET /api/v1/auth/admin. No admin account is seeded.
- Live provider delivery, browser journeys, shared rate limits across replicas, and account deletion are outside the current automated checks.
