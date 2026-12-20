// Frostbound icon set, drawn in code: a candle-gold lantern inside a snow globe on a berry-red base, deep indigo night.
// Usage: node tools/gen-icons.mjs   (needs front-end/node_modules/sharp; writes app/icon.svg, app/apple-icon.png, app/favicon.ico, public/icons/*)
import { createRequire } from "node:module"
import { writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import path from "node:path"
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../front-end")
const sharp = createRequire(root + "/package.json")("sharp")
const out = (p) => path.join(root, p)

/** kind: "any" = rounded tile (transparent corners); "full" = full-bleed square (maskable / apple, OS crops it). All art sits inside the central 80%. */
const art = (kind, simple = false) => {
  const bg = kind === "any" ? `<rect width="512" height="512" rx="112" fill="url(#bg)"/>` : `<rect width="512" height="512" fill="url(#bg)"/>`
  const snow = simple ? "" : [[176,150,5],[330,132,4],[214,112,3.5],[300,176,3],[152,214,4],[362,200,3.5],[250,138,3],[196,264,3],[320,262,4]]
    .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" opacity=".85"/>`).join("")
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1c2a5e"/><stop offset="1" stop-color="#070d1f"/></linearGradient>
<radialGradient id="glass" cx=".5" cy=".42" r=".6"><stop offset="0" stop-color="#2d4486"/><stop offset="1" stop-color="#101a40"/></radialGradient>
<radialGradient id="glow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffd777" stop-opacity=".95"/><stop offset=".45" stop-color="#ffb43c" stop-opacity=".35"/><stop offset="1" stop-color="#ffb43c" stop-opacity="0"/></radialGradient>
<linearGradient id="flame" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3c4"/><stop offset="1" stop-color="#ffc04a"/></linearGradient>
<clipPath id="g"><circle cx="256" cy="226" r="144"/></clipPath>
</defs>
${bg}
<circle cx="256" cy="226" r="144" fill="url(#glass)"/>
<g clip-path="url(#g)">
<circle cx="256" cy="236" r="130" fill="url(#glow)"/>
${snow}
<ellipse cx="256" cy="372" rx="170" ry="48" fill="#e9f1ff"/>
<ellipse cx="226" cy="360" rx="90" ry="20" fill="#fff"/>
<!-- lantern -->
<path d="M226 168a30 30 0 0 1 60 0" fill="none" stroke="#e8a93a" stroke-width="7" stroke-linecap="round"/>
<path d="M216 184h80l-8-16h-64z" fill="#7a4b1c"/>
<rect x="222" y="184" width="68" height="92" rx="10" fill="#ffcf5e" stroke="#7a4b1c" stroke-width="8"/>
<rect x="234" y="196" width="44" height="68" rx="8" fill="url(#flame)"/>
<path d="M256 206c11 14 14 22 14 30a14 14 0 0 1-28 0c0-8 3-16 14-30z" fill="#ff9a2e"/>
<path d="M256 226c5 7 7 11 7 15a7 7 0 0 1-14 0c0-4 2-8 7-15z" fill="#fff6d6"/>
<path d="M216 276h80l-6 14h-68z" fill="#7a4b1c"/>
</g>
<circle cx="256" cy="226" r="144" fill="none" stroke="#cfe0ff" stroke-width="7" opacity=".9"/>
<path d="M164 176a104 104 0 0 1 64-62" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" opacity=".55"/>
<path d="M130 352h252l22 56a10 10 0 0 1-9 14H117a10 10 0 0 1-9-14z" fill="#b3202f"/>
<rect x="124" y="346" width="264" height="16" rx="8" fill="#e8a93a"/>
<path d="M130 376h252" stroke="#8a1522" stroke-width="4" opacity=".6"/>
</svg>`
}

const png = (svg, size) => sharp(Buffer.from(svg), { density: 384 }).resize(size, size).png({ compressionLevel: 9 }).toBuffer()
const anySvg = art("any"), fullSvg = art("full")
writeFileSync(out("app/icon.svg"), anySvg)
const files = {
  "public/icons/icon-192.png": await png(anySvg, 192),
  "public/icons/icon-512.png": await png(anySvg, 512),
  "public/icons/icon-512-maskable.png": await png(fullSvg, 512),
  "app/apple-icon.png": await png(fullSvg, 180),
  "public/icons/favicon-32.png": await png(art("any", true), 32),
  "public/icons/favicon-16.png": await png(art("any", true), 16),
}
for (const [p, b] of Object.entries(files)) { writeFileSync(out(p), b); console.log(p, b.length) }
// favicon.ico with embedded PNGs (16, 32, 48)
const imgs = [[16, files["public/icons/favicon-16.png"]], [32, files["public/icons/favicon-32.png"]], [48, await png(art("any", true), 48)]]
const head = Buffer.alloc(6); head.writeUInt16LE(1, 2); head.writeUInt16LE(imgs.length, 4)
let off = 6 + 16 * imgs.length
const dir = imgs.map(([s, b]) => { const e = Buffer.alloc(16); e[0] = s; e[1] = s; e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6); e.writeUInt32LE(b.length, 8); e.writeUInt32LE(off, 12); off += b.length; return e })
const ico = Buffer.concat([head, ...dir, ...imgs.map(([, b]) => b)])
writeFileSync(out("app/favicon.ico"), ico); console.log("app/favicon.ico", ico.length)
