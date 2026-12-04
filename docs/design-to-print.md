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
