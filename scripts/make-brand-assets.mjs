// Renders the PNG icons and the share image from SVG. Run by hand when the
// brand changes (needs a CJK font on the machine); the PNGs are committed so
// the regular build does not depend on fonts or on sharp.
import sharp from 'sharp';
const mark=(size,radius)=>`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 48 48"><rect width="48" height="48" rx="${radius}" fill="#a7f46c"/><path d="m19 13 17 11-17 11z" fill="#142010"/></svg>`;
// Maskable icons are cropped to a circle or squircle by the launcher: full-bleed background, smaller mark.
const maskable=size=>`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 48 48"><rect width="48" height="48" fill="#a7f46c"/><path d="m20 15.5 13 8.5-13 8.5z" fill="#142010"/></svg>`;
const font='Microsoft YaHei, PingFang SC, Noto Sans CJK SC, sans-serif';
const og=`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<defs><radialGradient id="g" cx="78%" cy="18%" r="75%"><stop offset="0" stop-color="#26381b"/><stop offset="1" stop-color="#0e0f13"/></radialGradient></defs>
<rect width="1200" height="630" fill="url(#g)"/>
<rect x="90" y="150" width="132" height="132" rx="36" fill="#a7f46c"/><path d="m142 186 47 30-47 30z" transform="translate(0 0) scale(1) translate(0 0)" fill="#142010"/>
<text x="262" y="262" font-family="${font}" font-size="128" font-weight="700" fill="#f2f3f5" letter-spacing="8">映流</text>
<text x="92" y="400" font-family="${font}" font-size="60" font-weight="700" fill="#a7f46c">热门短剧 · 免费在线观看</text>
<text x="92" y="476" font-family="${font}" font-size="34" fill="#b4bac6">打开即看 · 全集连播 · 手机电脑都流畅</text>
</svg>`;
const png=(svg,file)=>sharp(Buffer.from(svg)).png({compressionLevel:9,palette:true}).toFile(file);
await png(maskable(192),'public/icon-192.png');
await png(maskable(512),'public/icon-512.png');
await png(maskable(180),'public/apple-touch-icon.png');
await sharp(Buffer.from(og)).png({compressionLevel:9}).toFile('public/og.png');
console.log('brand assets written to public/');
