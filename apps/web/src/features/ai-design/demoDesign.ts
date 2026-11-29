export const palette = [
  { name: "Forest", value: "#17634b", words: /green|forest|हरा|हरे|हरी/i },
  { name: "Ocean", value: "#2458a6", words: /blue|ocean|नीला|नीले|नीली/i },
  { name: "Violet", value: "#7850a0", words: /purple|violet|बैंगनी/i },
  { name: "Gold", value: "#a87520", words: /gold|golden|सुनहरा|सुनहरे|गोल्ड/i },
  { name: "Coral", value: "#bf5141", words: /red|coral|लाल/i },
  { name: "Ink", value: "#152c39", words: /black|ink|काला|काले|काली/i },
] as const;
export interface DemoDesign {
  name: string;
  tagline: string;
  color: string;
  style: "minimal" | "badge" | "wordmark";
  mark: "leaf" | "coffee" | "spark";
  dark: boolean;
}
export const initialDesign: DemoDesign = { name: "MEERA CAFE", tagline: "GOOD COFFEE. GREAT MOMENTS.", color: "#17634b", style: "minimal", mark: "coffee", dark: false };
export interface Revision { id: number; design: DemoDesign; request: string; reply: string }
export const demoScope = (id?: string) => `phulo.design-demo.v1:${id || "guest"}`;
const clean = (value: string, limit: number) => value.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, limit);
export function applyDemoPrompt(request: string, current: DemoDesign) {
  const prompt = clean(request, 500);
  const next = { ...current };
  const edits: string[] = [];
  const named = prompt.match(/(?:brand(?: name)?|name|नाम)\s*[:=]\s*(.+?)(?:\n|;|$)/i)
    || prompt.match(/(?:logo|branding)\s+for\s+["“']?(.+?)(?:["”']|\s+(?:with|in|using)\s|[,;]|$)/i);
  if (named?.[1]) { next.name = clean(named[1], 48); edits.push("brand name"); }
  const tagline = prompt.match(/(?:tagline|टैगलाइन)\s*[:=]\s*(.+?)(?:;|$)/i);
  if (tagline?.[1]) { next.tagline = clean(tagline[1], 70); edits.push("tagline"); }
  const controls = prompt.replace(/(?:brand(?: name)?|name|नाम|tagline|टैगलाइन)\s*[:=]\s*[^;\n]+/gi, "");
  const hex = controls.match(/#[a-f\d]{6}\b/i)?.[0];
  const colorPrompt = controls.replace(/(?:dark|black|light|white|डार्क|काला|लाइट|सफेद)\s+(?:background|बैकग्राउंड)/gi, "");
  const color = palette.flatMap(item => [...colorPrompt.matchAll(new RegExp(item.words.source, "gi"))].map(match => ({ item, index: match.index! }))).sort((a, b) => b.index - a.index)[0]?.item;
  if (hex || color) { next.color = hex || color!.value; edits.push("colour"); }
  if (/minimal|simple|मिनिमल|सिंपल/i.test(controls)) { next.style = "minimal"; edits.push("minimal layout"); }
  if (/badge|stamp|बैज/i.test(controls)) { next.style = "badge"; edits.push("badge layout"); }
  if (/wordmark|text.only|वर्डमार्क/i.test(controls)) { next.style = "wordmark"; edits.push("wordmark layout"); }
  if (/leaf|leaves|पत्ती|पत्ते/i.test(controls)) { next.mark = "leaf"; edits.push("leaf symbol"); }
  if (/coffee|cafe|café|कॉफी|कैफे/i.test(controls) && !named) { next.mark = "coffee"; edits.push("coffee symbol"); }
  if (/spark|star|तारा/i.test(controls)) { next.mark = "spark"; edits.push("spark symbol"); }
  if (/dark background|black background|डार्क बैकग्राउंड|काला बैकग्राउंड/i.test(controls)) { next.dark = true; edits.push("dark background"); }
  if (/light background|white background|लाइट बैकग्राउंड|सफेद बैकग्राउंड/i.test(controls)) { next.dark = false; edits.push("light background"); }
  if (/remove tagline|no tagline|टैगलाइन हट/i.test(prompt)) { next.tagline = ""; edits.push("tagline removed"); }
  const generate = /create|generate|make|logo|branding|बना|लोगो|ब्रांडिंग/i.test(prompt);
  return {
    design: next,
    supported: edits.length > 0 || generate,
    reply: edits.length ? `Sample updated: ${[...new Set(edits)].join(", ")}. The other settings stay with your design.`
      : generate ? "Here is an editable sample logo. Try a different colour, a badge layout, or change the name with ‘Name: your brand’."
      : "This demo supports logo names, taglines, colours, leaf/coffee/spark symbols and minimal/badge/wordmark layouts. Try ‘make it blue’ or ‘Name: Bloom Studio’. Open-ended AI design generation will need the live AI connection.",
  };
}
const xml = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);
export function designSvg(design: DemoDesign) {
  const color = /^#[a-f\d]{6}$/i.test(design.color) ? design.color : initialDesign.color;
  const ink = design.dark ? "#ffffff" : "#173029";
  const bg = design.dark ? "#172720" : "#fbfaf6";
  const symbol = design.mark === "leaf"
    ? '<path d="M-5 32C-68 7-43-63 35-58C62 10 25 48-5 32Z" fill="currentColor"/><path d="M-18 42L24-39" stroke="'+bg+'" stroke-width="5" stroke-linecap="round"/>'
    : design.mark === "coffee"
    ? '<path d="M-48-13H29V17A28 28 0 0 1 1 45H-20A28 28 0 0 1-48 17Z" fill="none" stroke="currentColor" stroke-width="7"/><path d="M29-7H41A17 17 0 0 1 41 27H29M-59 57H49M-20-33C-39-55 0-54-16-77M9-33C-10-55 29-54 13-77" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round"/>'
    : '<path d="M0-72 21-21 72 0 21 21 0 72-21 21-72 0-21-21Z" fill="currentColor"/><circle cx="64" cy="-58" r="8" fill="currentColor"/>';
  const badge = design.style === "badge";
  const nameSize = Math.min(badge ? 38 : design.style === "wordmark" ? 58 : 46, (badge ? 260 : 600) / Math.max(design.name.length * .63, 1));
  const taglineSize = badge ? Math.min(10, 210 / Math.max(design.tagline.length * .6, 1)) : 12;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600"><rect width="800" height="600" fill="${bg}"/>${design.style === "badge" ? `<circle cx="400" cy="272" r="191" fill="none" stroke="${color}" stroke-width="2"/><circle cx="400" cy="272" r="177" fill="none" stroke="${color}" stroke-width="1" opacity=".35"/>` : ""}${design.style !== "wordmark" ? `<g transform="translate(400 234)" color="${color}">${symbol}</g>` : `<path d="M350 225H450" stroke="${color}" stroke-width="5" stroke-linecap="round"/>`}<text x="400" y="${design.style === "wordmark" ? 312 : 366}" text-anchor="middle" font-family="Georgia,serif" font-size="${nameSize}" font-weight="${design.style === "wordmark" ? 700 : 400}" letter-spacing="${badge ? 2 : 3}" fill="${ink}">${xml(design.name)}</text><text x="400" y="${design.style === "wordmark" ? 355 : 405}" text-anchor="middle" font-family="Arial,sans-serif" font-size="${taglineSize}" letter-spacing="${badge ? 1 : 2}" fill="${design.dark ? "#c5d6cf" : "#60716a"}">${xml(design.tagline)}</text></svg>`;
}
export function readRevisions(raw: string | null): Revision[] {
  try {
    const rows: unknown = JSON.parse(raw || "null");
    if (!Array.isArray(rows) || rows.length > 16) return [];
    return rows.filter((r): r is Revision => !!r && typeof r === "object" && typeof r.id === "number" && typeof r.request === "string" && r.request.length <= 500 && typeof r.reply === "string" && r.reply.length <= 600 && !!r.design && typeof r.design.name === "string" && r.design.name.length <= 48 && typeof r.design.tagline === "string" && r.design.tagline.length <= 70 && /^#[a-f\d]{6}$/i.test(r.design.color) && ["minimal", "badge", "wordmark"].includes(r.design.style) && ["leaf", "coffee", "spark"].includes(r.design.mark) && typeof r.design.dark === "boolean");
  } catch { return []; }
}
