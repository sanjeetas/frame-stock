# AI Design Chat demo

Open `/#ai-design` or the **AI Design Demo** navigation link. This is a deterministic interactive logo sample demo. It does not call an AI service, search the internet, send customer image files to the server, create server chat history, or charge for requests. The interface explicitly states this in English and Hindi.

Try `Create a logo for Meera Cafe`, `हरे की जगह नीला कर दो`, `Name: Bloom Studio`, `Use a leaf symbol`, `Make it a gold badge` and `Tagline: Made with love`. Follow-ups preserve the selected design's other properties. Earlier versions can be selected before another edit; the latest sixteen revisions are retained. Unknown requests display the supported demo controls rather than pretending to generate an image. Logo and brand-kit previews use the same escaped SVG source as the download.

Demo histories use tab-scoped sessionStorage keys separated by signed-in account ID, with separate guest state. They are not a production private multi-user conversation service. Malformed cached data is ignored and disabled browser storage does not prevent use. New chat clears the current account's demo state.

Live AI generation is deliberately not enabled. A future production integration needs a server-side provider connection, authenticated per-user conversation and asset ownership, usage limits, and an approved billing arrangement. No provider key belongs in client code.

Validation: TypeScript, thirty frontend tests, browser checks at 320/390/768/1360 pixels, real name/colour/layout edits, brand-kit preview, unsupported-request disclosure, reload persistence and SVG download. Existing catalogue images, sizes, products and prices are unchanged by this demo.


## Upload design demo

The prominent **Upload design** button accepts PNG, JPEG and WebP files up to 10 MB. File signatures, declared media types and decoded pixel limits are validated. SVG/PDF/HEIC are not accepted. The attachment is a local browser object URL, not a server upload. It is kept in memory, cleared on New chat/reload/account changes, and never written to sessionStorage. Replacing/removing attachments revokes old URLs; asynchronous loads and resize results are discarded after a chat reset.

Users can preview/download the original, use width/height controls, or request `resize to 1200 x 800 px` in chat. A real browser canvas export creates a PNG at those dimensions, fitting the complete source without cropping or distortion and adding transparent padding when needed. Output edges are limited to 4096 pixels. Physical units require a separate print setup and are rejected in the demo. AI recolouring/artwork requests explicitly explain that AI image editing is not connected; they never silently modify an unrelated sample logo.

Validation additionally covers real PNG/JPEG/WebP attachments, SVG and oversized-file rejection, actual downloaded PNG dimensions and padding pixels, file clearing on New chat/reload, no file-bearing network requests, original sample-logo behavior, and responsive layouts at 320/390/768/1280 pixels. Thirty-three frontend tests pass.
