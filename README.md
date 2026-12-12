# Next Task Connect

The sign-in page shown when you connect Claude to Next Task (`oauth/consent.html`).

- No task data, emails or passwords are stored here. Sign-ins go straight from the page to Supabase over HTTPS.
- The key in the page is Supabase's public publishable key. Row Level Security in the database decides what each person can see.
- The app's code lives in the private `next-task` repo.
