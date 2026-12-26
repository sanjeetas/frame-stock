# Google Tag Manager on design.phulo.in

The application supports a single Google Tag Manager web container through the
server environment variable `GTM_CONTAINER_ID`. This is a public `GTM-…` identifier,
not a Google password, OpenAI key or GA4 `G-…` measurement ID. Blank/missing means
no Google container is injected and no Google tracking hosts are added to CSP.

## Get the ID

Open https://tagmanager.google.com/ with the business Google account. Choose the
existing web container, or create an account/container named `design.phulo.in`
with Web as its target platform. Copy the `GTM-…` ID displayed in the workspace.
Use the business's real container; never activate a sample container ID.

## Activate

In the existing Render service, add `GTM_CONTAINER_ID` under Environment and use
Save, rebuild and deploy. No frontend build-time variable or hardcoded account
ID is required. Once the deploy is Live, inspect the initial HTML response for
one GTM script in head and one noscript iframe immediately after body. The
bootstrap runs asynchronously and propagates a fresh CSP nonce to the script it
loads. HTML containing a nonce is not cached. JS/CSS assets stay static.

Use Tag Manager Preview / Tag Assistant with `https://design.phulo.in/` to verify
connection to the correct container. Container installation alone does not
publish an Analytics or Ads tag: configure and publish the intended tags in the
Google workspace. If Analytics already comes through this container, do not add
a second hardcoded GA4 script. The app uses hash routes; configure and validate
SPA/history measurement in the container rather than assuming every screen
change reloads the page. This implementation does not add customer names,
phone numbers, orders, designs or other private account data to dataLayer.

Existing site/consent settings and each Google tag's consent checks should be
configured in the container before publishing tracking tags. The app does not
invent an Analytics property or activate advertising/conversion tracking.

## Security and scope

Only validated uppercase `GTM-…` IDs are accepted. The site keeps a strict
script policy using per-response nonces; it does not enable unsafe inline script
or eval. Google Tag Manager and standard GA endpoints are allowed when enabled;
Razorpay's existing permissions remain intact. Tag Manager Custom JavaScript
variables that require eval and non-Google advertising providers may need a
separate reviewed policy change. No additional domains are opened automatically
based on container contents.

This changes the Render-hosted app at `design.phulo.in` (and its existing Render
alias). The separate primary `phulo.in` website at Hostinger is not modified.
To disable, remove/blank `GTM_CONTAINER_ID` and redeploy.

References:
- https://developers.google.com/tag-platform/tag-manager/web
- https://developers.google.com/tag-platform/security/guides/csp
