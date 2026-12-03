# PHULO custom domain

The same Render web service serves `design.phulo.in` and `phulo-mern-b4n2.onrender.com`. The existing `phulo.in` site and its DNS/email records remain with the owner's original hosting.

DNS: `design` CNAME → `phulo-mern-b4n2.onrender.com`. Add `design.phulo.in` in Render Custom Domains and verify it; Render provisions HTTPS.

Render environment configuration:

- `FRONTEND_ORIGIN=https://design.phulo.in`
- `FRONTEND_ORIGIN_SECONDARY=https://phulo-mern-b4n2.onrender.com`

Both are explicit origins accepted by CORS and CSRF checks. Sibling subdomains, arbitrary ports, HTTP in production and missing/forged CSRF tokens remain rejected. Credentials, signing secrets and other environment variables are unchanged. The frontend uses relative `/api` and asset URLs, so each hostname calls its own backend. Cookies are host-scoped: users must sign in separately on the new hostname; existing accounts and orders remain in the same database.

Keep the Render subdomain enabled while users transition. If Razorpay is connected later, configure its verified website and webhook URL for the custom hostname; do not change provider keys or billing merely to move the hostname.
