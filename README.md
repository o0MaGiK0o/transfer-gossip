# Transfer Gossip

Premier League transfer news you can trust. Live site: https://o0magik0o.github.io/transfer-gossip/

- `config/sources.json`: the feeds we read and each outlet's starting tier.
- `scripts/update.mjs`: fetches feeds, reads headlines into claims, scores sources, writes `site/data/stories.json`.
- `site/`: the website (static, served by GitHub Pages).
- `.github/workflows/update.yml`: is scheduled every 15 minutes (GitHub often runs it every 30 to 40), saves claim history to the `data` branch and deploys the site.

Run locally: `npm ci && npm test && npm run update`, then serve `site/`.
