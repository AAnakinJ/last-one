import { writeFileSync } from 'node:fs'
import sharp from 'sharp'

const die = (x, y, s, rot, pips) => `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s / 40})">
<rect x="-17" y="-13" width="40" height="40" rx="9" fill="#08372a"/><rect x="-20" y="-18" width="40" height="40" rx="9" fill="#ddcfae"/><rect x="-20" y="-20" width="40" height="38" rx="9" fill="#fbf5e6"/>
${pips.map(([a, b, r = 4, c = '#1d2320']) => `<circle cx="${a * 10}" cy="${b * 10 - 1}" r="${r}" fill="${c}"/>`).join('')}</g>`
const art = k => `<g transform="translate(256 256) scale(${k}) translate(-256 -256)">
${die(168, 190, 170, -12, [[-1, -1], [1, -1], [-1, 1], [1, 1]])}${die(350, 232, 150, 14, [[-1, -1], [1, 1]])}${die(236, 368, 150, 5, [[0, 0, 7, '#c8202f']])}</g>`
const svg = (bg, k) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${bg}${art(k)}</svg>`
const square = '<rect width="512" height="512" fill="#0f5a43"/>'
const rounded = '<rect width="512" height="512" rx="112" fill="#7a3f22"/><rect x="26" y="26" width="460" height="460" rx="90" fill="#0f5a43"/>'

writeFileSync('public/favicon.svg', svg(rounded, 0.95))
const png = (s, size, name) => sharp(Buffer.from(s)).resize(size).png().toFile(`public/${name}`)
await Promise.all([
  png(svg(rounded, 0.95), 192, 'icon-192.png'),
  png(svg(rounded, 0.95), 512, 'icon-512.png'),
  png(svg(square, 0.78), 512, 'icon-maskable.png'),
  png(svg(square, 0.95), 180, 'apple-touch-icon.png'),
])
