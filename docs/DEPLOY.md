# Deploying the beta (Cloudflare Pages + Cloudflare Access)

The app is a static site: Cloudflare builds it from GitHub and serves the files. Cloudflare Access puts an email sign-in in front of it: anyone can get in, but only after typing an email address and the one-time code Cloudflare sends to it (Jared's choice, Dec 2026: no allow list to keep up, and you can see who signed in).

## One-time setup

1. **Pages project** (Cloudflare dashboard → Workers & Pages → Create application → the Pages link at the bottom → Import an existing Git repository → GitHub → InfoFlow → Begin setup). Cloudflare now leads with Workers; look for the Pages option rather than "build an app":
   1. Repository: `Jdhas1/InfoFlow`. Production branch: `main`.
   2. Framework preset: None. Build command: `npm run build`. Build output directory: `dist`.
   3. Project name: `infomapper` (sets the address `infomapper.pages.dev`).
   4. Environment variable: `NODE_VERSION` = `22` (`.nvmrc` says the same).
   5. Every merge to `main` publishes the site. Each pull request gets its own preview address.
2. **Access** (the sign-in in front of the site):
   1. In the Pages project: Settings → General → **Preview access** → **Restrict previews**. This creates an Access application named after the project, covering the preview addresses (`*.infomapper.pages.dev`).
   2. Zero Trust → Access controls → Applications → open that application → Configure. Under the public hostname, delete the `*` in the Subdomain box and save. The application now covers the main address, `infomapper.pages.dev`.
   3. In the same application, under **Access policies**, open the policy ("Cloudflare Pages Preview URLs"), set its Include rule to **Login Methods → One-time PIN** (the selector has no "Everyone" option), and save. The action stays **Allow**. Anyone who completes the emailed code gets in.
   4. Under **Authentication**, leave the identity providers on "Select all": that includes One-time PIN (an emailed code; testers need no account).
   5. Preview addresses are no longer covered once the `*` is removed. Before sharing a preview link, add a second application for `*.infomapper.pages.dev` the same way, or keep preview links to yourself.
3. **Check**: open the site in a private window. You should see the Cloudflare sign-in, not the app.

## Every release

1. Bump `version` in `package.json` (shown in the app footer).
2. Merge to `main`. Cloudflare builds and publishes within a few minutes.

## Settings in the code

1. `public/_headers`: security headers (no outside connections, no search indexing). Tested by `tests/e2e/headers.spec.ts`.
2. `src/config.ts`: the feedback form address.
