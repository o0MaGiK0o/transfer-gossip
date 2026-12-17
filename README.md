# Transfer Gossip

Premier League transfer news you can trust. Live site: https://o0magik0o.github.io/transfer-gossip/

- `config/sources.json`: the feeds we read and each outlet's starting tier.
- `scripts/update.mjs`: fetches feeds, reads headlines into claims, scores sources, writes `site/data/stories.json`.
- `site/`: the website (static, served by GitHub Pages).
- `.github/workflows/update.yml`: is scheduled every 15 minutes (GitHub often runs it every 30 to 40), saves claim history to the `data` branch and deploys the site.

Run locally: `npm ci && npm test && npm run update`, then serve `site/`.

## Shared reader ratings (Supabase)

Reader stars are shared through a free Supabase project. Until `site/config.js` has a URL and key, stars are saved on each reader's device only.

1. Create a free project at supabase.com.
2. SQL Editor > New query: paste `supabase/schema.sql` and Run.
3. Authentication > Sign In / Providers: turn on **Allow anonymous sign-ins**. Each browser gets an invisible sign-in, so a reader counts once per source and can change their stars. Supabase limits new anonymous sign-ins to 30 an hour per IP address by default.
4. Project Settings > API Keys: copy the project URL and the publishable key into `site/config.js`. Both are meant to be public; row level security only lets a reader write their own rating, and everyone sees only totals.

The average shows once 3 readers have rated a source. Reader stars never change the trust score.
