import test from "node:test";
import assert from "node:assert/strict";
import { validateUpload, parseResizeRequest, outputSize, containImage, MAX_UPLOAD_BYTES } from "../src/features/ai-design/uploadedDesign.ts";
test("upload checks real image headers, type and file-size limits", () => {
  const png = new Uint8Array([137,80,78,71,13,10,26,10]);
  assert.equal(validateUpload(png, 100, "image/png"), "image/png");
  assert.equal(validateUpload(new Uint8Array([255,216,255]), 100, "image/jpeg"), "image/jpeg");
  assert.equal(validateUpload(new TextEncoder().encode("RIFFxxxxWEBP"), 100, "image/webp"), "image/webp");
  assert.throws(() => validateUpload(new TextEncoder().encode("<svg onload="), 100, "image/png"));
  assert.throws(() => validateUpload(png, MAX_UPLOAD_BYTES + 1, "image/png"));
  assert.throws(() => validateUpload(png, 0));
  assert.throws(() => validateUpload(png, 100, "image/jpeg"));
});
test("chat resizing uses bounded pixel dimensions and rejects physical-size assumptions", () => {
  assert.deepEqual(parseResizeRequest("resize to 1200 x 800 px"), { width: 1200, height: 800 });
  assert.deepEqual(parseResizeRequest("इसे 600×900 बना दो"), { width: 600, height: 900 });
  assert.equal(parseResizeRequest("make it blue"), null);
  assert.throws(() => parseResizeRequest("4x6 inches"));
  assert.throws(() => parseResizeRequest("90000x90000"));
  assert.throws(() => outputSize(0, 400));
  assert.throws(() => outputSize(400.5, 400));
});
test("resizing contains the complete original without cropping or distortion", () => {
  assert.deepEqual(containImage(1200, 600, 800, 800), { width: 800, height: 400, x: 0, y: 200 });
  assert.deepEqual(containImage(600, 1200, 800, 800), { width: 400, height: 800, x: 200, y: 0 });
});
