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

## Private wallet

Set WALLET_KEY in apps/api/.env to a separate 64-character hex value generated with the randomBytes command above. Back it up securely. Losing or replacing this key makes existing codes and screenshots unreadable. Never commit keys. Open /wallet after sign-in. Coupon codes and images are encrypted with AES-256-GCM. Searchable metadata, links, terms and notes remain plaintext, so keep codes out of those fields.

Expiry is inclusive through the end of the day in India. Expiring soon means today through seven days ahead. Marking redeemed records a manual timestamp, without merchant verification. Screenshots accept PNG, JPEG and WebP up to 2 MiB and 16 megapixels and are re-encoded as WebP. Reminder delivery is a separate phase.

## Expiry reminders

Visit /notifications for the latest 50 notices. Defaults are inbox only at 09:00 Asia/Kolkata, 7, 3, 1 and 0 days before expiry. Email is opt-in and needs a verified email, APP_ORIGIN, EMAIL_FROM and RESEND_API_KEY on both API and worker. Email excludes coupon titles and codes.

Run one of these from the repository root after installing dependencies and preparing apps/api/.env:

- With Redis available at REDIS_URL, run yarn workspace @shareoff/api worker as a separate long-running process. BullMQ schedules a scan every minute.
- Without Redis, schedule yarn workspace @shareoff/api worker --once every minute. For production builds with environment injected, run node apps/api/dist/worker.js --once instead.

The API alone does not schedule reminders. The scan catches up within the current IST day only. It ignores redeemed or removed coupons. Existing notifications remain historical records. MongoDB stores private inbox entries and 90 days of email attempt records. A unique key per owner, coupon, expiry and offset prevents repeat notices. Email failures retry up to five total attempts within the day, with a stable provider idempotency key. Accepted means the provider accepted the request, not confirmed inbox delivery.

## Free sharing

In /wallet open Details and actions on an active coupon. Confirm transferability before publishing. Public offers appear at /market. Private offers use an unlisted link available in My listings. Anyone signed in with the link can claim. Stop sharing invalidates that listing ID. The first eligible claimant takes ownership and receives the code. Notes, original URL and screenshot are removed permanently on transfer. Claims are single-recipient only. Shared coupons are locked until withdrawal. Reports go to listingReports for manual review. Merchant validation, paid transactions, and automated moderation are outside this phase.

## Test checkout

Use /sandbox with two signed-in accounts and a dedicated development database. Set RAZORPAY_TEST_KEY_ID (rzp_test_ prefix only) and RAZORPAY_TEST_KEY_SECRET in the API environment. Set COMMISSION_BPS (1000 = 10%). Restart the API. Create a fictional ₹5–₹10,000 offer, reserve from another account, and use Razorpay test checkout. Only generated DEMO codes are involved. No wallet coupons or seller bank details are used.

The reservation lasts ten minutes. Callback verification uses the stored order ID and provider payment lookup. Check payment polls the provider if the browser missed a callback. Late captures require review. No automatic webhook reconciliation, payout or refund execution. Refund review records a request and removes the simulated amount from held earnings. The dashboard covers the latest 100 matching offers. CI mocks provider responses.

## Coupon exchange

Use /wallet → Details and actions → List for exchange, then /exchange. Both members need an active exchange listing. The recipient can accept, reject or offer a different listed coupon. The sender can cancel. Acceptance changes both owners and re-encrypts both codes in one MongoDB transaction. The first successful swap closes competing requests. Expired or withdrawn offers cannot be accepted. Use My listings in /market to withdraw expired listings.

Use MongoDB Atlas, a replica set or a sharded cluster for exchanges and integration tests. A standalone MongoDB server rejects exchange actions. No automatic merchant eligibility verification or cash top-ups. Exchange history retains the visible offer descriptions but no codes, private notes, links or screenshots.

## Member conversations

Visit /messages or use Messages on an exchange or sandbox order. Only the two participants can access that thread. The UI loads the latest 100 messages. Blocking stops new messages in both directions across threads. Existing history remains visible. Reports are stored in userReports for manual review. One final review per participant per accepted exchange contributes to the member's marketplace score. The review text stays in the thread. Test orders never affect reputation.

Socket.IO uses the same-origin /api/v1/events polling endpoint through the Next.js rewrite. It only signals inbox changes. Authenticated HTTP requests load content. Use one API instance for this setup. Multiple API replicas would need shared event distribution and session affinity. Browser checks should use two accounts in separate browser profiles.

## Disputes and review

Open /cases from a conversation or eligible sandbox purchase. One submission per participant per accepted exchange, or per sandbox buyer per eligible order. An optional image is re-encoded as WebP and stored in MongoDB. Only the submitter and independent admins can access it. Redact secrets before upload. No automatic evidence deletion is configured.

Admins use /cases for the latest 100 cases and 50 audit entries. Priority is capped at 100 with 10 points per distinct reporting member in 30 days and 25 per upheld case. Scores never trigger automatic penalties. Moderators can restrict or restore trading after an upheld case. Decisions and audit events require MongoDB transactions. Sandbox refund requests need a submitted case for review. Approval does not transfer funds.

## Platform console

Open /console for merchant applications and promotion submission. Existing admins use the same page for moderation, publishing, complimentary premium grants, and manually reported conversions. No default admin credentials are created. Use a trusted verified account provisioned through database administration. Review HTTPS destinations before publishing. /deals displays approved active offers and records aggregate outbound clicks. Premium users can follow brands. No paid subscription collection or partner API reconciliation is enabled. The console currently displays up to 100 entries per list and 50 audit events. Public deals are capped at 200.

## Deployment checklist

1. Use separate production and test databases. Set NODE_ENV=production for the API, APP_ORIGIN to the exact HTTPS web origin, and MONGODB_URI to a replica set or sharded cluster. Set HOST=0.0.0.0 only when the container needs an external listener behind controlled ingress. Keep the default loopback listener otherwise.
2. Store AUTH_SECRET and WALLET_KEY separately in your secret manager. Back up the wallet key with restricted access. Test database restoration and coupon decryption in an isolated environment before launch. Do not replace an existing wallet key without a migration.
3. Configure a registration provider and remove Razorpay test credentials. Startup checks validate configuration and MongoDB topology. They do not verify provider delivery or merchant approval.
4. Build with API_ORIGIN pointing to the internal API. Run the compiled API and Next server, plus the Redis reminder worker or scheduled scan documented above. Verify /api/v1/ready through the web origin and test reminder delivery with a controlled mailbox.
5. Check sign-in, sign-out, wallet isolation, console permissions and checkout isolation on staging. Keep live payments disabled. Monitor HTTP errors, worker failures and delivery retries. For rollback, restore the previous compatible web, API and worker releases together. Never reset the database as part of an application rollback.
