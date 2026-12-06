import QRCode from 'qrcode';
import { type QrDesign, type QrPaint } from '@vcard/contracts';
import { captionPaths } from './fonts.js';
export function canonicalPayload(value: string): string {
  const u = new URL(value);
  if (
    !['http:', 'https:'].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    !/^\/q\/[A-Za-z0-9_-]{22}$/.test(u.pathname) ||
    u.href !== value ||
    Buffer.byteLength(value) > 512
  )
    throw new Error('QR payload must be the canonical primary-host card URL.');
  return u.href;
}
function xml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (c) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&apos;',
      })[c]!,
  );
}
function invert(p: QrPaint): QrPaint {
  const flip = (v: string) =>
    '#' +
    [1, 3, 5]
      .map((i) =>
        (255 - parseInt(v.slice(i, i + 2), 16)).toString(16).padStart(2, '0'),
      )
      .join('');
  return { ...p, color: flip(p.color), endColor: flip(p.endColor) };
}
function luminance(hex: string) {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((o) => {
    const n = parseInt(hex.slice(o, o + 2), 16) / 255;
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string) {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export function designWarnings(d: QrDesign): string[] {
  const fg = d.inverted ? d.background : d.foreground,
    bg = d.inverted ? d.foreground : d.background,
    w: string[] = [];
  const stops = (p: QrPaint) =>
    p.kind === 'solid' ? [p.color] : [p.color, p.endColor];
  const corners = [d.corners.outerPaint, d.corners.eyePaint].map((p) =>
    d.inverted ? invert(p) : p,
  );
  if (
    Math.min(
      ...[fg, ...corners]
        .flatMap((p) => stops(p))
        .flatMap((f) => stops(bg).map((b) => contrast(f, b))),
    ) < 4.5
  )
    w.push(
      'Low contrast in one or more colors. Dark modules on a light solid background scan most reliably.',
    );
  if (
    d.frame.kind !== 'none' &&
    d.frame.text &&
    contrast(d.frame.textColor, d.frame.color) < 4.5
  )
    w.push(
      'CTA text has low contrast against its frame. Choose contrasting text and frame colors.',
    );
  if (d.inverted || luminance(fg.color) > luminance(bg.color))
    w.push(
      'Inverted or light-on-dark codes are unsupported by some cameras. Test on the intended surface.',
    );
  if (d.transparent)
    w.push(
      'Transparent background: readability depends on the surface behind the code. The quiet zone must remain clear.',
    );
  if (
    d.foreground.kind !== 'solid' ||
    d.background.kind !== 'solid' ||
    d.corners.outerPaint.kind !== 'solid' ||
    d.corners.eyePaint.kind !== 'solid'
  )
    w.push(
      'Gradients can reduce local contrast. Inspect the decode result and test a physical print.',
    );
  if (d.logo.kind !== 'none') {
    w.push(
      'A center logo obscures data modules. Verify every export and test the printed code.',
    );
    if (d.correction === 'L' || d.correction === 'M')
      w.push('Use Q or H error correction for logos.');
    if (d.logo.size > 0.16)
      w.push(
        'Large logo coverage increases scan risk; reduce its size if decoding fails.',
      );
  }
  return w;
}
export function renderSvg(
  payload: string,
  d: QrDesign,
  pixels: number,
  logoPng?: Buffer,
): { svg: string; warnings: string[]; modules: number } {
  canonicalPayload(payload);
  const q = QRCode.create(payload, { errorCorrectionLevel: d.correction });
  const n = q.modules.size;
  const framed = d.frame.kind !== 'none';
  const border = framed ? 2 : 0;
  const caption = framed && d.frame.text ? 7 : 0;
  const width = n + 2 * d.quietZone + 2 * border,
    height = width + caption;
  const offset = d.quietZone + border;
  const fg = d.inverted ? d.background : d.foreground,
    bg = d.inverted ? d.foreground : d.background;
  const defs: string[] = [];
  function paint(id: string, p: QrPaint): string {
    if (p.kind === 'solid') return p.color;
    const tag = p.kind === 'linear' ? 'linearGradient' : 'radialGradient';
    const pos =
      p.kind === 'linear'
        ? ` x1="0%" y1="0%" x2="100%" y2="0%" gradientTransform="rotate(${p.angle} .5 .5)"`
        : '';
    defs.push(
      `<${tag} id="${id}"${pos}><stop offset="0%" stop-color="${p.color}"/><stop offset="100%" stop-color="${p.endColor}"/></${tag}>`,
    );
    return `url(#${id})`;
  }
  const fore = paint('foreground', fg),
    back = paint('background', bg),
    outer = paint(
      'outer',
      d.inverted ? invert(d.corners.outerPaint) : d.corners.outerPaint,
    ),
    eye = paint(
      'eye',
      d.inverted ? invert(d.corners.eyePaint) : d.corners.eyePaint,
    );
  const modules: string[] = [];
  const reservedMask: string[] = [];
  const finder = (r: number, c: number) =>
    (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const x = c + offset,
        y = r + offset,
        reserved = q.modules.isReserved(r, c);
      if (reserved) reservedMask.push(`M${x},${y}h1v1h-1z`);
      if (!q.modules.get(r, c) || finder(r, c)) continue;
      if (
        reserved ||
        d.module === 'square' ||
        (d.module === 'mixed' && (r + c) % 2 === 0)
      )
        modules.push(`<path d="M${x},${y}h1v1h-1z"/>`);
      else if (d.module === 'dots')
        modules.push(`<circle cx="${x + 0.5}" cy="${y + 0.5}" r=".45"/>`);
      else if (d.module === 'diamond')
        modules.push(
          `<path d="M${x + 0.22},${y}h0.56l0.22,0.22v0.56l-0.22,0.22h-0.56l-0.22,-0.22v-0.56Z"/>`,
        );
      else if (d.module === 'star')
        modules.push(
          `<path d="M${x + 0.5},${y - 0.02}L${x + 0.8},${y + 0.2}L${x + 1.02},${y + 0.5}L${x + 0.8},${y + 0.8}L${x + 0.5},${y + 1.02}L${x + 0.2},${y + 0.8}L${x - 0.02},${y + 0.5}L${x + 0.2},${y + 0.2}Z"/>`,
        );
      else if (d.module === 'classy')
        modules.push(
          `<path d="M${x + 0.35},${y}h0.65v0.65q0,0.35 -0.35,0.35h-0.65v-0.65q0,-0.35 0.35,-0.35z"/>`,
        );
      else if (d.module === 'horizontal')
        modules.push(
          `<rect x="${x}" y="${y + 0.1}" width="1" height="0.8" rx=".32"/>`,
        );
      else if (d.module === 'vertical')
        modules.push(
          `<rect x="${x + 0.1}" y="${y}" width="0.8" height="1" rx=".32"/>`,
        );
      else
        modules.push(
          `<rect x="${x}" y="${y}" width="1" height="1" rx="${d.module === 'mixed' ? '.5' : '.22'}"/>`,
        );
    }
  const corners = [
    [0, 0],
    [n - 7, 0],
    [0, n - 7],
  ]
    .map(([cx = 0, cy = 0]) => {
      const x = cx + offset,
        y = cy + offset;
      const radius =
        d.corners.outer === 'square'
          ? 0
          : d.corners.outer === 'rounded'
            ? 0.65
            : d.corners.outer === 'circle'
              ? 2.1
              : d.corners.outer === 'cut'
                ? 0.85
                : 1.2;
      // A compound ring keeps the 7:5:3 locator structure and its light separator.
      const rounded = (x: number, y: number, s: number, r: number) =>
        `M${x + r},${y}h${s - 2 * r}q${r},0 ${r},${r}v${s - 2 * r}q0,${r} -${r},${r}h-${s - 2 * r}q-${r},0 -${r},-${r}v-${s - 2 * r}q0,-${r} ${r},-${r}z`;
      const leaf = (x: number, y: number, s: number, r: number) =>
        `M${x + r},${y}h${s - r}v${s - r}q0,${r} -${r},${r}h-${s - 2 * r}q-${r},0 -${r},-${r}v-${s - 2 * r}q0,-${r} ${r},-${r}z`;
      const cut = (x: number, y: number, s: number, r: number) =>
        `M${x + r},${y}h${s - 2 * r}l${r},${r}v${s - 2 * r}l-${r},${r}h-${s - 2 * r}l-${r},-${r}v-${s - 2 * r}z`;
      const ringPath =
        d.corners.outer === 'leaf'
          ? `${leaf(x, y, 7, 1.5)}${leaf(x + 1, y + 1, 5, 1.1)}`
          : d.corners.outer === 'cut'
            ? `${cut(x, y, 7, radius)}${cut(x + 1, y + 1, 5, Math.max(0, radius - 0.25))}`
            : `${rounded(x, y, 7, radius)}${rounded(x + 1, y + 1, 5, Math.max(0, radius - 0.25))}`;
      const ring = `<path fill="${outer}" fill-rule="evenodd" d="${ringPath}"/>`;
      const eyeClip = `eye-${cx}-${cy}`;
      if (['dot', 'diamond', 'star', 'plus'].includes(d.corners.eye))
        defs.push(
          `<clipPath id="${eyeClip}"><rect x="${x + 2}" y="${y + 2}" width="3" height="3"/></clipPath>`,
        );
      const center =
        d.corners.eye === 'dot'
          ? `<circle fill="${eye}" clip-path="url(#${eyeClip})" cx="${x + 3.5}" cy="${y + 3.5}" r="1.7"/>`
          : d.corners.eye === 'diamond'
            ? `<path fill="${eye}" clip-path="url(#${eyeClip})" d="M${x + 3.5},${y + 1.3}L${x + 5.7},${y + 3.5}L${x + 3.5},${y + 5.7}L${x + 1.3},${y + 3.5}Z"/>`
            : d.corners.eye === 'star'
              ? `<path fill="${eye}" clip-path="url(#${eyeClip})" d="M${x + 3.5},${y + 1.3}L${x + 4.7},${y + 2.3}L${x + 5.7},${y + 3.5}L${x + 4.7},${y + 4.7}L${x + 3.5},${y + 5.7}L${x + 2.3},${y + 4.7}L${x + 1.3},${y + 3.5}L${x + 2.3},${y + 2.3}Z"/>`
              : d.corners.eye === 'plus'
                ? `<path fill="${eye}" clip-path="url(#${eyeClip})" d="M${x + 2.35},${y + 1.9}h2.3v0.45h0.45v2.3h-0.45v0.45h-2.3v-0.45h-0.45v-2.3h0.45z"/>`
                : d.corners.eye === 'leaf'
                  ? `<path fill="${eye}" d="${leaf(x + 2, y + 2, 3, 1.0)}"/>`
                  : `<rect fill="${eye}" x="${x + 2}" y="${y + 2}" width="3" height="3" rx="${d.corners.eye === 'rounded' ? 0.65 : 0}"/>`;
      return ring + center;
    })
    .join('');
  let logo = '';
  if (d.logo.kind !== 'none') {
    if (d.logo.kind === 'custom' && !logoPng)
      throw new Error('Upload an owned QR logo before rendering this design.');
    const size = n * d.logo.size,
      pad = d.logo.padding,
      x = offset + (n - size) / 2,
      y = x;
    defs.push(
      `<mask id="logo-safe" maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="white"/><path d="${reservedMask.join('')}" fill="black"/></mask>`,
    );
    let art = '';
    if (d.logo.kind === 'custom')
      art = `<image href="data:image/png;base64,${logoPng!.toString('base64')}" x="${x}" y="${y}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid meet"/>`;
    else {
      const badges: Record<string, { bg: string; icon: string }> = {
        whatsapp: {
          bg: '#25d366',
          icon: '<path d="M50 20a28 28 0 0 0-24 42l-4 16 17-4a28 28 0 1 0 11-54Zm14 39c-1 2-5 4-8 4-3 0-7-1-14-5-8-5-13-13-14-15s-3-6-3-10 2-6 4-7h4c1 0 2 1 3 3l3 7c1 1 0 2-1 3l-2 2c2 4 6 8 10 10l2-2c1-1 2-1 3-1l7 3c2 1 2 2 2 3Z"/>',
        },
        link: {
          bg: '#6d28d9',
          icon: '<path d="M40 60a12 12 0 0 1 0-17l9-9a12 12 0 0 1 17 17l-4 4" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round"/><path d="M60 40a12 12 0 0 1 0 17l-9 9a12 12 0 0 1-17-17l4-4" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round"/>',
        },
        location: {
          bg: '#ef4444',
          icon: '<path d="M50 18a22 22 0 0 0-22 22c0 16 22 42 22 42s22-26 22-42a22 22 0 0 0-22-22Zm0 30a8 8 0 1 1 0-16 8 8 0 0 1 0 16Z"/>',
        },
        wifi: {
          bg: '#0d9488',
          icon: '<path d="M22 42a40 40 0 0 1 56 0M32 54a26 26 0 0 1 36 0M42 66a12 12 0 0 1 16 0" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round"/><circle cx="50" cy="76" r="5"/>',
        },
        vcard: {
          bg: '#1d5bf6',
          icon: '<rect x="18" y="26" width="64" height="48" rx="8" fill="none" stroke="#fff" stroke-width="7"/><circle cx="38" cy="46" r="7"/><path d="M28 64c2-6 18-6 20 0M56 42h16M56 54h12" stroke="#fff" stroke-width="6" stroke-linecap="round"/>',
        },
        email: {
          bg: '#d97706',
          icon: '<rect x="18" y="28" width="64" height="44" rx="7" fill="none" stroke="#fff" stroke-width="7"/><path d="M22 33l28 22 28-22" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>',
        },
        scanme: {
          bg: '#e11d48',
          icon: '<path d="M22 34V22h12M66 22h12v12M78 66v12H66M34 78H22V66" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"/><rect x="36" y="36" width="28" height="28" rx="4"/>',
        },
      };
      const badge = badges[d.logo.kind];
      if (badge) {
        art = `<g transform="translate(${x} ${y}) scale(${size / 100})"><circle cx="50" cy="50" r="48" fill="${badge.bg}"/><g fill="#ffffff">${badge.icon}</g></g>`;
      } else {
        const base =
          d.logo.kind === 'diamond'
            ? '<path d="M50 5L95 50L50 95L5 50Z"/>'
            : d.logo.kind === 'plus'
              ? '<path d="M35 5h30v30h30v30H65v30H35V65H5V35h30Z"/>'
              : '<circle cx="50" cy="30" r="19"/><path d="M13 95v-10a37 37 0 0 1 74 0v10Z"/>';
        art = `<g fill="${fg.color}" transform="translate(${x} ${y}) scale(${size / 100})">${base}</g>`;
      }
    }
    logo = `<g mask="url(#logo-safe)"><rect x="${x - pad}" y="${y - pad}" width="${size + pad * 2}" height="${size + pad * 2}" rx=".5" fill="${bg.color}"/>${art}</g>`;
  }
  let frame = '';
  if (framed) {
    const color = d.frame.color;
    if (d.frame.kind === 'outline')
      frame = `<rect x=".5" y=".5" width="${width - 1}" height="${height - 1}" rx="2" fill="none" stroke="${color}" stroke-width="1"/>`;
    else if (d.frame.kind === 'ticket')
      frame = `<path d="M1 1h${width - 2}v${height - 2}H1Z" fill="none" stroke="${color}" stroke-width="1" stroke-dasharray="2 1"/>`;
    else if (d.frame.kind === 'badge')
      frame = `<rect x=".5" y=".5" width="${width - 1}" height="${height - 1}" rx="4" fill="none" stroke="${color}" stroke-width="1"/><path d="M2 1h${width - 4}" stroke="${color}" stroke-width="2"/>`;
    else if (d.frame.kind === 'envelope')
      frame = `<rect x=".6" y=".6" width="${width - 1.2}" height="${height - 1.2}" rx="2" fill="none" stroke="${color}" stroke-width="1.2"/><path d="M1 1L${width / 2} ${Math.min(3, offset - 0.5)}L${width - 1} 1" fill="none" stroke="${color}" stroke-width="1"/>`;
    else if (d.frame.kind === 'phone')
      frame = `<rect x=".6" y=".6" width="${width - 1.2}" height="${height - 1.2}" rx="3.5" fill="none" stroke="${color}" stroke-width="1.3"/><rect x="${width / 2 - 3}" y="1.2" width="6" height=".7" rx=".35" fill="${color}"/>`;
    else if (d.frame.kind === 'ribbon')
      frame = `<rect x=".6" y=".6" width="${width - 1.2}" height="${height - 1.2}" rx="2.5" fill="none" stroke="${color}" stroke-width="1.1"/><path d="M${width / 2 - 3} .8h6l-1.5 1.2h-3z" fill="${color}"/>`;
    else if (d.frame.kind === 'speech')
      frame = `<rect x=".6" y=".6" width="${width - 1.2}" height="${height - 1.2}" rx="4" fill="none" stroke="${color}" stroke-width="1.2"/>`;
    else if (d.frame.kind === 'card')
      frame = `<rect x=".6" y=".6" width="${width - 1.2}" height="${height - 1.2}" rx="1.2" fill="none" stroke="${color}" stroke-width="1.4"/><rect x="1.8" y="1.8" width="${width - 3.6}" height="${width - 3.6}" rx=".8" fill="none" stroke="${color}" stroke-width=".4"/>`;
    else if (d.frame.kind === 'bag')
      frame = `<rect x=".6" y="1.2" width="${width - 1.2}" height="${height - 1.8}" rx="2" fill="none" stroke="${color}" stroke-width="1.2"/><path d="M${width / 2 - 3} 1.2a3 1.2 0 0 1 6 0" fill="none" stroke="${color}" stroke-width=".9"/>`;
    else if (d.frame.kind === 'cup')
      frame = `<rect x=".7" y=".7" width="${width - 1.4}" height="${height - 1.4}" rx="3" fill="none" stroke="${color}" stroke-width="1.2"/><path d="M${width - 0.7} ${width * 0.35}a1.5 2.5 0 0 1 0 5" fill="none" stroke="${color}" stroke-width=".8"/>`;
    else if (d.frame.kind === 'cloche')
      frame = `<rect x=".6" y="1" width="${width - 1.2}" height="${height - 1.6}" rx="4.5" fill="none" stroke="${color}" stroke-width="1.2"/><circle cx="${width / 2}" cy=".9" r=".8" fill="${color}"/>`;
    if (caption) {
      const y = width;
      frame += `<path d="M0 ${y}h${width}v${caption}H0Z" fill="${color}"/><g transform="translate(0 ${y})">${captionPaths(d.frame.text, width, caption, d.frame.textColor)}</g>`;
    }
  }
  const background = d.transparent
    ? ''
    : `<rect width="${width}" height="${height}" fill="${back}"/>`;
  const outHeight = Math.round((pixels * height) / width);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${pixels}" height="${outHeight}" viewBox="0 0 ${width} ${height}" role="img"><title>Dynamic QR code</title><desc>${xml(payload)}</desc><defs>${defs.join('')}</defs>${background}<g fill="${fore}">${modules.join('')}</g>${corners}${logo}${frame}</svg>`;
  return { svg, warnings: designWarnings(d), modules: n };
}
