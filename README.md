# home-food-app

An application that helps manage the food in your pantry and uses automation to help you get good deals and make pickup orders for groceries.

## Barcode lookup and store prices

From **Add an item**, scan a food barcode or type the digits. The app looks the code up, fills in the food name when Open Food Facts or a Kroger listing knows it, and fills the package size as the unit when that text is short. Quantity starts at 1, so the item can be saved after changing only the quantity. Storage is a Fridge, Freezer, or Pantry choice. Expiration stays blank until a date is entered or 7, 14, or 30 days from today is chosen. The Kroger price and any sale still show on the form. Manual entry still works if the barcode is left blank. Items saved with a barcode keep a Kroger price line on the pantry list.

**Carts** is the tab next to the pantry. An item is out at quantity 0 and low when the quantity is at or below its low-stock number. A blank low-stock number means 1. The suggested cart starts with those items, and the amount to buy puts the item one above the low-stock line. Save that suggestion, or start another named cart, then add or remove pantry items and change quantities. Kroger prices and deals use the same barcode lookup. Items with no barcode or no Kroger price stay on the cart and are counted as having no price. The cart total skips those items.

From a cart, **Sign in to Kroger** sends the shopper to Kroger. After they approve cart access, **Send to my Kroger cart** adds each barcode to that shopper's cart on kroger.com for pickup, then offers **Open Kroger cart**. Kroger's public Cart API only adds UPCs. It does not return a new cart id, and the price key cannot do this. Items without a barcode, and barcodes Kroger rejects, stay listed under **Not added**. Whole packages are sent: 1.5 becomes 2, and any positive amount under 1 becomes 1. Sending the list again adds those items again.

The list link is a shareable copy of the cart and stays available when Kroger sign-in is not set up. It does not add items to a Kroger cart. Each item links to its Kroger product when a live lookup has one, or to a Kroger search.

The monthly budget counts carts marked as bought during the calendar month on this phone, using live Kroger prices only. Sample prices and items with no price are not spending. Marking a cart bought does not change pantry quantities.

Kroger calls run in the Supabase Edge Function `lookup-barcode`, so the client id and secret stay on the server. The phone sends the barcode or, when there is no barcode, the item name, plus an optional ZIP code and the signed-in user's token.

A scanned barcode is not searched as text. Kroger's product id is the GTIN with the check digit removed, padded to 13 digits. Printed UPC-A `011110417008` and EAN-13 `0011110417008` both become `0001111041700`. The lookup calls `GET /products/{id}?filter.locationId=` so the nearby store price is included. `filter.term` only searches descriptions, and `filter.productId` ignores the store filter, so neither of those returns a price for a scan. Saved Kroger product ids, including the demo pantry, are tried as-is. That includes `0001111012883` (frozen broccoli), whose digits happen to pass a barcode check. An item with no barcode is priced only when one Kroger product matches the name. A different variety or a second brand is left unpriced.

Until those secrets are set, the Kroger card is marked **Sample**. The dollar amount is a placeholder, the card says Sample, and a banner says it is not a live Kroger price. A half-configured secret, or a live call that fails, shows **Unavailable** and no price.

### Apply the database changes

Apply these in order in the Supabase SQL editor, or with `supabase db push`, if they are not already on the project:

1. `supabase/migrations/20261207000000_create_pantry_items.sql`
2. `supabase/migrations/20261208000000_add_location_to_pantry_items.sql`
3. `supabase/migrations/20261208120000_add_barcode_and_price_cache.sql`
4. `supabase/migrations/20261209000000_restock_carts_and_low_stock.sql`
5. `supabase/migrations/20261209160000_kroger_customer_tokens.sql`

The barcode column and the server price cache are in the third file. `price_cache` has row level security and no client policies. The function writes it with the service role. The fourth file allows a quantity of 0, adds `low_stock_at`, and creates restock carts, the monthly budget, and shareable list links. The fifth file stores each shopper's Kroger tokens and the one-time OAuth state. Row level security is on, and `anon` and `authenticated` have no privileges on those tables. `kroger-connect` reads them with the service role.

To seed the demo pantry for `pmjdmay@gmail.com`, open `supabase/seed_demo_pantry.sql` in the SQL editor and run it after those migrations. If that auth user does not exist, the script does nothing. Running it again does not duplicate the seeded item names, the $250 budget, or the Weeknight restock cart.

### Secrets

Copy `supabase/functions/.env.example`. Set the values as Edge Function secrets, not in `mobile/.env`:

```bash
supabase secrets set KROGER_CLIENT_ID=... KROGER_CLIENT_SECRET=...
supabase functions deploy lookup-barcode
```

