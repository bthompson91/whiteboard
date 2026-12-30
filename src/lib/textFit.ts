// Text fitting for board and print cells. Sizes are continuous, not
// whole pixels, and there is no minimum font size: a narrow or short
// cell gets smaller text rather than clipped text. Widths are measured
// once at 100px and stored per 1px of font size, so the same word can
// be scaled to any cell without measuring it again.

const FONT_FAMILY = "'Fira Sans', Calibri, 'Segoe UI', 'Liberation Sans', Arial, sans-serif";
const REFERENCE_SIZE = 100;
const LINE_HEIGHT = 1.2;
// Horizontal padding inside a fitted text area, in em: 0.2em each side.
const TEXT_PADDING_EM = 0.4;
// Each facts line also carries a 0.07em bottom border.
const FACTS_LINE_EM = LINE_HEIGHT + 0.07;

let measureCanvas: HTMLCanvasElement | null = null;
const widthCache = new Map<string, number>();

// Call when a web font finishes loading: widths measured in a fallback
// font are not safe to keep.
export function clearTextWidthCache(): void {
  widthCache.clear();
}

export function textWidthPerPx(text: string, weight = 600): number {
  const key = `${weight}|${text}`;
  const cached = widthCache.get(key);
  if (cached !== undefined) return cached;
  let width: number;
  if (typeof document === 'undefined') {
    width = text.length * 0.6;
  } else {
    if (!measureCanvas) measureCanvas = document.createElement('canvas');
    const ctx = measureCanvas.getContext('2d');
    if (!ctx) {
      width = text.length * 0.6;
    } else {
      ctx.font = `${weight} ${REFERENCE_SIZE}px ${FONT_FAMILY}`;
      width = ctx.measureText(text).width / REFERENCE_SIZE;
    }
  }
  widthCache.set(key, width);
  return width;
}

function floorSize(size: number): number {
  return Math.max(0, Math.floor(size * 100) / 100);
}

// The largest font size that fits every text in its own width. Each
// text width is per 1px of font size when refSize is 1; older callers
// may pass widths measured at another reference size. The tightest
// text decides. There is deliberately no minimum: returning a larger
// "readable" size would clip the text, which is the failure this
// helper exists to prevent.
export function fitFontSize(textWidths: number[], availableWidths: number[], refSize = 13, maxSize = 24, minSize = 0): number {
  let size = maxSize;
  for (let i = 0; i < textWidths.length; i++) {
    if (textWidths[i] <= 0) continue;
    size = Math.min(size, refSize * (Math.max(0, availableWidths[i]) / textWidths[i]));
  }
  return Math.max(minSize, Math.min(maxSize, floorSize(size)));
}

// Greedy whole-word wrapping. Word and space widths are per 1px of
// font size. Returns Infinity when one word alone is wider than the
// available line, so the caller shrinks the font instead of splitting
// the word.
export function wrappedLineCount(wordWidths: number[], spaceWidth: number, availableWidthPerPx: number): number {
  if (!wordWidths.length) return 0;
  let lines = 1;
  let lineWidth = 0;
  for (const wordWidth of wordWidths) {
    if (wordWidth > availableWidthPerPx) return Infinity;
    const nextWidth = lineWidth === 0 ? wordWidth : lineWidth + spaceWidth + wordWidth;
    if (nextWidth <= availableWidthPerPx) {
      lineWidth = nextWidth;
    } else {
      lines++;
      lineWidth = wordWidth;
    }
  }
  return lines;
}

// The largest font size whose whole-word wrapped text fits both the
// width and height. Padding is in em, so it shrinks with the text and
// never becomes the thing that stops a tiny cell fitting.
export function fitWrappedFontSize(
  wordWidths: number[],
  spaceWidth: number,
  availableWidth: number,
  availableHeight: number,
  maxSize: number,
  paddingEm = TEXT_PADDING_EM
): number {
  if (!wordWidths.length || availableWidth <= 0 || availableHeight <= 0 || maxSize <= 0) return 0;
  const fits = (size: number) => {
    if (size <= 0) return true;
    const lines = wrappedLineCount(wordWidths, spaceWidth, availableWidth / size - paddingEm);
    return lines * size * LINE_HEIGHT <= availableHeight;
  };
  if (fits(maxSize)) return floorSize(maxSize);
  let lo = 0;
  let hi = maxSize;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  return floorSize(lo);
}

export interface BlockTextLayout {
  factsWidth: number;
  factsFontSize: number;
  titleFontSize: number;
}

// Fit a booking block's facts strip and title together. The facts
// strip may take at most 45% of the block width, so it cannot starve
// the title in a narrow fit-to-width column; both then shrink until
// every line fits the block height as well as its width.
export function fitBlockTextLayout(
  width: number,
  height: number,
  factWidths: number[],
  titleWordWidths: number[],
  titleSpaceWidth: number,
  maxFactsSize: number,
  maxTitleSize: number
): BlockTextLayout {
  const innerWidth = Math.max(0, width - 3); // block borders + rounding
  const innerHeight = Math.max(0, height - 3);
  const maxFactWidth = Math.max(0, ...factWidths);
  const factsColumnMax = innerWidth * 0.45;
  const factsFontSize = factWidths.length
    ? floorSize(Math.min(
        maxFactsSize,
        Math.max(0, factsColumnMax - 1) / (maxFactWidth + TEXT_PADDING_EM),
        innerHeight / (factWidths.length * FACTS_LINE_EM)
      ))
    : 0;
  const factsWidth = factWidths.length
    ? Math.min(innerWidth, maxFactWidth * factsFontSize + TEXT_PADDING_EM * factsFontSize + 1)
    : 0;
  const titleFontSize = fitWrappedFontSize(
    titleWordWidths,
    titleSpaceWidth,
    Math.max(0, innerWidth - factsWidth),
    innerHeight,
    Math.min(maxTitleSize, height * 0.8)
  );
  return { factsWidth, factsFontSize, titleFontSize };
}

export function blockTextLayoutForText(
  width: number,
  height: number,
  factLines: string[],
  title: string,
  maxFactsSize: number,
  maxTitleSize: number
): BlockTextLayout {
  return fitBlockTextLayout(
    width,
    height,
    factLines.map(line => textWidthPerPx(line, 700)),
    title.split(/\s+/).filter(Boolean).map(word => textWidthPerPx(word, 600)),
    textWidthPerPx(' ', 600),
    maxFactsSize,
    maxTitleSize
  );
}

export function wrappedTextFontSize(text: string, width: number, height: number, maxSize: number): number {
  return fitWrappedFontSize(
    text.split(/\s+/).filter(Boolean).map(word => textWidthPerPx(word, 600)),
    textWidthPerPx(' ', 600),
    Math.max(0, width - 3),
    Math.max(0, height - 3),
    Math.min(maxSize, height * 0.8)
  );
}

export function singleLineFontSize(text: string, availableWidth: number, maxSize: number, weight = 700, paddingEm = 0): number {
  return fitFontSize([textWidthPerPx(text, weight) + paddingEm], [availableWidth], 1, maxSize, 0);
}
