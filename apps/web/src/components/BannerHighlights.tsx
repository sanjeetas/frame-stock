import { useId, type CSSProperties } from "react";
import { LetterShine } from "./LetterShine";

export interface BannerPhrase { label: string; x: number; y: number; width: number; height: number }
export const signagePhrases: BannerPhrase[] = [
  { label: "Graphic Designing", x: 605, y: 61, width: 373, height: 52 },
  { label: "Printing", x: 790, y: 117, width: 183, height: 51 },
  { label: "Vinyl / Canvas", x: 676, y: 178, width: 304, height: 49 },
  { label: "Flex / Banner", x: 659, y: 238, width: 285, height: 48 },
  { label: "Laser Cutting", x: 638, y: 297, width: 285, height: 49 },
  { label: "Acrylic & MDF", x: 582, y: 367, width: 324, height: 50 },
  { label: "Branding / Signage", x: 510, y: 429, width: 375, height: 49 },
  { label: "Fabrication", x: 633, y: 489, width: 242, height: 48 },
  { label: "Best", x: 300, y: 528, width: 179, height: 59 },
  { label: "Price", x: 65, y: 602, width: 133, height: 42 },
  { label: "Quality", x: 206, y: 602, width: 204, height: 42 },
  { label: "Designing", x: 427, y: 602, width: 241, height: 42 },
  { label: "Printing", x: 165, y: 652, width: 205, height: 42 },
  { label: "Services", x: 410, y: 652, width: 204, height: 42 },
];
export const printingPhrases: BannerPhrase[] = [
  { label: "Best", x: 315, y: 527, width: 160, height: 60 },
  { label: "Price", x: 116, y: 599, width: 139, height: 44 },
  { label: "Quality", x: 257, y: 599, width: 184, height: 44 },
  { label: "Designing", x: 442, y: 599, width: 234, height: 44 },
  { label: "Printing", x: 179, y: 649, width: 198, height: 43 },
  { label: "Services", x: 416, y: 649, width: 197, height: 43 },
];

// Crop the real printed lettering into independent SVG layers rather than
// replacing the original typography. Flat navy backing prevents ghost copies
// of the original words when the highlighted layer scales or lifts.
export function BannerHighlights({ source, phrases }: { source: string; phrases: BannerPhrase[] }) {
  const id = useId().replace(/:/g, "");
  return <g className="banner-phrase-layers" data-phrase-count={phrases.length} aria-hidden="true" style={{ "--phrase-cycle": `${phrases.length * .95}s` } as CSSProperties}>
    <defs>{phrases.map((phrase, index) => <clipPath key={phrase.label + index} id={`${id}-phrase-${index}`}><rect x={phrase.x} y={phrase.y} width={phrase.width} height={phrase.height} /></clipPath>)}</defs>
    {phrases.map((phrase, index) => <g key={phrase.label + index}>
      <rect x={phrase.x} y={phrase.y} width={phrase.width} height={phrase.height} fill="#002b55" />
      <g className="banner-phrase banner-animated" data-phrase={phrase.label} style={{ transformOrigin: `${phrase.x + phrase.width / 2}px ${phrase.y + phrase.height / 2}px`, animationDelay: `${index * .95}s` }}>
        <image href={source} width="1600" height="750" clipPath={`url(#${id}-phrase-${index})`} />
        <g className="banner-phrase-light banner-animated" style={{ animationDelay: `${index * .95}s` }}><LetterShine source={source} {...phrase} /></g>
      </g>
    </g>)}
  </g>;
}
