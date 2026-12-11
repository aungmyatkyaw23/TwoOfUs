# twoOfUs

A private, mobile-first shared space for two people: a relationship counter, shared live doodle board, and synchronized tic-tac-toe. The browser contains only the Supabase URL and public anon key. PIN hashes, internal Auth credentials, and the service-role key stay on the server.

## 1. Supabase setup

Create a Supabase project and run [`supabase/migrations/202612110001_pair_app.sql`](supabase/migrations/202612110001_pair_app.sql) in the SQL Editor (or apply it with the Supabase CLI). It creates:

- A private schema for PIN hashes, pair member IDs, and rate limits.
- `verify_pair_pin`, executable only by `service_role`, with a five-guess / 15-minute limit per salted address.
- RLS-protected shared doodle and game rows, plus member-only mutation RPCs.
- A Realtime publication entry for the small game row and private-channel authorization policies. Doodle strokes stream through Broadcast, while the saved board is loaded from Postgres on open.

### Create the two internal Auth identities

In **Authentication → Users**, add two users manually. These are backend-only identities, not accounts the two people need to type. Use non-routable addresses such as `him@twoofus.invalid` and `her@twoofus.invalid`, and generate a different strong random password for each. Turn off public sign-ups in **Authentication → Settings**. Copy each user UUID.

In the SQL Editor, associate those user UUIDs with the two roles:

```sql
insert into app_private.pair_members (user_id, player)
values
  ('HIM_AUTH_USER_UUID', 'him'),
  ('HER_AUTH_USER_UUID', 'her')
on conflict (user_id) do update set player = excluded.player;
```

Set the two PIN hashes from the SQL Editor. Replace each quoted placeholder with a different 4–6 digit PIN, run the query, and do not commit the real values into this repository:

```sql
insert into app_private.pin_credentials (player, pin_hash)
values
  ('him', extensions.crypt('HIM_PRIVATE_PIN', extensions.gen_salt('bf', 12))),
  ('her', extensions.crypt('HER_PRIVATE_PIN', extensions.gen_salt('bf', 12)))
on conflict (player) do update
set pin_hash = excluded.pin_hash, changed_at = now();
```

Use two distinct PINs so the app can identify which person signed in.

The PIN RPC is only callable with the service-role key. Database RLS allows reads only to the two UUIDs in `pair_members`; game moves and doodle changes are validated by authenticated RPCs.

In **Database → Replication**, make sure `pair_doodle` and `pair_game` are included in `supabase_realtime` (the migration adds both). In **Realtime → Settings**, disable public access so clients must use the private channels and member policies created by the migration.

### Configure the Edge Function

Set the function secrets (obtain the service-role secret in **Project Settings → API Keys**; never put it in a `VITE_` variable):

```sh
supabase secrets set \
  HIM_AUTH_EMAIL='him@twoofus.invalid' \
  HIM_AUTH_PASSWORD='THE_RANDOM_PASSWORD_FOR_HIM' \
  HER_AUTH_EMAIL='her@twoofus.invalid' \
  HER_AUTH_PASSWORD='THE_RANDOM_PASSWORD_FOR_HER' \
  PIN_RATE_LIMIT_SALT='A_LONG_RANDOM_SECRET_VALUE' \
  APP_ORIGIN='https://YOUR-VERCEL-DOMAIN.vercel.app'
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are available to deployed Supabase Edge Functions by default. Deploy the function:

```sh
supabase functions deploy verify-pin
```

For local development, set `APP_ORIGIN='http://localhost:5173'` in the function secrets. For production, set it to the exact Vercel origin (scheme and hostname, no trailing slash). Update it if your production hostname changes.

## 2. Local setup and Vercel environment

Copy `.env.example` to `.env` and set the project URL and **anon/public** key from **Project Settings → API Keys**. Set the anniversary as `YYYY-MM-DD`:

```sh
cp .env.example .env
npm install
npm run dev
```

Set the same three `VITE_` variables in Vercel → Project → Settings → Environment Variables, then deploy. `VITE_ANNIVERSARY_DATE` is public configuration, not a secret. Never add the service-role key, PINs, or internal Auth passwords to Vercel’s client-side `VITE_` environment variables.

## 3. Project map

```text
src/
  App.tsx
  components/
    LoveGate.tsx
    PinLogin.tsx
    RelationshipCounter.tsx
    DoodleBoard.tsx
    TicTacToe.tsx
  lib/supabase.ts
  types.ts
  index.css
supabase/
  config.toml
  functions/verify-pin/index.ts
  migrations/202612110001_pair_app.sql
```

Supabase Auth stores and refreshes the browser session in local storage. The private Realtime channel streams doodle stroke starts and points; completed strokes are appended to Postgres. Tic-tac-toe moves are row-locked and validated in a database RPC, and the score persists between rounds. The client assigns **X** to Him and **O** to Her.

## Security notes

- The “Do you love me?” screen is playful only; it is not an access control.
- PIN verification runs in a Supabase Edge Function. PIN hashes use bcrypt (`pgcrypto`), are never selected into the client, and attempts are rate-limited.
- A successful PIN exchange returns the matching pre-created Supabase Auth session. Session refresh tokens are persisted by `supabase-js`; sign-out clears them.
- Keep Supabase Auth public sign-ups disabled and only insert the two intended Auth IDs into `app_private.pair_members`.
- The shared content tables have RLS enabled and grant no direct client writes. All state-changing operations verify pair membership in security-definer RPCs.
