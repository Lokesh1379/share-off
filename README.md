undefined
## Homepage preferences

The homepage offers English, Hindi and Telugu navigation and interface copy. Merchant content stays in its original language. The theme button saves a device preference across pages. CI exercises mobile language switching and persistence, both viewport widths, and published deal navigation.

## Installation and browser reminders

Serve the web app over HTTPS or localhost. Use Install ShareOff where offered or the browser's install / Add to Home Screen command. Only a static offline fallback is stored in service worker Cache Storage. Wallet and API content require a connection.

Generate web-push VAPID keys once using the installed web-push CLI (yarn workspace @shareoff/api web-push generate-vapid-keys). Configure VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT (a mailto contact) on both API and worker. Keep the private key secret. Enable the in-app inbox, save preferences, then enable push on /notifications. Sign-in sessions must remain valid. Subscriptions are session-specific. Delivery supports the allowlisted Google, Mozilla and Apple services. Push attempts are best effort, once per device and reminder. Test actual delivery on target devices before rollout.
