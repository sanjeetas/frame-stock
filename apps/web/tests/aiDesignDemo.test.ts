import test from "node:test";
import assert from "node:assert/strict";
import { applyDemoPrompt, initialDesign, designSvg, demoScope, readRevisions } from "../src/features/ai-design/demoDesign.ts";

test("logo follow-up edits retain the selected brand and unrelated settings", () => {
  const created = applyDemoPrompt("Create a logo for Bloom Studio with a green leaf symbol", initialDesign);
  assert.equal(created.design.name, "Bloom Studio");
  assert.equal(created.design.mark, "leaf");
  const edited = applyDemoPrompt("हरे की जगह नीला कर दो", created.design);
  assert.equal(edited.design.color, "#2458a6");
  assert.equal(edited.design.name, "Bloom Studio");
  assert.equal(edited.design.mark, "leaf");
  const renamed = applyDemoPrompt("Name: Blue Leaf Studio", edited.design);
  assert.equal(renamed.design.color, edited.design.color);
  assert.equal(renamed.design.mark, edited.design.mark);
  const tagged = applyDemoPrompt("Tagline: Golden coffee for everyone", edited.design);
  assert.equal(tagged.design.color, edited.design.color);
  assert.equal(tagged.design.mark, edited.design.mark);
  const badge = applyDemoPrompt("Make it a gold badge", edited.design);
  assert.equal(badge.design.style, "badge");
  assert.equal(badge.design.color, "#a87520");
  assert.equal(badge.design.name, "Bloom Studio");
});
test("names, taglines, styles and unsupported requests have explicit demo behavior", () => {
  assert.equal(applyDemoPrompt("Name: PHULO", initialDesign).design.name, "PHULO");
  assert.equal(applyDemoPrompt("Tagline: Made with love", initialDesign).design.tagline, "Made with love");
  assert.equal(applyDemoPrompt("Remove tagline", initialDesign).design.tagline, "");
  assert.equal(applyDemoPrompt("wordmark", initialDesign).design.style, "wordmark");
  const unsupported = applyDemoPrompt("draw a detailed photograph of an astronaut", initialDesign);
  assert.equal(unsupported.supported, false);
  assert.deepEqual(unsupported.design, initialDesign);
  assert.match(unsupported.reply, /live AI connection/);
});
test("sample SVG escapes user content and rejects non-colour interpolation", () => {
  const svg = designSvg({ ...initialDesign, name: '<script>alert("x")</script>', tagline: '<image href="https://invalid"/>', color: 'red" onload="alert(1)' });
  assert.ok(!svg.includes("<script>"));
  assert.ok(!svg.includes("<image"));
  assert.ok(!svg.includes('onload='));
  assert.ok(svg.includes("&lt;script&gt;"));
  assert.ok(svg.includes(initialDesign.color));
});
test("demo sessions are account-scoped and reject malformed cached designs", () => {
  assert.notEqual(demoScope("alice"), demoScope("bob"));
  assert.notEqual(demoScope(), demoScope("alice"));
  assert.deepEqual(readRevisions("not json"), []);
  assert.deepEqual(readRevisions('[{"id":1,"design":{}}]'), []);
  const revisions = [{ id: 1, design: initialDesign, request: "Make a logo", reply: "Sample ready" }];
  assert.deepEqual(readRevisions(JSON.stringify(revisions)), revisions);
  assert.deepEqual(readRevisions(JSON.stringify([{ ...revisions[0], design: { ...initialDesign, color: "bad" } }])), []);
});
