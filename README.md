# home-food-app

An application that helps manage the food in your pantry and uses automation to help you get good deals and make pickup orders for groceries.

## Barcode lookup and store prices

From **Add an item**, scan a food barcode or type the digits. The app looks the code up, fills in the product name when Open Food Facts knows it, and shows Kroger and Walmart prices side by side. Manual entry still works if you leave the barcode blank. Items saved with a barcode keep a price line on the pantry list.

Retailer calls run in the Supabase Edge Function `lookup-barcode`, so Kroger and Walmart secrets stay on the server. The phone only sends the barcode, an optional ZIP code, and the signed-in user's token.

Until those secrets are set, each missing retailer is marked **Sample**. The dollar amounts are placeholders, the cards say Sample, and a banner says they are not live store prices. A retailer that is only partly configured, or a live call that fails, shows **Unavailable** and no price.

### Apply the database changes

The barcode column and the server price cache are in `supabase/migrations/20261208120000_add_barcode_and_price_cache.sql`. Apply it to the Supabase project (SQL editor or `supabase db push`) along with the earlier pantry migrations. `price_cache` has row level security and no client policies. The function writes it with the service role.

### Secrets

Copy `supabase/functions/.env.example`. Set the values as Edge Function secrets, not in `mobile/.env`:

```bash
supabase secrets set KROGER_CLIENT_ID=... KROGER_CLIENT_SECRET=...
supabase secrets set WALMART_CONSUMER_ID=... WALMART_PUBLISHER_ID=... WALMART_KEY_VERSION=1
supabase secrets set WALMART_PRIVATE_KEY="$(cat walmart-private.pem)"
supabase functions deploy lookup-barcode
```

| Variable | Required for live prices | Where it comes from |
| --- | --- | --- |
| `KROGER_CLIENT_ID` | Kroger | [Kroger developer portal](https://developer.kroger.com/). Public API, client-credentials scope `product.compact`. |
| `KROGER_CLIENT_SECRET` | Kroger | Same app registration. |
| `KROGER_API_BASE` | No | Defaults to `https://api.kroger.com/v1`. Certification is `https://api-ce.kroger.com/v1`. |
| `WALMART_CONSUMER_ID` | Walmart | [Walmart Affiliate API](https://walmart.io/) consumer id. |
| `WALMART_PRIVATE_KEY` | Walmart | Unencrypted PKCS#8 or PKCS#1 PEM. The matching public key is uploaded in the Walmart portal. |
| `WALMART_KEY_VERSION` | No | Defaults to `1`. |
| `WALMART_PUBLISHER_ID` | Walmart | Impact publisher id sent as `publisherId`. |
| `WALMART_API_BASE` | No | Defaults to the Affiliate Product Lookup v2 base URL. |

Hosted functions already receive `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`. The function checks the caller's Supabase JWT, then calls the retailers. Kroger prices need the ZIP code at the top of the pantry screen. Walmart prices are Walmart.com online prices. Results from a successful live lookup are cached for six hours.

For a local function without deploying:

```bash
node --experimental-strip-types shared/prices/dev-server.ts
```

That process binds to `127.0.0.1` and does not check sign-in. Point the app at it with `EXPO_PUBLIC_PRICE_LOOKUP_URL` in `mobile/.env` only on your machine.

### Checks

From `mobile/`:

```bash
npx tsc --noEmit
npx expo lint
```

From the repo root, using that TypeScript install:

```bash
mobile/node_modules/.bin/tsc -p supabase/functions/tsconfig.json
node --experimental-strip-types --test shared/prices/lookup.test.ts shared/prices/pantryItem.test.ts
```
