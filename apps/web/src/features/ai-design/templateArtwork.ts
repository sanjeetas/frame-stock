import type { DesignSettings } from "../../types/index.ts";
import { element } from "../editor/studioTypes.ts";

/** Place the selected private image in an existing template's photo/logo slot. */
export function attachTemplateArtwork(settings: DesignSettings, imageId: string): DesignSettings {
  if (!settings.studio) throw Error("This product has no customisation template.");
  const result = structuredClone(settings), scene = result.studio!;
  const side = result.productOptions?.sides === "Back only" ? "back" : "front";
  const page = scene.pages[side];
  const slot = page.elements.find(item => item.type === "image" || /photo-placeholder|logo-placeholder/.test(item.id));
  if (slot) {
    const label = slot.id.replace("placeholder", "label");
    page.elements = page.elements.filter(item => item.id !== label && !(slot.id === "logo-placeholder" && item.id === "logo-label"));
    const index = page.elements.findIndex(item => item.id === slot.id);
    page.elements[index] = element("image", { ...slot, type: "image", uploadId: imageId, productId: undefined, crop: undefined, locked: false });
  } else {
    if (page.elements.length >= 40) throw Error("This template is full. Choose a photo template with an image space.");
    const area = scene.printArea || { x: 0, y: 0, width: 1, height: 1 };
    page.elements.push(element("image", { id: "print-order-artwork", uploadId: imageId, left: (area.x + area.width / 2) * scene.width, top: (area.y + area.height / 2) * scene.height, width: area.width * scene.width * 0.75, height: area.height * scene.height * 0.6 }));
  }
  result.hasUploadedImage = true;
  result.artworkApproved = false;
  return result;
}
