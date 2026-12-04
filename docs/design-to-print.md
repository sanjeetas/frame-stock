# Design to print order

Design Studio (`/#ai-design`) has **Print this design** below the selected artwork.
It works with an AI result, a selected previous revision, or a customer upload.
Uploading directly for print stores the image privately without image generation.
Opening this form, selecting products, submitting an order and viewing artwork do
not call OpenAI. AI generation and creative edits continue to use API credits.

The customer chooses a physical product category and product, its configured
options, requested material, print size with units, printing method and quantity.
For a customised product, **Choose template & customise** opens the existing
product variation gallery (or magnet gallery). The selected private image is
placed in that template's photo/logo slot; where there is no slot it is added
inside the print area. The existing Studio editor supports placement and size
changes. **Next → Use this artwork** returns to the print form with approved
settings; entered contact details and quantity remain in place. Changing the
selected product or options invalidates approval and requires another preview.
Non-customised physical products skip the template and submit the source artwork
directly as a print request. Neither path calls OpenAI during template editing.
They enter contact/delivery details, review the selected artwork and submit the
request. “Ask PHULO” is acceptable for material or method; actual availability is
confirmed by PHULO. The submitted image ID is fixed to the selected revision.
The server verifies image ownership, published product availability, physical
product type, configured options and delivery address. Custom print requests are
always quotes, even where the catalogue product has a fixed price. Customised
products also require their approved Studio document, matching product ID and
matching configured options; the print attachment does not bypass template approval. No payment is
collected on submission. Existing editor-based orders retain their proof checks.

Admin → Orders shows the submitted image, approved front/back product preview
when applicable, and printing instructions. Admin preview image requests are
scoped to images actually referenced by that order item. Only admins
can use the order-scoped artwork endpoint; it resolves the image through the
order owner's private image. Check resolution, colour/text details, physical
size, material and print method with the customer before production. An AI image
is not automatically a print-ready proof; physical size requests do not create
additional image resolution. Enter the agreed final amount including tax and
delivery, then Approve order. Payment/COD and dispatch rules remain unchanged.
The customer can see the order and attachment in My account.

An ambiguous order submission tells the customer to check My account before
retrying. The form blocks repeat submission while pending or after success.
Tests use local/fake data; do not generate paid images or create fake live orders
for routine feature validation.

## AI tools inside the product editor

Customers can choose **Open editor with AI** from a customised product's template
screen. It opens an existing photo/upload template directly in the editor's AI
tools tab, without visiting the separate AI Studio page. Regular template choice
is still available. In any editor, AI tools also appear in the left tool rail;
a selected private image has an AI-edit shortcut in the header.

**Edit photo** works on the selected uploaded image (or the only private photo on
the current side). Remove background prepares a transparent-PNG request; Replace
background prepares an edit prompt. Neither shortcut sends a paid request.
**Generate preview · uses credits** is the explicit paid action. **Create image**
works without an input photo. Existing server quotas, private image checks,
idempotency, timeout handling and rejected-request allowance recovery apply.

The result is shown before use. **Use in this design** replaces the original
image layer, preserving its placement, crop, rotation and the other text/layers;
newly generated images are inserted inside the original side's print area. If
the original image was removed or replaced meanwhile, application is refused
rather than overwriting an unrelated photo. Undo/Redo restore editor history.
All photo processing happens on the site's OpenAI account; no key goes to the
browser. PNG uploads and result storage retain alpha transparency.

Preview/Next are disabled during a running request. Ambiguous submission/polling
errors require a read-only status check, never an automatic paid retry. Results
are also saved in the account's existing AI Studio history. Closing the editor
can leave server work running, so customers should check saved requests before
starting another job. Plain canvas colour, move/resize and template tools remain
local and do not call OpenAI. AI Studio remains as a separate optional entry for
saved chats and image-first workflows; navigation no longer labels it a demo.

Public flow reference: VistaPrint's help describes selecting an uploaded image
in its editor and using a contextual Remove Background action:
https://www.vistaprint.com/customer-care/help-center/360059952452/
OpenAI transparency reference:
https://developers.openai.com/api/docs/guides/image-generation

## Compact editor panel

The mobile AI editor uses a bottom panel with the product canvas above it and a
persistent edit box. Quick actions are Fit to print area, Remove background,
Remove an object, Expand image and Change text. The Next button remains visible
in the mobile header; Back to design tools restores the full manual tool rail.

Fit is local geometry: it centres the complete photo inside the print area,
clears its crop, and resets rotation/scaling without any AI request. Undo restores
its former placement. Change text opens manual text tools when a native text
layer is selected (or no private image is selected); text inside a raster photo
uses an explicit AI edit instruction instead. Object removal requires the user
to describe the object; selecting a shortcut never sends a paid request.
Expansion asks the image model to extend the surroundings within its supported
output canvas; it is not unlimited pixel enlargement or a print-resolution
promise. All AI output must still be reviewed before applying and ordering.
