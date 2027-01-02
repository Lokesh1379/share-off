import { appName } from '@shareoff/shared'
export default function Home() {
  return <main><header>{appName}<a href="/deals">Deals</a><a href="/messages">Messages</a><a href="/market">Marketplace</a><a href="/wallet">My wallet</a><a href="/account">My account →</a></header><section><div><small>WALLET PREVIEW</small>
  <h1>Keep your coupons close.</h1><p>See what expires next and share eligible offers before they go unused.</p></div>
  <article><small>SAMPLE COUPON · GROCERY</small><h2>₹150 off</h2><p>On orders of ₹999 or more</p><footer>Expires in 3 days</footer></article></section></main>
}
