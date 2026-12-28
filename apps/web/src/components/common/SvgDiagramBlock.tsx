import { useCallback, useId, useMemo } from 'react';
import DOMPurify from 'dompurify';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const MAX_SVG_BYTES = 200 * 1024;
const URL_ATTRIBUTES = ['marker-start', 'marker-mid', 'marker-end', 'fill', 'stroke', 'clip-path'];
const LOCAL_URL = /^url\((['"]?)#([a-z_][\w.-]*)\1\)$/i;
const PAINT = /^(?:[a-z]+|#[\da-f]{3,8}|(?:rgb|rgba|hsl|hsla)\([\d.%+\-, /]+\))$/i;
const SVG_NUMBER = /^[+-]?(?:\d*\.\d+|\d+\.?\d*)(?:e[+-]?\d+)?$/i;

function sanitizeDiagram(code: string, prefix: string) {
  const trimmed = code.trim();
  if (
    !trimmed ||
    code.length > MAX_SVG_BYTES ||
    new TextEncoder().encode(code).length > MAX_SVG_BYTES
  ) {
    return null;
  }

  const fragment = DOMPurify.sanitize(trimmed, {
    ALLOWED_TAGS: [
      'svg',
      'g',
      'path',
      'circle',
      'ellipse',
      'rect',
      'line',
      'polyline',
      'polygon',
      'text',
      'tspan',
      'defs',
      'marker',
      'clipPath',
      'pattern',
      'linearGradient',
      'radialGradient',
      'stop',
      'title',
      'desc',
    ],
    ALLOWED_ATTR: [
      'id',
      'viewBox',
      'width',
      'height',
      'preserveAspectRatio',
      'x',
      'y',
      'x1',
      'y1',
      'x2',
      'y2',
      'cx',
      'cy',
      'r',
      'rx',
      'ry',
      'fx',
      'fy',
      'fr',
      'dx',
      'dy',
      'd',
      'points',
      'transform',
      'fill-opacity',
      'fill-rule',
      'stroke-width',
      'stroke-linecap',
      'stroke-linejoin',
      'stroke-dasharray',
      'stroke-dashoffset',
      'stroke-opacity',
      'opacity',
      'font-size',
      'font-style',
      'font-weight',
      'text-anchor',
      'dominant-baseline',
      'markerWidth',
      'markerHeight',
      'markerUnits',
      'orient',
      'refX',
      'refY',
      'clipPathUnits',
      'clip-rule',
      'patternUnits',
      'patternContentUnits',
      'patternTransform',
      'gradientUnits',
      'gradientTransform',
      'spreadMethod',
      'offset',
      'stop-color',
      'stop-opacity',
      ...URL_ATTRIBUTES,
    ],
    FORBID_TAGS: [
      'script',
      'foreignObject',
      'iframe',
      'object',
      'embed',
      'image',
      'a',
      'style',
      'link',
      'animate',
      'animateTransform',
      'animateMotion',
      'set',
      'mpath',
      'feImage',
    ],
    FORBID_ATTR: ['href', 'xlink:href', 'src', 'style'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    RETURN_DOM_FRAGMENT: true,
  });
  if (!fragment) return null;

  const svg = fragment.firstElementChild;
  if (
    !svg ||
    fragment.childNodes.length !== 1 ||
    svg.localName.toLowerCase() !== 'svg' ||
    svg.namespaceURI !== SVG_NAMESPACE ||
    !svg.querySelector('path, circle, ellipse, rect, line, polyline, polygon, text')
  ) {
    return null;
  }

  const elements = [svg, ...svg.querySelectorAll('*')];
  const ids = new Map<string, string>();
  for (const element of elements) {
    const id = element.getAttribute('id');
    if (id && /^[a-z_][\w.-]*$/i.test(id) && !ids.has(id)) {
      const scopedId = `${prefix}-${ids.size}`;
      ids.set(id, scopedId);
      element.setAttribute('id', scopedId);
    } else {
      element.removeAttribute('id');
    }
  }

  for (const element of elements) {
    for (const attribute of [...URL_ATTRIBUTES, 'stop-color']) {
      const value = element.getAttribute(attribute)?.trim();
      if (value === undefined) continue;
      const reference = LOCAL_URL.exec(value)?.[2];
      const target = reference && ids.get(reference);
      const isPaint = attribute === 'fill' || attribute === 'stroke' || attribute === 'stop-color';
      if (target && attribute !== 'stop-color') {
        element.setAttribute(attribute, `url(#${target})`);
      } else if (!(isPaint ? PAINT.test(value) : value === 'none')) {
        element.removeAttribute(attribute);
      }
    }
  }

  const viewBox = svg
    .getAttribute('viewBox')
    ?.trim()
    .split(/[\s,]+/);
  if (
    viewBox?.length !== 4 ||
    !viewBox.every((value) => SVG_NUMBER.test(value) && Number.isFinite(Number(value))) ||
    Number(viewBox[2]) <= 0 ||
    Number(viewBox[3]) <= 0
  ) {
    svg.removeAttribute('viewBox');
  }

  const title = Array.from(svg.children).find((child) => child.localName === 'title');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', title?.textContent?.trim() || 'Hình minh họa');
  svg.setAttribute('class', 'max-w-full h-auto block mx-auto');
  return svg;
}

export default function SvgDiagramBlock({ code }: { code: string }) {
  const id = useId();
  const prefix = `svg-${id.replace(/[^\w-]/g, '-')}`;
  const svg = useMemo(() => sanitizeDiagram(code, prefix), [code, prefix]);
  const attachSvg = useCallback(
    (wrapper: HTMLSpanElement | null) => {
      if (wrapper && svg) wrapper.replaceChildren(svg);
    },
    [svg],
  );

  return svg ? (
    <span
      className="block max-w-full overflow-x-auto rounded-lg border border-slate-200 bg-white p-2"
      ref={attachSvg}
    />
  ) : (
    <span className="block">Không thể hiển thị hình minh họa SVG</span>
  );
}
