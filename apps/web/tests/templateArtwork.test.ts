import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { attachTemplateArtwork } from "../src/features/ai-design/templateArtwork.ts";
import { productVariation, variationsForProduct } from "../src/features/editor/productVariationTemplates.ts";
import { createProductSettings } from "../src/features/editor/studioTemplates.ts";
import { applyMagnetLayout } from "../src/features/editor/magnetTemplate.ts";
import { settings as schema } from "../../api/src/schemas/index.ts";
const catalog = JSON.parse(await readFile(new URL("../../../public/custom-products.json", import.meta.url), "utf8"));
const imageId = "123456789012345678901234";
test("private print artwork enters existing templates for every custom product family", () => {
  const families = new Set();
  for (const row of catalog.products) {
    const product = { ...row, id: "012345678901234567890123" };
    const options = Object.fromEntries(row.customisation.options.map((field: any) => [field.key, field.values[0]]));
    let settings;
    if (row.customisation.family === "Magnets" && row.title !== "Magnet Calendars") {
      const base = createProductSettings(product, options);
      settings = { ...base, studio: applyMagnetLayout(base.studio!, "full-photo") };
    } else settings = productVariation(product, options, variationsForProduct(product)[0]!.id);
    const original = JSON.stringify(settings);
    const attached = attachTemplateArtwork(settings, imageId);
    const parsed = schema.parse(attached);
    assert.equal(parsed.baseProductId, product.id);
    assert.equal(parsed.artworkApproved, false);
    assert.equal(parsed.hasUploadedImage, true);
    const side = options.sides === "Back only" ? "back" : "front";
    assert.ok(parsed.studio!.pages[side].elements.some(item => item.uploadId === imageId), row.title);
    assert.equal(JSON.stringify(settings), original);
    assert.deepEqual(parsed.studio!.printArea, settings.studio!.printArea);
    assert.equal(parsed.studio!.mockupImage, settings.studio!.mockupImage);
    families.add(row.customisation.family);
  }
  assert.equal(families.size, 18);
});
test("artwork replaces the template image slot without reusing its crop or changing its placement", () => {
  const row = catalog.products.find((p: any) => p.title === "Personalised Mugs");
  const base = productVariation({ ...row, id: "012345678901234567890123" }, {}, "photo-message");
  const slot = base.studio!.pages.front.elements.find(e => /photo-placeholder/.test(e.id))!;
  Object.assign(slot, { type: "image", uploadId: "aaaaaaaaaaaaaaaaaaaaaaaa", crop: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 } });
  const next = attachTemplateArtwork(base, imageId);
  const image = next.studio!.pages.front.elements.find(e => e.id === slot.id)!;
  assert.equal(image.uploadId, imageId); assert.equal(image.crop, undefined);
  for (const key of ["left", "top", "width", "height", "scaleX", "scaleY", "angle"] as const) assert.equal(image[key], slot[key]);
});
