# Classpot

A simple booking and payments platform for independent gyms in Spain.

- [CONTRACT.md](CONTRACT.md): what we are building and why
- [PLAN.md](PLAN.md): the steps, in order
- [CLAUDE.md](CLAUDE.md): code rules and commands

## Setting up alerts

The database queues alerts and calls the app to send them. Until this is set up on the live site, alerts wait in the queue and are dropped once their class starts.

1. In Vercel, add these environment variables to production, then redeploy:
   - `SUPABASE_SECRET_KEY`: the secret key from Supabase's API settings
   - `ALERTS_SECRET`: any long random text
   - `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`: create once with `pnpm exec web-push generate-vapid-keys`. Changing them later switches everyone's phone alerts off.
   - `BREVO_API_KEY` and `EMAIL_FROM`: the Brevo key, and a sender address on your domain
2. In Supabase's SQL editor, tell the database where to call, with the same secret:

   ```sql
   select vault.create_secret('https://<your domain>/api/internal/send-alerts', 'alerts_url');
   select vault.create_secret('<the ALERTS_SECRET value>', 'alerts_secret');
   ```
