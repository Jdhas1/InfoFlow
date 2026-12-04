# Deploying the beta (Cloudflare Pages + Cloudflare Access)

The app is a static site: Cloudflare builds it from GitHub and serves the files. Cloudflare Access puts a sign-in in front of it so only invited testers can open it.

## One-time setup

1. **Pages project** (Cloudflare dashboard → Workers & Pages → Create application → the Pages link at the bottom → Import an existing Git repository → GitHub → InfoFlow → Begin setup). Cloudflare now leads with Workers; look for the Pages option rather than "build an app":
   1. Repository: `Jdhas1/InfoFlow`. Production branch: `main`.
   2. Framework preset: None. Build command: `npm run build`. Build output directory: `dist`.
   3. Project name: `infomapper` (sets the address `infomapper.pages.dev`).
   4. Environment variable: `NODE_VERSION` = `22` (`.nvmrc` says the same).
   5. Every merge to `main` publishes the site. Each pull request gets its own preview address.
2. **Access** (Cloudflare dashboard → Zero Trust → Access → Applications → Add → Self-hosted):
   1. Add both addresses: the site (`<project>.pages.dev`) and its previews (`*.<project>.pages.dev`).
   2. Policy: Allow, with the testers' email addresses (or their company's email domain).
   3. Sign-in method: One-time PIN (Cloudflare emails a code; testers need no account).
3. **Check**: open the site in a private window. You should see the Cloudflare sign-in, not the app.

## Every release

1. Bump `version` in `package.json` (shown in the app footer).
2. Merge to `main`. Cloudflare builds and publishes within a few minutes.

## Settings in the code

1. `public/_headers`: security headers (no outside connections, no search indexing). Tested by `tests/e2e/headers.spec.ts`.
2. `src/config.ts`: the feedback form address.
