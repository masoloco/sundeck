// Small drawing kit: safe HTML templates, icons and the pieces several screens share.
class Safe { constructor(text) { this.text = text; } toString() { return this.text; } }
const escape = (value) => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const print = (value) => value == null || value === false ? "" : Array.isArray(value) ? value.map(print).join("") : value instanceof Safe ? value.text : escape(value);
// Everything placed in a template is escaped unless it came from html`` itself, so song names are never markup.
export const html = (parts, ...values) => new Safe(parts.reduce((out, part, i) => out + print(values[i - 1]) + part));

const PATHS = {
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>',
  panel: '<path d="M5 4v6M5 14v6M12 4v2M12 10v10M19 4v9M19 17v3"/><circle cx="5" cy="12" r="2"/><circle cx="12" cy="8" r="2"/><circle cx="19" cy="15" r="2"/>',
  phone: '<rect x="7" y="3" width="10" height="18" rx="2.2"/><path d="M11 18h2"/>',
  speaker: '<rect x="6" y="3" width="12" height="18" rx="2.5"/><circle cx="12" cy="14.2" r="3"/><path d="M12 7.2v.1"/>',
  computer: '<rect x="5" y="5" width="14" height="10" rx="1.5"/><path d="M3 19h18"/>',
  tv: '<rect x="3" y="5" width="18" height="12" rx="1.5"/><path d="M8 20h8"/>',
  drift: '<path d="M3 7h3.5c2 0 3.2.9 4.3 2.6l2.4 3.8c1.1 1.7 2.3 2.6 4.3 2.6H21M3 17h3.5c1.4 0 2.4-.5 3.3-1.4M14.2 8.4c.9-.9 1.9-1.4 3.3-1.4H21M18.5 4.5L21 7l-2.5 2.5M18.5 14.5L21 17l-2.5 2.5"/>',
  repeat: '<path d="M17 3.5l3 3-3 3M4 11.500v-1a4 4 0 0 1 4-4h12M7 20.500l-3-3 3-3M20 12.500v1a4 4 0 0 1-4 4H4"/>',
  heart: '<path d="M12 20.300s-7.500-4.600-7.500-10.100A4.200 4.200 0 0 1 12 7.600a4.200 4.200 0 0 1 7.500 2.600c0 5.500-7.500 10.100-7.500 10.100z"/>',
  moon: '<path d="M19.500 14.200A8 8 0 0 1 9.800 4.500a8 8 0 1 0 9.700 9.700z"/>',
  shelf: '<path d="M5 4v16M9.500 4v16M14 6.500l4.500 13M3 20.500h18"/>',
  reels: '<circle cx="7.500" cy="11" r="3.500"/><circle cx="16.500" cy="11" r="3.500"/><path d="M4 18.500h16"/>',
  down: '<path d="M6 9.500l6 6 6-6"/>', up: '<path d="M6 14.500l6-6 6 6"/>', back: '<path d="M14.500 6l-6 6 6 6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>', stack: '<path d="M4 7h11M4 12h8M4 17h8M18 12v7M14.500 15.500h7"/>',
  out: '<path d="M13 5h6v6M19 5l-8.500 8.500M10 6.500H6.500A1.500 1.500 0 0 0 5 8v9.500A1.500 1.500 0 0 0 6.500 19H16a1.500 1.500 0 0 0 1.500-1.500V14"/>',
  pin: '<path d="M9 4h6l-1 6 3 3H7l3-3-1-6zM12 13v7"/>', plug: '<path d="M9 4v5M15 4v5M7 9h10v3a5 5 0 0 1-10 0V9zM12 17v4"/>',
  more: '<g fill="currentColor"><circle cx="5.500" cy="12" r="1.200"/><circle cx="12" cy="12" r="1.200"/><circle cx="18.500" cy="12" r="1.200"/></g>',
  play: '<path fill="currentColor" stroke="none" d="M8 5.200v13.600a.8.8 0 0 0 1.200.7l11-6.800a.8.8 0 0 0 0-1.400l-11-6.800A.8.8 0 0 0 8 5.200z"/>',
  pause: '<g fill="currentColor" stroke="none"><rect x="6" y="5" width="4.200" height="14" rx="1"/><rect x="13.800" y="5" width="4.200" height="14" rx="1"/></g>',
  next: '<path d="M6 5.500v13l10-6.500z" fill="currentColor"/><path d="M18.500 5.500v13"/>',
  previous: '<path d="M18 5.500v13L8 12z" fill="currentColor"/><path d="M5.500 5.500v13"/>',
};
export const icon = (name, size = 22) => new Safe(`<svg class="i" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name]}</svg>`);

export const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
export const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

