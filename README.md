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

**Staff panel (`/admin`):** the owner sees stats, all orders, the delivery pin with a Google Maps directions link, assigns riders and changes status. Riders log in with their mobile number and see only their orders: Navigate, Call, Picked up, Delivered. Add riders in the Riders tab.

- Prices: `PRODUCTS` in `api/_lib.js` (keep in sync with `index.html`). Delivery area: `SERVICE_AREA` in the same file.
- Order status: pending → paid → out_for_delivery → delivered (or cancelled). Refunds are done in the Cashfree dashboard.
- Map: OpenStreetMap tiles via Leaflet (`assets/vendor/leaflet`), address suggestions from Nominatim. No API keys.
