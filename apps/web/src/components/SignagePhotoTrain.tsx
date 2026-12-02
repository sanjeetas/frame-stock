import { useId, type CSSProperties } from "react";

// These photo windows come from the original signage artwork. Keeping the
// source coordinates preserves PHULO's own photos without moving its lettering.
const photoRows = [
  [
    { box: "977 0 257 195", points: "1007,0 1234,0 1177,195 977,155" },
    { box: "1210 0 280 213", points: "1250,0 1490,0 1426,213 1210,172" },
    { box: "1465 0 135 244", points: "1512,0 1600,0 1600,244 1465,216" },
  ],
  [
    { box: "912 183 263 296", points: "974,183 1175,219 1105,479 912,439" },
    { box: "1149 218 260 288", points: "1212,218 1409,251 1333,506 1149,466" },
    { box: "1378 249 222 282", points: "1443,249 1600,278 1600,531 1378,499" },
  ],
  [
    { box: "838 470 269 280", points: "906,470 1107,507 1043,750 838,750" },
    { box: "1080 511 258 239", points: "1136,511 1338,548 1282,750 1080,750" },
    { box: "1318 551 282 199", points: "1370,551 1600,590 1600,750 1318,750" },
  ],
];

export function SignagePhotoTrain({ source }: { source: string }) {
  const id = useId().replace(/:/g, "");
  return <g className="signage-photo-train" aria-hidden="true">
    <defs>
      <clipPath id={`${id}-panel`}><polygon points="1012,0 1600,0 1600,750 838,750" /></clipPath>
      {photoRows.flatMap((row, rowIndex) => row.map((photo, index) => <clipPath key={`${rowIndex}-${index}`} id={`${id}-photo-${rowIndex}-${index}`}><polygon points={photo.points} /></clipPath>))}
    </defs>
    <polygon points="974,0 1600,0 1600,750 836,750" fill="#002b55" />
    <g clipPath={`url(#${id}-panel)`}>
      <rect x="800" y="0" width="800" height="750" fill="#002b55" />
      {photoRows.map((row, rowIndex) => <g key={rowIndex} className="signage-photo-track banner-animated" data-photo-row={rowIndex} style={{ animationDelay: `${-rowIndex * 2.4}s` } as CSSProperties}>
        {/* Three copies keep the panel filled through the seamless 750px loop. */}
        {[0, 1, 2].flatMap(copy => row.map((photo, index) => <svg
          key={`${copy}-${index}`} x={800 + (copy * row.length + index) * 250} y={10 + rowIndex * 248}
          width="236" height="230" viewBox={photo.box} preserveAspectRatio="xMidYMid slice"
          className="signage-train-photo"
        ><image href={source} width="1600" height="750" clipPath={`url(#${id}-photo-${rowIndex}-${index})`} /></svg>))}
      </g>)}
    </g>
  </g>;
}
