import test from "node:test";
import assert from "node:assert/strict";
import { applyEditorAiArtwork } from "../src/features/editor/editorAiArtwork.ts";
import { element, type StudioDocument } from "../src/features/editor/studioTypes.ts";
const source = "aaaaaaaaaaaaaaaaaaaaaaaa", result = "bbbbbbbbbbbbbbbbbbbbbbbb";
function document(): StudioDocument {
  return { version: 1, format: "product", width: 1200, height: 1000, template: "photo-message", printArea: { x: 0.2, y: 0.2, width: 0.6, height: 0.6 }, pages: { front: { background: "#ffffff", elements: [element("text", { id: "caption", text: "Keep this text" }), element("image", { id: "photo", uploadId: source, left: 410, top: 350, width: 280, height: 240, angle: 22, scaleX: 0.8, scaleY: 0.9 })] }, back: { background: "#123456", elements: [] } } };
}
test("AI photo replacement preserves layer geometry, text and the opposite side without mutating the original", () => {
  const original = document(); const snapshot = JSON.stringify(original);
  const next = applyEditorAiArtwork(original, { side: "front", elementId: "photo", sourceImageId: source }, result);
  assert.equal(next.pages.front.elements[1]!.uploadId, result);
  const { uploadId: _old, ...before } = original.pages.front.elements[1]!;
  const { uploadId: _new, ...after } = next.pages.front.elements[1]!;
  assert.deepEqual(after, { ...before, productId: undefined });
  assert.deepEqual(next.pages.front.elements[0], original.pages.front.elements[0]); assert.deepEqual(next.pages.back, original.pages.back);
  assert.equal(JSON.stringify(original), snapshot);
});
test("AI results never replace a later selected photo or an image already changed during generation", () => {
  const doc = document(); doc.pages.front.elements[1]!.uploadId = "cccccccccccccccccccccccc";
  assert.throws(() => applyEditorAiArtwork(doc, { side: "front", elementId: "photo", sourceImageId: source }, result), /changed or removed/);
  assert.throws(() => applyEditorAiArtwork(doc, { side: "back", elementId: "photo", sourceImageId: source }, result), /changed or removed/);
});
test("new AI images enter only the chosen side within its product print area and respect the layer limit", () => {
  const original = document(), next = applyEditorAiArtwork(original, { side: "back" }, result);
  assert.deepEqual(next.pages.front, original.pages.front);
  const image = next.pages.back.elements[0]!;
  assert.equal(image.uploadId, result); assert.equal(image.left, 600); assert.equal(image.top, 500);
  assert.ok(image.width <= original.width * original.printArea!.width);
  original.pages.back.elements = Array.from({ length: 40 }, () => element("rect"));
  assert.throws(() => applyEditorAiArtwork(original, { side: "back" }, result), /layer limit/);
});