export const BLANK = new Safe('<svg class="blank" viewBox="0 0 100 100" aria-hidden="true"><g fill="none" stroke="currentColor"><circle cx="50" cy="52" r="30" stroke-width="1.200"/><g stroke-width=".700" stroke-dasharray=".7 2.200"><circle cx="50" cy="52" r="8"/><circle cx="50" cy="52" r="15"/><circle cx="50" cy="52" r="22"/><circle cx="50" cy="52" r="37"/><circle cx="50" cy="52" r="44"/></g></g><circle cx="50" cy="52" r="2.400" fill="currentColor"/></svg>');
export const cover = (item, large) => {
  const url = large ? item?.art?.large : item?.art?.small || item?.art?.large;
  return html`<span class="cover ${item?.kind === "artist" ? "round" : ""}">${BLANK}${url && html`<img src="${url}" alt="" ${large ? "" : "loading=lazy"}>`}</span>`;
};

// The tuner scale. Positions are percentages, so it fits any width without measuring.
const INSET = 3.6, SPAN = 100 - INSET * 2;
export const along = (part) => INSET + SPAN * Math.min(1, Math.max(0, part || 0));
export function timeScale(duration) {
  const minutes = Math.max(duration, 1) / 60000;
  const step = [1, 2, 5, 10, 20, 30, 60].find((n) => minutes / n <= 8) || 120;
  let out = "";
  for (let i = 0; (i / 6) * step <= minutes; i++) {
    const x = along(((i / 6) * step) / minutes).toFixed(2);
    out += `<line x1="${x}%" x2="${x}%" y1="8" y2="${i % 6 === 0 ? 32 : i % 3 === 0 ? 23 : 17}"/>`;
    if (i % 6 === 0) out += `<text x="${x}%" y="52">${(i / 6) * step}</text>`;
  }
  return new Safe(`<svg class="ticks" aria-hidden="true">${out}</svg>`);
}
export function letterScale(tall = 32) { // tall: length of the longest line
  let out = "";
  for (let i = 0; i <= 75; i++) { const x = along(i / 75).toFixed(2); out += `<line x1="${x}%" x2="${x}%" y1="10" y2="${i % 15 === 0 ? tall : i % 3 === 0 ? tall * 0.76 : tall * 0.58}"/>`; }
  "AFKPUZ".split("").forEach((letter, i) => { out += `<text x="${along(i / 5).toFixed(2)}%" y="59">${letter}</text>`; });
  return new Safe(`<svg class="ticks" aria-hidden="true">${out}</svg>`);
}
export const letterAt = (text) => { const c = (text || "").normalize("NFD").replace(/^(the|a) /i, "").trim().toUpperCase().charCodeAt(0); return c >= 65 && c <= 90 ? (c - 65) / 25 : null; };

const VU = '<svg viewBox="0 0 62 52" aria-hidden="true"><path d="M7.400 31.500L2.600 27.800M12.100 26.700L8.300 22M17.800 23L15.200 17.600M24.300 20.800L22.900 14.900M31 20V14M37.700 20.800L39.100 14.900" class="ink"/><path d="M44.200 23L46.800 17.600M49.900 26.700L53.700 22M54.600 31.500L59.400 27.800" class="hot"/>';
export const meters = new Safe(["L", "R"].map((side) => `<span class="vu ${side}" aria-hidden="true">${VU}<text x="7" y="47">${side}</text></svg><i></i><b></b></span>`).join(""));

// A flat, dark tint from the album art, always deep enough for light text on top.
const tints = new Map();
export function tintOf(url) {
  if (!url) return Promise.resolve(null);
  if (!tints.has(url)) tints.set(url, new Promise((done) => {
    const image = new Image(); image.crossOrigin = "anonymous"; image.onerror = () => done(null);
    image.onload = () => {
      try {
        const size = 24, canvas = document.createElement("canvas"); canvas.width = canvas.height = size;
        const pen = canvas.getContext("2d", { willReadFrequently: true }); pen.drawImage(image, 0, 0, size, size);
        const data = pen.getImageData(0, 0, size, size).data, bins = Array.from({ length: 24 }, () => ({ weight: 0, x: 0, y: 0, sat: 0 }));
        for (let i = 0; i < data.length; i += 4) {
          const [r, g, b] = [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255], max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
          if (d < 0.08) continue;
          const hue = 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4), a = hue * Math.PI / 180;
          const bin = bins[Math.floor(hue / 15) % 24]; bin.weight += d; bin.x += Math.cos(a) * d; bin.y += Math.sin(a) * d; bin.sat += d * (d / max);
        }
        const best = bins.reduce((a, b) => (b.weight > a.weight ? b : a));
        if (best.weight < 6) return done({ hue: 30, sat: 14 }); // black and white covers get the warm neutral
        done({ hue: Math.round((Math.atan2(best.y, best.x) * 180 / Math.PI + 360) % 360), sat: Math.round(Math.min(72, Math.max(28, best.sat / best.weight * 85))) });
      } catch { done(null); }
    };
    image.src = url;
  }));
  return tints.get(url);
}
