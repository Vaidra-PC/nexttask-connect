# getnexttask.com

The website for Next Task, served by GitHub Pages at https://getnexttask.com (DNS on Cloudflare).

- `index.html`: homepage
- `privacy.html`: privacy policy (served at /privacy)
- `delete-account.html`: account deletion page for Google Play (served at /delete-account)
- `confirmed.html`, `reset.html`: pages the sign-up confirmation and password-reset emails link to
- `oauth/consent.html`: the sign-in page shown when you connect an AI assistant to Next Task
- `site.css`, `favicon.svg`: shared style and icon

No task data, emails or passwords are stored here. Sign-ins go straight from the page to Supabase over HTTPS.
The key in the pages is Supabase's public publishable key; Row Level Security in the database decides what each person can see.
The app's code lives in the private `next-task` repo.
