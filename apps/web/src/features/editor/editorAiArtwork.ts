import { element, type StudioDocument, type StudioSide } from "./studioTypes.ts";
export interface EditorAiTarget { side: StudioSide; elementId?: string; sourceImageId?: string }
/** Apply to the original layer, never whichever layer happens to be selected later. */
export function applyEditorAiArtwork(document: StudioDocument, target: EditorAiTarget, imageId: string): StudioDocument {
  const next = structuredClone(document), page = next.pages[target.side];
  if (target.elementId) {
    const index = page.elements.findIndex(item => item.id === target.elementId);
    const current = page.elements[index];
    if (!current || current.type !== "image" || current.uploadId !== target.sourceImageId) throw Error("The original photo was changed or removed. Restore it before applying this result, or use the saved image from AI Studio.");
    page.elements[index] = { ...current, uploadId: imageId, productId: undefined };
  } else {
    if (page.elements.length >= 40) throw Error("This side has reached its layer limit. Remove a layer before inserting this image.");
    const area = next.printArea || { x: 0, y: 0, width: 1, height: 1 };
    page.elements.push(element("image", { id: crypto.randomUUID(), uploadId: imageId, left: (area.x + area.width / 2) * next.width, top: (area.y + area.height / 2) * next.height, width: area.width * next.width * 0.7, height: area.height * next.height * 0.7 }));
  }
  return next;
}
