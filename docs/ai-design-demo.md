# AI Design Chat demo

Open `/#ai-design` or the **AI Design Demo** navigation link. This is a deterministic interactive logo sample demo. It does not call an AI service, search the internet, upload customer content, create server chat history, or charge for requests. The interface explicitly states this in English and Hindi.

Try `Create a logo for Meera Cafe`, `हरे की जगह नीला कर दो`, `Name: Bloom Studio`, `Use a leaf symbol`, `Make it a gold badge` and `Tagline: Made with love`. Follow-ups preserve the selected design's other properties. Earlier versions can be selected before another edit; the latest sixteen revisions are retained. Unknown requests display the supported demo controls rather than pretending to generate an image. Logo and brand-kit previews use the same escaped SVG source as the download.

Demo histories use tab-scoped sessionStorage keys separated by signed-in account ID, with separate guest state. They are not a production private multi-user conversation service. Malformed cached data is ignored and disabled browser storage does not prevent use. New chat clears the current account's demo state.

Live AI generation is deliberately not enabled. A future production integration needs a server-side provider connection, authenticated per-user conversation and asset ownership, usage limits, and an approved billing arrangement. No provider key belongs in client code.

Validation: TypeScript, thirty frontend tests, browser checks at 320/390/768/1360 pixels, real name/colour/layout edits, brand-kit preview, unsupported-request disclosure, reload persistence and SVG download. Existing catalogue images, sizes, products and prices are unchanged by this demo.
