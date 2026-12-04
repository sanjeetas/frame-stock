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

/** A geometric fit is local; it must never create an AI job. */
export function fitEditorPhoto(document: StudioDocument, target: EditorAiTarget): StudioDocument {
  const next = structuredClone(document);
  const image = next.pages[target.side].elements.find(item => item.id === target.elementId && item.type === "image");
  if (!image || image.uploadId !== target.sourceImageId) throw Error("Select your uploaded photo before fitting it.");
  const area = next.printArea || { x: 0, y: 0, width: 1, height: 1 };
  Object.assign(image, { left: (area.x + area.width / 2) * next.width, top: (area.y + area.height / 2) * next.height, width: area.width * next.width, height: area.height * next.height, scaleX: 1, scaleY: 1, angle: 0, crop: undefined });
  return next;
}
export function editorImageInstruction(action: "custom" | "remove-object" | "change-text", details: string): string {
  const request = details.trim().slice(0, 1800);
  if (action === "remove-object") return `Remove only this described object or element from the image: ${request}. Reconstruct the area naturally and preserve everything else, including existing lettering.`;
  if (action === "change-text") return `Edit the lettering in this image according to this instruction: ${request}. Preserve its layout, style and all unrelated image elements.`;
  return request;
}
