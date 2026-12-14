# Carne & Gusto

Marketing site for Carne & Gusto, a fresh chicken brand in Bengaluru. Static site: vanilla JS and GSAP/ScrollTrigger.

## Run

ES modules need a server, not `file://`:

```
node dev-server.js      # http://localhost:5173
```

## TODO before launch

Placeholders live in `js/config.js`: email, phone, Instagram/Facebook/LinkedIn, form endpoint. Empty values show an honest "coming soon" state.

## Orders, payments & staff panel

Put these in `.env` (git-ignored); on Vercel, set the same under Project → Settings → Environment Variables:

```
CASHFREE_APP_ID=...        # Cashfree dashboard → Developers → API Keys
CASHFREE_SECRET_KEY=...
CASHFREE_ENV=sandbox       # "production" for live keys and real money
DATABASE_URL=postgresql://...   # Neon connection string (pooled)
ADMIN_PASSWORD=...         # owner login at /admin, username "admin"
SESSION_SECRET=...         # 32+ random characters; changing it logs everyone out
```

`node dev-server.js` loads `.env` and serves the `/api` routes locally. Tables are created automatically on the first request.

**Flow:** Buy now → checkout dialog (name, mobile, map pin, address) → `api/create-order.js` saves the order as `pending` and creates the Cashfree order → Cashfree modal → `api/verify-payment.js` asks Cashfree and marks it `paid`. `api/cashfree-webhook.js` does the same if the customer closes the tab; set its URL (`https://<domain>/api/cashfree-webhook`) in Cashfree → Developers → Webhooks.

**Delivery slots (pre-order):** 7–10 AM, 12–4 PM, 5–8 PM, bookable for today + 2 days; a slot closes 2 hours before it starts (`api/_slots.js`). Each slot has a limit (default 30), set in `/admin` → Dispatch, per day or as defaults; 0 closes a slot. An unpaid checkout holds its place for 20 minutes, which is also the Cashfree payment expiry.

**Trips:** in `/admin` → Dispatch the owner picks a day and slot, ticks ~5 orders on one route (list or map pins, in delivery order), chooses a rider and creates a trip. When the boxes leave the unit, **Dispatch** (owner, or the rider's "Picked up all boxes") moves every order in the trip to *On route*. The rider marks each stop *Delivered*; the trip finishes when the last stop is delivered.

**Customer tracking:** `/track?t=<token>` shows Confirmed → On the way (with stops before theirs) → Delivered. The link is shown after payment and can be sent from the order drawer on WhatsApp.

**Staff panel (`/admin`):** the owner sees stats, all orders, the delivery pin with a Google Maps directions link, assigns riders and changes status. Riders log in with their mobile number and see only their orders: Navigate, Call, Picked up, Delivered. Add riders in the Riders tab.

- Combos are products with a single pack (`family-weekend-combo`, `protein-lover-combo`, `weekend-feast-combo`) in `PRODUCTS`; their cards are in the Combos block of `index.html`.
- Offers: `OFFERS` in `api/_lib.js`: ₹30 off a customer's first 5 paid orders (counted by mobile number) when items are ₹299+; free delivery from ₹399 (`deliveryFee` is 0, so delivery is always free). Checkout asks the server for the price (`/api/create-order` with `preview: true`) and the server applies the same rules when creating the order. Each order stores `subtotal`, `discount`, `delivery_fee` and `amount` (charged).
- Prices and pack sizes: `PRODUCTS` in `api/_lib.js` (keep in sync with the cards and `data-packs` in `index.html`).
- Delivery area: a circle around the kitchen, set by the owner in `/admin` → Dispatch → **Delivery area** (use current location or pick on the map, radius in km; stored in the `settings` table). `KITCHEN_LAT` / `KITCHEN_LNG` / `DELIVERY_RADIUS_KM` in `.env` / Vercel are only a fallback. Checkout shows the circle and refuses pins outside it; the server checks again. With neither set there is no limit.
- Order status: pending → paid → out_for_delivery → delivered (or cancelled). Refunds are done in the Cashfree dashboard.
- Map: OpenStreetMap tiles via Leaflet (`assets/vendor/leaflet`), address suggestions from Nominatim. No API keys.