| Variable | Required for live prices | Where it comes from |
| --- | --- | --- |
| `KROGER_CLIENT_ID` | Yes | [Kroger developer portal](https://developer.kroger.com/). Same app for prices and carts. |
| `KROGER_CLIENT_SECRET` | Yes | Same app registration. Never put this in `mobile/.env`. |
| `KROGER_API_BASE` | No | Defaults to `https://api.kroger.com/v1`. Leave this unset for cart sign-in. Certification (`https://api-ce.kroger.com/v1`) has no shopper accounts, so cart sign-in cannot use it. |

Hosted functions already receive `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`. Do not copy those into the app. `lookup-barcode` checks the caller's Supabase JWT, then calls Kroger with the client-credentials grant and `product.compact`. Prices need the ZIP code at the top of the pantry screen so a nearby store can be chosen. A promo price of zero is not shown as a sale. Results from a successful live lookup are cached for six hours. A miss is not written to `price_cache`. Redeploy `lookup-barcode` after changing that function. Redeploy `kroger-connect` as well when scanned barcodes should be added to a Kroger cart: the Cart API wants the same 13-digit product id, and a scanned code is converted before it is sent.

### Kroger sign-in and cart

Customer carts use the [public Cart API](https://developer.kroger.com/api-products/api/cart-api-public): `PUT /v1/cart/add` with UPCs, after the shopper completes the authorization-code grant. The scope is `cart.basic:write`. Kroger rejects that scope on `client_credentials`, which is why the price key cannot create a cart. The public API adds items to the shopper's existing Kroger cart and returns no cart id. The app then links to `https://www.kroger.com/cart` so they can review and check out. The partner Cart API, which creates a cart by id, is a different product and is not used here.

On the Kroger app registration:

1. Keep `product.compact` for prices.
2. Add the `cart.basic:write` scope. Kroger may have to approve cart access before sign-in works. Until then, the cart screen shows Kroger's refusal.
3. Register these Web Redirect URLs exactly, including the trailing slash. Kroger compares the whole address.
   - `https://home-food-app.pmjdmay.workers.dev/`
   - `http://localhost:8081/` while `npx expo start --web` uses that port. If Expo prints a different port, register that origin with a trailing slash instead.
   - Each Cloudflare preview origin you need, for example `https://<preview>-home-food-app.pmjdmay.workers.dev/`.

The redirect lands on the app. The app sends the code to the `kroger-connect` Edge Function with the signed-in shopper's Supabase token. The function checks a one-time `state` value, exchanges the code with the client secret, and stores the refresh token for that user only. The browser bundle never receives the client secret or the refresh token.

There are no new secret names. Cart sign-in uses `KROGER_CLIENT_ID` and `KROGER_CLIENT_SECRET`. Apply the fifth migration, then deploy:

```bash
supabase functions deploy kroger-connect
```

The function expects the gateway JWT check to stay on. `supabase-js` sends the shopper's access token.

For a local stand-in that does not call Kroger and does not check Smart Pantry sign-in:

```bash
node --experimental-strip-types shared/prices/kroger-dev-server.ts
```

Point only a local app at `http://127.0.0.1:8791/functions/v1/kroger-connect` with `EXPO_PUBLIC_KROGER_CONNECT_URL`. Leave that unset in any deployed build.

For a local price function without deploying:

```bash
node --experimental-strip-types shared/prices/dev-server.ts
```

That process binds to `127.0.0.1` and does not check sign-in. Point the app at it with `EXPO_PUBLIC_PRICE_LOOKUP_URL` in `mobile/.env` only on your machine.

### Email confirmation

Create account sends Supabase an `emailRedirectTo`. On the web that is the current origin when it is this app: `https://home-food-app.pmjdmay.workers.dev/`, a Cloudflare preview host for this worker (`https://<name>-home-food-app.pmjdmay.workers.dev/` or `https://<name>.home-food-app.pmjdmay.workers.dev/`), or `http://localhost:<port>/` and `http://127.0.0.1:<port>/` while the app itself is running there. A native build has no deep link, so those emails use the deployed site. The address is never a hardcoded localhost in a deployed build.

The app reads the return itself. A hash with `access_token` and `refresh_token` signs the person in. A hash or query with `error` / `error_description` shows that the link expired or could not be confirmed. A `?code=` without `state` is exchanged as a Supabase email code. A Kroger return (`?code=` or `?error=` together with `state`) and a shared list (`#restock/...`) are not treated as email links.

Supabase ignores `emailRedirectTo` when it is not allowed and falls back to the Site URL. This repo has no `supabase/config.toml`. The hosted project is `fbwsnghdiwwspvgtinim`. In the dashboard, open Authentication → URL Configuration and set:

Site URL (no trailing slash; this is also the fallback):

```
https://home-food-app.pmjdmay.workers.dev
```

Redirect URLs, one entry each. `*` does not match `.` or `/`. `**` matches the rest of the path. Add a trailing slash on exact origins.

```
https://home-food-app.pmjdmay.workers.dev/
https://home-food-app.pmjdmay.workers.dev/**
https://*-home-food-app.pmjdmay.workers.dev/**
https://*.home-food-app.pmjdmay.workers.dev/**
http://localhost:8081/**
http://127.0.0.1:8081/**
http://localhost:*/**
http://127.0.0.1:*/**
```

The same host as the Site URL is accepted for any path, so the production redirect works once the Site URL is the deployed site. Preview hosts and localhost still need the redirect list. If a preview hostname has a dot in the name before `-home-food-app`, add that exact origin with a trailing slash. Do not use `**` in the hostname: it can match a different site.

Leave the Confirm signup template on the default `{{ .ConfirmationURL }}` link. A custom template that only uses `{{ .SiteURL }}` ignores `emailRedirectTo`. There is no password-reset, magic-link, or resend screen in the app. No SQL change is required.

### Checks

From `mobile/`:

```bash
npx tsc --noEmit
npx expo lint
```

From the repo root, using that TypeScript install:

```bash
mobile/node_modules/.bin/tsc -p supabase/functions/tsconfig.json
node --experimental-strip-types --test shared/prices/barcode.test.ts shared/prices/lookup.test.ts shared/prices/pantryItem.test.ts shared/prices/restock.test.ts shared/prices/krogerCart.test.ts mobile/src/authRedirect.test.ts mobile/src/web/focusCamera.test.ts
```
