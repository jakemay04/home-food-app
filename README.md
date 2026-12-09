# home-food-app

An application that helps manage the food in your pantry and uses automation to help you get good deals and make pickup orders for groceries.

## Barcode lookup and store prices

From **Add an item**, scan a food barcode or type the digits. The app looks the code up, fills in the product name when Open Food Facts knows it, and shows the Kroger price and any sale. Manual entry still works if you leave the barcode blank. Items saved with a barcode keep a Kroger price line on the pantry list.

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

## Host the website on Cloudflare Pages

The Expo app in `mobile/` exports to a static site. Metro already watches `shared/`, and the export bundles those imports into the same JavaScript. Cloudflare Pages builds that site from GitHub and serves it over HTTPS. Camera barcode scanning in the browser needs a secure context; the hosted site has one. Typing a barcode works either way.

The export is one `index.html` plus assets. Pages returns that file for any path that is not a real asset, as long as the output has no top-level `404.html`. That is the SPA fallback. A `_redirects` rule such as `/* /index.html 200` is the Netlify pattern; on Pages it is either ignored as a loop or it replaces the JavaScript files with HTML.

Nothing here is deployed until you connect the repository in the Cloudflare dashboard. No host account is created by this repo.

### Pages project settings

In the Cloudflare dashboard, open **Workers & Pages → Create → Pages → Connect to Git**. Authorize GitHub and choose `jakemay04/home-food-app`. Use framework preset **None** and these settings:

| Setting | Value |
| --- | --- |
| Production branch | `cursor/barcode-prices-07e8` after the hosting pull request is merged into it. That branch has pantry editing, barcode lookup, and this web build. `main` does not, until those pull requests are merged. Pages runs this same build command on every branch it builds. |
| Root directory | Leave empty (repository root). The app imports `shared/` from outside `mobile/`, and the export has to see that folder. |
| Build command | `npm ci --prefix mobile && npm run export:web --prefix mobile` |
| Build output directory | `mobile/dist` |
| Node.js | `22.23.5`, from `.node-version` in the repository root. Expo SDK 58 requires Node `^22.13.0`. Pages reads that file from the root directory above, so a separate `NODE_VERSION` variable is unnecessary. |

`npm run export:web` runs `expo export --platform web` and writes `mobile/dist`. Files in `mobile/public/` would be copied into that folder; there is no `404.html` there.

Environment variables go under **Settings → Variables and Secrets** (the same fields are on the create form). Add them for **Production** and **Preview** before the first build. Expo inlines `EXPO_PUBLIC_*` while it exports, so a later change needs a new deployment. Use the Project URL and the anon public key from the Supabase dashboard (Project Settings → API), the same pair as `mobile/.env` on your machine. Do not commit either value.

| Name | Set on Pages |
| --- | --- |
| `EXPO_PUBLIC_SUPABASE_URL` | Yes |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Yes |

Leave `EXPO_PUBLIC_PRICE_LOOKUP_URL` unset so the site calls the `lookup-barcode` Edge Function. Keep `KROGER_CLIENT_ID`, `KROGER_CLIENT_SECRET`, and `KROGER_API_BASE` on that function (`supabase secrets set`), which is the only place the lookup reads them. The anon key is public in the browser bundle; row level security is what protects pantry rows. The service role key stays on Supabase.

The project name you pick is the hostname: `https://<project>.pages.dev`. Preview builds use `https://<branch>.<project>.pages.dev`.

### Supabase for the hosted site

Apply these migrations if they are not already on the project (SQL editor, or `supabase db push` from a linked project):

- `supabase/migrations/20261207000000_create_pantry_items.sql`
- `supabase/migrations/20261208000000_add_location_to_pantry_items.sql`
- `supabase/migrations/20261208120000_add_barcode_and_price_cache.sql`

Then set the Kroger secrets and deploy the function, as in [Secrets](#secrets):

```bash
supabase secrets set KROGER_CLIENT_ID=... KROGER_CLIENT_SECRET=...
supabase functions deploy lookup-barcode
```

In the Supabase dashboard, open **Authentication → URL Configuration**:

- **Site URL:** `https://<project>.pages.dev`
- **Redirect URLs:** `https://<project>.pages.dev/**` and `https://*.<project>.pages.dev/**`

The app signs in with email and password and does not read a session out of the address bar. When email confirmation is on, the message in that email opens the Site URL, and the person signs in afterward with the password they chose.

### Check the static export locally

From `mobile/`, with `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` in the environment or in `mobile/.env`:

```bash
npm run export:web
npx expo serve
```

Open the URL it prints (usually `http://localhost:8081`). You should get the Smart Pantry sign-in screen. That local server answers 404 for any other path. On Cloudflare Pages, an unknown path returns `index.html` instead. `localhost` is HTTP; the hosted Pages URL is the place to try the camera.
