import { Logger } from '@nestjs/common';
import { ImportedXmlComponent } from 'docx';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { STATE } from 'mathjax-full/js/core/MathItem.js';
import { SerializedMmlVisitor } from 'mathjax-full/js/core/MmlTree/SerializedMmlVisitor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js';
import { mathjax } from 'mathjax-full/js/mathjax.js';
import { mml2omml } from 'mathml2omml';
import { createRequire } from 'node:module';
import { SaxesParser } from 'saxes';

const logger = new Logger('ExamDocxMath');
RegisterHTMLHandler(liteAdaptor());
const tex = new TeX({ packages: ['base', 'ams'], maxMacros: 1000 });
const mathDocument = mathjax.document('', { InputJax: tex });
const visitor = new SerializedMmlVisitor();
const mathNamespace = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
const svgNamespace = 'http://www.w3.org/2000/svg';
const svgElements = new Set(
  'svg g defs symbol use path rect circle ellipse line polyline polygon text tspan textPath title desc clipPath mask pattern linearGradient radialGradient stop marker'.split(
    ' ',
  ),
);
const loadModule = createRequire(__filename);

type SvgRenderer = new (
  source: string,
  options: { logLevel: 'off'; fitTo?: { mode: 'zoom'; value: number } },
) => { width: number; height: number; render(): { asPng(): Buffer } };

let renderer: SvgRenderer | null | undefined;

export function latexToOmmlElement(
  latex: string,
  displayMode: boolean,
): ImportedXmlComponent | undefined {
  try {
    tex.reset();
    const mathml = visitor.visitTree(
      mathDocument.convert(latex, {
        display: displayMode,
        end: STATE.COMPILED,
      }),
    );
    if (/<merror\b/.test(mathml)) throw new Error('Invalid TeX');
    const omml = mml2omml(mathml);
    if (!/^<m:oMath\b[^>]*>[\s\S]+<\/m:oMath>$/.test(omml)) throw new Error('Missing OMML');
    const xml = displayMode
      ? `<m:oMathPara xmlns:m="${mathNamespace}"><m:oMathParaPr><m:jc m:val="center"/></m:oMathParaPr>${omml}</m:oMathPara>`
      : omml;
    new SaxesParser({ xmlns: true }).write(xml).close();
    return ImportedXmlComponent.fromXmlString(xml);
  } catch {
    logger.warn('Unable to convert LaTeX to an editable Word equation; using source text.');
    return undefined;
  }
}

function validateSvg(source: string): string {
  if (Buffer.byteLength(source) > 100_000) throw new Error('SVG exceeds source limit');
  let count = 0;
  let namespace: string | undefined;
  const parser = new SaxesParser({ xmlns: true });
  function reject(): never {
    throw new Error('Disallowed SVG content');
  }
  parser.on('doctype', reject);
  parser.on('processinginstruction', reject);
  parser.on('opentag', (tag) => {
    count++;
    if (count === 1) {
      namespace = tag.uri;
      if (tag.local !== 'svg' || (namespace !== '' && namespace !== svgNamespace)) reject();
    }
    if (count > 2000 || tag.uri !== namespace || !svgElements.has(tag.local)) reject();
    for (const { local, uri, value } of Object.values(tag.attributes)) {
      if (uri === 'http://www.w3.org/2000/xmlns/') continue;
      if (
        /^on/i.test(local) ||
        local === 'style' ||
        local === 'base' ||
        (local.toLowerCase() === 'href' && !/^#[\w:.-]+$/.test(value))
      )
        reject();
      if (/url\s*\(/i.test(value) && !/^url\(\s*#[\w:.-]+\s*\)$/i.test(value)) reject();
      if (value.includes('\\')) reject();
    }
  });
  parser.write(source).close();
  // Markdown diagrams may omit the SVG namespace; the native renderer requires it.
  return namespace === ''
    ? source.replace(
        /^(\s*(?:(?:<\?xml\s[\s\S]*?\?>|<!--[\s\S]*?-->)\s*)*<svg)(?=[\s/>])(?=[^<>]*>)/,
        `$1 xmlns="${svgNamespace}"`,
      )
    : source;
}

export function svgToPngBuffer(svgSource: string): Buffer | undefined {
  try {
    const source = validateSvg(svgSource);
    if (renderer === undefined) {
      try {
        const native: { Resvg: SvgRenderer } = loadModule('@resvg/resvg-js');
        renderer = native.Resvg;
      } catch {
        renderer = null;
        logger.warn('Optional SVG renderer is unavailable; using a text placeholder.');
      }
    }
    if (!renderer) return undefined;
    const { width, height } = new renderer(source, { logLevel: 'off' });
    if (width < 1 || height < 1 || !Number.isFinite(width) || !Number.isFinite(height)) {
      throw new Error('Invalid SVG dimensions');
    }
    return new renderer(source, {
      fitTo: { mode: 'zoom', value: Math.min(960 / width, 960 / height) },
      logLevel: 'off',
    })
      .render()
      .asPng();
  } catch {
    logger.warn('Unable to safely render an SVG diagram; using a text placeholder.');
    return undefined;
  }
}
