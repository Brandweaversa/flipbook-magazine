# Flipbook Magazine

A flipbook magazine web app with real page-turning (turn.js), built with Next.js + Supabase.

- Readers: open the site, pick a magazine, flip pages like a real book.
- Logged-in users: click "Comments: ON" to pin comments to any spot on a page (a clear banner tells you when comment mode is on/off). Your reading position is remembered.
- Owner: log in at `/admin` to create magazines, upload page images yourself, fix their order, and draw clickable link boxes (hotspots) on any page.

## Setup

Do NOT follow a generic Next.js tutorial. Follow the step-by-step **Setup Guide** document that came with this project. In short:

1. Upload these files to a new GitHub repository.
2. In Supabase, run `supabase/schema.sql` once (it creates all tables, security rules and the `magazine-pages` image bucket).
3. In Supabase, turn off open sign-ups and create your own user account.
4. Deploy on Vercel with two environment variables:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
5. Open `https://your-site.vercel.app/admin`, log in, create a magazine and upload your page images.

## Where things live

- `app/` – pages and styles
- `components/` – Reader (flipbook + comments + links), AdminApp (uploads + link editor), HomeBooks, LoginBox
- `lib/` – Supabase client and types
- `supabase/schema.sql` – one-click database setup
- `public/turn.min.js`, `public/jquery.min.js` – the page-turning engine (vendored, MIT licensed)

## Notes

- Comments are always attributed to the logged-in user; only the author can delete their own comment.
- The `states` table stores each reader's current page as JSON-ready data - the future collab feature builds on it.
- The Supabase "anon" key is safe to expose: it is designed to be public, and the security rules (RLS) in `schema.sql` protect the data.
