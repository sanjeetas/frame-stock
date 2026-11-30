export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_OUTPUT_EDGE = 4096;
export interface UploadedDesign { url: string; name: string; width: number; height: number }
export interface ResizedDesign { url: string; width: number; height: number }
export function validateUpload(bytes: Uint8Array, size: number, type = "") {
  if (!size || size > MAX_UPLOAD_BYTES) throw new Error("Choose an image smaller than 10 MB.");
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b);
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const webp = String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  const actual = png ? "image/png" : jpeg ? "image/jpeg" : webp ? "image/webp" : "";
  if (!actual || (type && type !== "application/octet-stream" && type.replace("image/jpg", "image/jpeg") !== actual)) throw new Error("Please choose a PNG, JPG or WebP image. PDF, SVG and HEIC are not supported in this demo.");
  return actual;
}
export function outputSize(width: number, height: number) {
  if (![width, height].every(n => Number.isInteger(n) && n >= 1 && n <= MAX_OUTPUT_EDGE)) throw new Error("Width and height must be whole pixels between 1 and 4096.");
  return { width, height };
}
export function parseResizeRequest(prompt: string) {
  const found = prompt.match(/\b(\d{1,6})\s*[x×]\s*(\d{1,6})\b/i);
  if (!found) return null;
  if (/\b(?:cm|mm|inch(?:es)?|feet|ft)\b|इंच|फुट|सेमी/i.test(prompt)) throw new Error("This demo resizes in pixels only. Use a request such as ‘resize to 1200 x 800 px’.");
  return outputSize(Number(found[1]), Number(found[2]));
}
export function containImage(sourceWidth: number, sourceHeight: number, width: number, height: number) {
  const scale = Math.min(width / sourceWidth, height / sourceHeight);
  return { width: sourceWidth * scale, height: sourceHeight * scale, x: (width - sourceWidth * scale) / 2, y: (height - sourceHeight * scale) / 2 };
}
const loadImage = (url: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const image = new Image(); image.onload = () => resolve(image); image.onerror = () => reject(new Error("This image could not be opened. Try another PNG, JPG or WebP file.")); image.src = url;
});
export async function openUploadedDesign(file: File): Promise<UploadedDesign> {
  validateUpload(new Uint8Array(await file.slice(0, 12).arrayBuffer()), file.size, file.type);
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth > 16384 || image.naturalHeight > 16384 || image.naturalWidth * image.naturalHeight > 40_000_000) throw new Error("Please use an image up to 40 megapixels and 16,384 pixels per side.");
    return { url, name: file.name, width: image.naturalWidth, height: image.naturalHeight };
  } catch (error) { URL.revokeObjectURL(url); throw error; }
}
export async function resizeUploadedDesign(source: UploadedDesign, width: number, height: number): Promise<ResizedDesign> {
  outputSize(width, height);
  const image = await loadImage(source.url);
  const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Image resizing is not available in this browser.");
  const fit = containImage(image.naturalWidth, image.naturalHeight, width, height);
  context.drawImage(image, fit.x, fit.y, fit.width, fit.height);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("The resized image could not be exported. Try a smaller size.");
  return { url: URL.createObjectURL(blob), width, height };
}
