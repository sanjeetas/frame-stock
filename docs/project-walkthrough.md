# PHULO code walkthrough

The project has three main parts:

- `apps/web`: the pages and buttons a customer sees, built with React.
- `apps/api`: the server that checks permissions, saves orders, calls OpenAI and
  verifies payments. Secret API keys belong here in Render environment settings.
- MongoDB: stores accounts, private designs, orders and payment status. Render
  runs the website/server; `design.phulo.in` points to that Render service.

## Follow one design-to-print order

1. `apps/web/src/features/ai-design/LiveAiDesignChat.tsx` handles image upload,
   AI chat and the Print this design button. Only Send to AI starts generation.
2. `PrintDesignDialog.tsx` in the same folder handles product/print choices and
   contact details. Existing artwork goes into an order without a paid AI call.
3. For customised products, `templateArtwork.ts` places the selected private image
   in the existing template. `features/editor/` contains product variations,
   positioning, front/back previews and the artwork approval screen.
4. The approved editor settings return to the order form. A plain print product
   skips this template step. Submit sends the order to `/api/orders`.
5. `apps/api/src/schemas/index.ts` checks that submitted fields have valid shapes.
   `services/order.service.ts` checks product availability, image ownership,
   template approval and options. It saves a pending quote, without charging.
6. `features/admin/Admin.tsx` lists requests and shows their source image, final
   customised preview and print instructions. The admin checks print suitability
   and enters the final price before approving.
7. `features/orders/Account.tsx` shows the customer's order and payment choices.
   The backend verifies Razorpay payment; COD follows its separate delivery rules.

## Common changes

Visible wording is normally in `apps/web/src/features/`. Product choices come
from product records managed through the admin panel. Physical product templates
are under `apps/web/src/features/editor/`. Styles sit beside the relevant feature
or in the shared stylesheet. Order and permission rules belong in the API.

Keep visible website text in English. Do not put secret keys into web code,
commits or screenshots. To verify a code change run `npm run check`, `npm test`
and `npm run build`. Review the result before publishing and confirm the Render
deploy says Live. Feature tests should use local data and fake AI responses;
paid AI tests are separate and use the site's API balance.


## AI inside the product editor

`features/editor/EditorAiTools.tsx` is the AI sidebar. It sends an explicit job,
polls its result, previews the image and asks the user to apply it.
`editorAiArtwork.ts` applies that result to its original side/layer without
changing text or accidentally replacing a later-selected photo.
`StudioEditor.tsx` integrates this with existing positioning, Undo/Redo and the
review screen. The normal product-to-order route stays the same.
