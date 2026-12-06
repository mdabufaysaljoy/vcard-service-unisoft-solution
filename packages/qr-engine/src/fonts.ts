import { openSync, type Font } from 'fontkit';
import { fileURLToPath } from 'node:url';
let fonts: { latin: Font; bengali: Font } | undefined;
function load() {
  return (fonts ??= {
    latin: openSync(
      fileURLToPath(new URL('../assets/NotoSans-Regular.ttf', import.meta.url)),
    ) as Font,
    bengali: openSync(
      fileURLToPath(
        new URL('../assets/NotoSansBengali-Regular.ttf', import.meta.url),
      ),
    ) as Font,
  });
}
/** Shape licensed bundled fonts into paths: no system fonts, remote URLs or SVG text. */
export function captionPaths(
  text: string,
  width: number,
  height: number,
  color: string,
): string {
  if (!text) return '';
  const f = load();
  const runs: { font: Font; text: string }[] = [];
  for (const char of text) {
    const cp = char.codePointAt(0)!;
    const font = cp >= 0x980 && cp <= 0x9ff ? f.bengali : f.latin;
    if (!font.hasGlyphForCodePoint(cp))
      throw new Error(
        'CTA text contains an unsupported character. Use supported Latin or Bengali text.',
      );
    const last = runs.at(-1);
    if (last?.font === font) last.text += char;
    else runs.push({ font, text: char });
  }
  const layouts = runs.map((r) => ({
    font: r.font,
    run: r.font.layout(r.text),
  }));
  const emWidth = layouts.reduce(
    (sum, { font, run }) =>
      sum + run.positions.reduce((s, p) => s + p.xAdvance, 0) / font.unitsPerEm,
    0,
  );
  const size = Math.min(height * 0.42, (width - 12) / Math.max(emWidth, 1));
  let x = (width - emWidth * size) / 2;
  const baseline = height * 0.64;
  return layouts
    .map(({ font, run }) => {
      const scale = size / font.unitsPerEm;
      return run.glyphs
        .map((glyph, i) => {
          const p = run.positions[i]!;
          const path = `<path fill="${color}" d="${glyph.path.toSVG()}" transform="translate(${x + p.xOffset * scale} ${baseline - p.yOffset * scale}) scale(${scale} ${-scale})"/>`;
          x += p.xAdvance * scale;
          return path;
        })
        .join('');
    })
    .join('');
}
