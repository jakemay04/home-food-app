# home-food-app

An application that helps manage the food in your pantry and uses automation to help you get good deals and make pickup orders for groceries.

## Barcode lookup and store prices

From **Add an item**, scan a food barcode or type the digits. The app looks the code up, fills in the food name when Open Food Facts or a Kroger listing knows it, and fills the package size as the unit when that text is short. Quantity starts at 1, so the item can be saved after changing only the quantity. Storage is a Fridge, Freezer, or Pantry choice. Expiration stays blank until a date is entered or 7, 14, or 30 days from today is chosen. The Kroger price and any sale still show on the form. Manual entry still works if the barcode is left blank. Items saved with a barcode keep a Kroger price line on the pantry list.

Kroger calls run in the Supabase Edge Function `lookup-barcode`, so the client id and secret stay on the server. The phone only sends the barcode, an optional ZIP code, and the signed-in user's token.

Until those secrets are set, the Kroger card is marked **Sample**. The dollar amount is a placeholder, the card says Sample, and a banner says it is not a live Kroger price. A half-configured secret, or a live call that fails, shows **Unavailable** and no price.

### Apply the database changes

The barcode column and the server price cache are in `supabase/migrations/20261208120000_add_barcode_and_price_cache.sql`. Apply it to the Supabase project (SQL editor or `supabase db push`) along with the earlier pantry migrations. `price_cache` has row level security and no client policies. The function writes it with the service role.

### Secrets

Copy `supabase/functions/.env.example`. Set the values as Edge Function secrets, not in `mobile/.env`:

```bash
supabase secrets set KROGER_CLIENT_ID=... KROGER_CLIENT_SECRET=...
supabase functions deploy lookup-barcode
```

| Variable | Required for live prices | Where it comes from |
| --- | --- | --- |
| `KROGER_CLIENT_ID` | Yes | [Kroger developer portal](https://developer.kroger.com/). Public API, client-credentials scope `product.compact`. |
| `KROGER_CLIENT_SECRET` | Yes | Same app registration. |
| `KROGER_API_BASE` | No | Defaults to `https://api.kroger.com/v1`. Certification is `https://api-ce.kroger.com/v1`. |

Hosted functions already receive `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`. The function checks the caller's Supabase JWT, then calls Kroger. Prices need the ZIP code at the top of the pantry screen so a nearby store can be chosen. A promo price of zero is not shown as a sale. Results from a successful live lookup are cached for six hours. Redeploy `lookup-barcode` after changing this function.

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
