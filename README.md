undefined
## Homepage preferences

The homepage offers English, Hindi and Telugu navigation and interface copy. Merchant content stays in its original language. The theme button saves a device preference across pages. CI exercises mobile language switching and persistence, both viewport widths, and published deal navigation.

## Installation and browser reminders

Serve the web app over HTTPS or localhost. Use Install ShareOff where offered or the browser's install / Add to Home Screen command. Only a static offline fallback is stored in service worker Cache Storage. Wallet and API content require a connection.

Generate web-push VAPID keys once using the installed web-push CLI (yarn workspace @shareoff/api web-push generate-vapid-keys). Configure VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT (a mailto contact) on both API and worker. Keep the private key secret. Enable the in-app inbox, save preferences, then enable push on /notifications. Sign-in sessions must remain valid. Subscriptions are session-specific. Delivery supports the allowlisted Google, Mozilla and Apple services. Push attempts are best effort, once per device and reminder. Test actual delivery on target devices before rollout.

## Isolated sample data

Use a dedicated local MongoDB replica set on port 27017. Set MONGODB_URI=mongodb://127.0.0.1:27017/shareoff_demo in apps/api/.env and configure AUTH_SECRET and WALLET_KEY as above. Set a separate random DEMO_PASSWORD (16–128 characters) locally. Never publish the demo database or reuse credentials. Run yarn workspace @shareoff/api seed:demo from the root, then yarn dev. The script refuses other databases, production mode and nonempty unmarked databases. A completed run is a no-op on retry. It never clears data or resets passwords. Keep the original wallet key. If interrupted, inspect the building marker and use a fresh isolated instance.

Sign in with the local DEMO_PASSWORD and customer01@example.test through customer20@example.test, merchant01@example.test through merchant05@example.test, or admin01@example.test and admin02@example.test. Customer 01 has complimentary premium. Customer 12 has a pending exchange. Merchant 01 has published offers and one awaiting approval. Review disputes from /cases and campaigns from /console. All names, codes, affiliate references and commissions are fictional. Sponsored offers use the deal sponsorship flag. No real providers are contacted.
