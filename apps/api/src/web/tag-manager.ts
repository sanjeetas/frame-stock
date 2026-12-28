import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import express, { Router, type RequestHandler } from "express";

export const containerIdPattern = /^GTM-[A-Z0-9]{4,20}$/;
export const measurementIdPattern = /^G-[A-Z0-9]{4,20}$/;
const noncePattern = /^[A-Za-z0-9+/=_-]{16,128}$/;

// The storefront uses hash routes. Report stable path names to Analytics,
// where the normal Page path dimension drops URL fragments.
const storefrontPageTracking = (measurementId: string) => `
(function () {
  var titles = {
    home: 'Home', catalog: 'Catalog', customised: 'Customised Products',
    library: 'Image Library', 'ai-design': 'AI Studio', contact: 'Contact',
    account: 'My Account', downloads: 'My Downloads', admin: 'Admin',
    'payment-preview': 'Payment Preview'
  };
  var queue = window.dataLayer = window.dataLayer || [];
  function googleTag() { queue.push(arguments); }
  function currentPage() {
    var route = window.location.hash.slice(1) || 'home';
    if (!Object.hasOwn(titles, route)) return null;
    return {
      page_location: window.location.origin + (route === 'home' ? '/' : '/' + route),
      page_title: titles[route] + ' | PHULO Multi Graphics'
    };
  }
  var previous = currentPage();
  // The existing Google tag sends the initial view after this context is set.
  if (previous) googleTag('set', previous);
  window.addEventListener('hashchange', function () {
    var next = currentPage();
    if (!next || (previous && previous.page_location === next.page_location)) return;
    if (previous) next.page_referrer = previous.page_location;
    googleTag('event', 'page_view', Object.assign({ send_to: ${JSON.stringify(measurementId)} }, next));
    googleTag('set', next);
    previous = next;
  });
})();
`;

export function tagManagerNonce(containerId?: string): RequestHandler {
  return (_req, res, next) => {
    if (containerId) res.locals.gtmNonce = randomBytes(24).toString("base64");
    next();
  };
}

/** The public container ID is configuration, never arbitrary HTML or script. */
export function renderTagManagerHtml(html: string, containerId?: string, nonce?: string, measurementId?: string) {
  if (!containerId) return html;
  if (!containerIdPattern.test(containerId) || !nonce || !noncePattern.test(nonce)) throw Error("Invalid Tag Manager configuration.");
  if (measurementId && !measurementIdPattern.test(measurementId)) throw Error("Invalid Analytics measurement ID.");
  if (!/<head(?:\s[^>]*)?>/i.test(html) || !/<body(?:\s[^>]*)?>/i.test(html)) throw Error("Tag Manager requires a complete HTML document.");
  if (/googletagmanager\.com\/(?:gtm\.js|ns\.html)/i.test(html)) throw Error("Tag Manager is already installed in the HTML template.");
  const script = `\n<!-- Google Tag Manager -->\n<script nonce="${nonce}">(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;var n=d.querySelector('[nonce]');n&&j.setAttribute('nonce',n.nonce||n.getAttribute('nonce'));f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${containerId}');</script>\n<!-- End Google Tag Manager -->\n`;
  const fallback = `\n<!-- Google Tag Manager (noscript) -->\n<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${containerId}" height="0" width="0" style="display:none;visibility:hidden" title="Google Tag Manager"></iframe></noscript>\n<!-- End Google Tag Manager (noscript) -->\n`;
  const pageTracking = measurementId ? `\n<script nonce="${nonce}">${storefrontPageTracking(measurementId)}</script>\n` : "";
  return html.replace(/<head(?:\s[^>]*)?>/i, match => match + pageTracking + script).replace(/<body(?:\s[^>]*)?>/i, match => match + fallback);
}

/** Runtime configuration works with Docker builds without rebuilding Vite for an ID change. */
export async function webFrontend(dist: string, containerId?: string, measurementId?: string) {
  const router = Router();
  if (containerId) {
    const template = await readFile(join(dist, "index.html"), "utf8");
    // Validate early, rather than serving an untracked or malformed page silently.
    renderTagManagerHtml(template, containerId, randomBytes(24).toString("base64"), measurementId);
    router.get(["/", "/index.html"], (_req, res) => {
      res.set("Cache-Control", "no-store");
      res.type("html").send(renderTagManagerHtml(template, containerId, res.locals.gtmNonce, measurementId));
    });
  }
  router.use(express.static(dist));
  return router;
}
