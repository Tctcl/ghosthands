import { parseTranslate } from "../cursorMotion";

/** Where the phone's picture sits in the recorded frame. */
export interface Placement {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const PAINT = ["fill", "stroke", "stroke-width", "stroke-linejoin", "stroke-linecap"];
/** Room around the mark for hats, in the mark's own units. */
const BOX = { x: -10, y: -19, width: 85, height: 101 };
/** The part of the mark that is laid out on screen: its viewBox starts at 10, 1 and is 45 wide. */
const VIEW = { x: 10, y: 1, width: 45 };
const DETAIL = 6;

const pictures = new Map<string, HTMLImageElement>();

/** The ghost as an image, with the colours it has right now. Kept, because it rarely changes. */
function markPicture(svg: SVGSVGElement): HTMLImageElement {
  const body = svg.querySelector("g:nth-child(2)");
  const key = `${document.documentElement.dataset.theme}|${body === null ? "" : getComputedStyle(body).fill}|${svg.innerHTML}`;
  const known = pictures.get(key);
  if (known !== undefined) return known;
  const copy = document.importNode(svg, true);
  const originals = [...svg.querySelectorAll("*")];
  for (const [index, element] of [...copy.querySelectorAll<SVGElement>("*")].entries()) {
    const original = originals[index];
    if (original === undefined) continue;
    const style = getComputedStyle(original);
    for (const name of PAINT) element.style.setProperty(name, style.getPropertyValue(name));
    if (element.classList.contains("hat")) element.setAttribute("transform", "rotate(14 43 21)");
    element.removeAttribute("class");
  }
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  copy.setAttribute("viewBox", `${BOX.x} ${BOX.y} ${BOX.width} ${BOX.height}`);
  copy.setAttribute("width", String(BOX.width * DETAIL));
  copy.setAttribute("height", String(BOX.height * DETAIL));
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
  if (pictures.size > 60) pictures.clear();
  pictures.set(key, image);
  return image;
}

/** Whether any cursor stands over the screen right now, or is still on its way out. */
export function hasCursors(canvas: HTMLCanvasElement): boolean {
  const cursors = canvas.parentElement?.querySelectorAll(".agent-cursor") ?? [];
  return [...cursors].some((cursor) => getComputedStyle(cursor).opacity !== "0");
}

/**
 * Draws the cursors that stand over a phone's canvas into a video frame. It reads where they are
 * from the page, so a recording always shows the same moves as the window.
 */
export function drawCursors(context: CanvasRenderingContext2D, canvas: HTMLCanvasElement, placement: Placement): void {
  const root = canvas.parentElement;
  if (root === null || canvas.offsetWidth === 0) return;
  const scale = placement.width / canvas.offsetWidth;
  const toX = (left: number): number => placement.x + (left - canvas.offsetLeft) * scale;
  const toY = (top: number): number => placement.y + (top - canvas.offsetTop) * scale;

  for (const ripple of root.querySelectorAll<HTMLElement>(".agent-ripple")) {
    const style = getComputedStyle(ripple);
    context.globalAlpha = Number(style.opacity);
    context.strokeStyle = style.borderColor;
    context.lineWidth = 2 * scale;
    context.beginPath();
    context.arc(toX(parseFloat(style.left)), toY(parseFloat(style.top)), 18 * new DOMMatrix(style.transform).a * scale, 0, Math.PI * 2);
    context.stroke();
    context.globalAlpha = 1;
  }

  for (const cursor of root.querySelectorAll<HTMLElement>(".agent-cursor")) {
    const cursorStyle = getComputedStyle(cursor);
    const opacity = Number(cursorStyle.opacity);
    if (opacity === 0) continue;
    const at = parseTranslate(cursorStyle.translate);
    const mark = cursor.querySelector<SVGSVGElement>("svg.agent-mark");
    const body = cursor.querySelector(".agent-cursor-body");
    const label = cursor.querySelector<HTMLElement>(".agent-label");
    if (at === undefined || mark === null || body === null || label === null) continue;
    context.globalAlpha = opacity;
    const x = toX(at.x);
    const y = toY(at.y);
    const markStyle = getComputedStyle(mark);
    const squeeze = parseFloat(getComputedStyle(body).scale) || 1;
    const unit = (parseFloat(markStyle.width) / VIEW.width) * scale * squeeze;
    const float = (parseTranslate(markStyle.translate)?.y ?? 0) * scale;
    const picture = markPicture(mark);
    if (picture.complete && picture.naturalWidth > 0) {
      // The finger's tip points at the spot: 7 and 2 pixels into the mark, as in the page's styles.
      const left = x - 7 * scale * squeeze + (BOX.x - VIEW.x) * unit;
      const top = y - 2 * scale * squeeze + (BOX.y - VIEW.y) * unit + float;
      context.drawImage(picture, left, top, BOX.width * unit, BOX.height * unit);
    }
    const style = getComputedStyle(label);
    const width = label.offsetWidth * scale;
    const height = label.offsetHeight * scale;
    const labelX = x + (label.offsetLeft - 7) * scale;
    const labelY = y + (label.offsetTop - 2) * scale;
    context.beginPath();
    context.roundRect(labelX, labelY, width, height, height / 2);
    context.fillStyle = style.backgroundColor;
    context.fill();
    context.strokeStyle = style.color;
    context.lineWidth = scale;
    context.stroke();
    context.fillStyle = style.color;
    context.font = `${style.fontWeight} ${parseFloat(style.fontSize) * scale}px ${style.fontFamily}`;
    context.letterSpacing = `${(parseFloat(style.letterSpacing) || 0) * scale}px`;
    context.textBaseline = "middle";
    const text = label.textContent;
    context.fillText(
      style.textTransform === "uppercase" ? text.toUpperCase() : text,
      labelX + parseFloat(style.paddingLeft) * scale,
      labelY + height / 2 + 0.5 * scale,
    );
    context.globalAlpha = 1;
  }
}
