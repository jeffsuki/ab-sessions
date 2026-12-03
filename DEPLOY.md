# Deploying

The app is static files that talk directly to Supabase. Logins are handled by
Supabase, not by the host, so any static host works.

## Now: GitHub Pages, one shared login

1. Create an empty **public** repo named `ab-sessions` on GitHub (free accounts
   can only publish Pages from public repos). Then in this folder:

   ```
   git init -b main
   git add .
   git commit -m "Session app"
   git remote add origin https://github.com/<your-user>/ab-sessions.git
   git push -u origin main
   ```

2. In the repo: Settings → Pages → Source → **GitHub Actions**. The included
   workflow tests, builds and publishes on every push to `main`. The site appears
   at `https://<your-user>.github.io/ab-sessions/`.

3. In Supabase → Authentication → URL Configuration, set **Site URL** to that
   address, so the confirmation email links back to the app.

4. Open the site, choose Daftar, and create the one team account. The first
   account ever created becomes the admin. Share its password with the team.
   Each device remembers the email after the first login, so staff only type
   the password.

Anyone else who signs up gets an inactive account that sees nothing until the
admin activates it on the Tim page. That is also how individual therapist
logins are switched on later: no code change needed.

## Later: Cloudflare Pages (private repo)

Make the repo private, delete `.github/workflows/deploy.yml`, and in Cloudflare
choose Workers & Pages → Create → Pages → Connect to Git. Build command
`npm run build`, output directory `dist`. `public/_headers` and `.nvmrc` are
already in place for it. Update the Supabase Site URL to the new address.
