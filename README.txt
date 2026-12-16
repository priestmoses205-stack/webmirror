WebMirror - source bundle
=========================
Files: index.html, app.js, design.js, api/send.js, package.json, vercel.json

Host it anywhere:
1. Vercel: create a project, drag this folder in (or run `vercel deploy --prod`). /api/send works as a serverless function.
2. Netlify: drop the folder on app.netlify.com/drop. Move api/send.js logic to a Netlify function if you need the SMTP relay.
3. Any static host (GitHub Pages, Cloudflare Pages, Hostinger): upload index.html, app.js, design.js. Everything except the SMTP relay (/api/send) works without a server.

First open asks you to set the admin passphrase for that browser.
Sending: paste a Resend key (starts re_) or Brevo key (starts xkeysib-) in Delivery, or use Gmail SMTP with an app password.
