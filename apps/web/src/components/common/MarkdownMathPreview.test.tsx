import { afterEach, describe, it, expect, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { MarkdownMathPreview } from './MarkdownMathPreview';

const apiConfig = vi.hoisted(() => ({ baseUrl: '/api/v1' }));
vi.mock('../../lib/api-client', () => ({
  get API_BASE_URL() {
    return apiConfig.baseUrl;
  },
}));

describe('MarkdownMathPreview', () => {
  afterEach(() => {
    cleanup();
    apiConfig.baseUrl = '/api/v1';
  });

  it('renders headings, emphasis, lists, line breaks, and tables', () => {
    const markdown =
      '# Tiêu đề\n\n**đậm** *nghiêng* ~~gạch~~  \ndòng hai\n\n- Một\n- Hai\n\n| Cột |\n| --- |\n| Giá trị |';
    const { container } = render(<MarkdownMathPreview content={markdown} />);
    expect(container.querySelector('h2')?.textContent).toBe('Tiêu đề');
    expect(container.querySelector('strong')?.textContent).toBe('đậm');
    expect(container.querySelector('em')?.textContent).toBe('nghiêng');
    expect(container.querySelector('del')?.textContent).toBe('gạch');
    expect(container.querySelector('ul li')?.textContent).toBe('Một');
    expect(container.querySelector('br')).toBeTruthy();
    expect(container.querySelector('table td')?.textContent).toBe('Giá trị');
  });

  it('renders fenced code and compact variants', () => {
    const tagged = render(
      <MarkdownMathPreview content={'```ts\nconst x = 1;\n```'} variant="compact" />,
    );
    expect(tagged.container.querySelectorAll('pre')).toHaveLength(1);
    expect(tagged.container.querySelectorAll('pre > code')).toHaveLength(1);
    expect(tagged.container.querySelector('pre code')?.textContent).toContain('const x = 1;');
    expect(tagged.container.firstElementChild?.getAttribute('data-variant')).toBe('compact');

    const untagged = render(<MarkdownMathPreview content={'```\nconst y = 2;\n```'} />);
    expect(untagged.container.querySelectorAll('pre')).toHaveLength(1);
    expect(untagged.container.querySelectorAll('pre > code')).toHaveLength(1);
    expect(untagged.container.querySelector('pre code')?.textContent).toContain('const y = 2;');
  });

  it('renders a lazy fenced SVG diagram with responsive styling and scoped marker references', async () => {
    const svg = `<svg viewBox="0 0 100 80"><title>Tam giác</title>
      <defs><marker id="arrow"><path d="M 0 0 L 6 3 L 0 6 Z"/></marker></defs>
      <g><circle cx="10" cy="10" r="3"/><line x2="50" y2="40" marker-end="url(#arrow)"/>
      <text x="12" y="15">A</text></g></svg>`;
    const { container, findByRole } = render(
      <MarkdownMathPreview content={fencedSvg(svg)} variant="inline" />,
    );
    const diagram = await findByRole('img', { name: 'Tam giác' });
    const markerId = diagram.querySelector('defs marker')?.id;

    expect(diagram.getAttribute('viewBox')).toBe('0 0 100 80');
    expect(diagram.querySelector('g circle')).not.toBeNull();
    expect(diagram.querySelector('marker path')).not.toBeNull();
    expect(diagram.querySelector('text')?.textContent).toBe('A');
    expect(markerId).toBeTruthy();
    expect(diagram.querySelector('line')?.getAttribute('marker-end')).toBe(`url(#${markerId})`);
    expect([...diagram.classList]).toEqual(expect.arrayContaining(['max-w-full', 'h-auto']));
    expect(diagram.parentElement?.localName).toBe('span');
    expect(Array.from(diagram.parentElement?.classList ?? [])).toEqual(
      expect.arrayContaining(['bg-white', 'border', 'overflow-x-auto']),
    );
    expect(container.querySelector('pre')).toBeNull();
  });

  it('removes active SVG content and rejects nonlocal presentation URLs', async () => {
    const svg = `<svg onload="alert(1)">
      <script>alert(1)</script><foreignObject><p>HTML</p></foreignObject>
      <image href="data:image/png;base64,AA=="/><a href="javascript:alert(1)">Link</a>
      <style>text { fill: red }</style><animate attributeName="x"/><animateTransform/><animateMotion/>
      <rect x="10" onerror="alert(1)" style="fill:red" fill="url(https://example.com/paint)"
        stroke="url(data:image/png;base64,AA==)" clip-path="url(javascript:alert(1))"
        marker-start="url(#outside)"/>
      <circle cx="8" cy="8" r="4" fill="#123"/>
      </svg>`;
    const { findByRole } = render(<MarkdownMathPreview content={fencedSvg(svg)} />);
    const diagram = await findByRole('img', { name: 'Hình minh họa' });

    expect(
      diagram.querySelector(
        'script, foreignObject, image, a, style, animate, animateTransform, animateMotion',
      ),
    ).toBeNull();
    expect(diagram.getAttribute('onload')).toBeNull();
    expect(diagram.querySelector('rect')?.getAttributeNames()).toEqual(['x']);
    expect(diagram.querySelector('circle')?.getAttribute('fill')).toBe('#123');
  });

  it('scopes quoted marker references to each diagram and accepts an uppercase SVG fence', async () => {
    const body = `<defs><marker id="arrow"><path d="M 0 0 L 6 3 L 0 6 Z"/></marker></defs>
      <line x2="50" marker-end="url('#arrow')" marker-mid='url("#arrow")' marker-start="url('#arrow&quot;)"/>
      <text font-style="italic">A</text>`;
    const { findAllByRole } = render(
      <MarkdownMathPreview
        content={`${fencedSvg(`<svg>${body}</svg>`)}\n\n\`\`\`SVG\n<svg>${body}</svg>\n\`\`\``}
      />,
    );
    const diagrams = await findAllByRole('img', { name: 'Hình minh họa' });
    expect(diagrams).toHaveLength(2);
    const ids = diagrams.map((diagram) => {
      const id = diagram.querySelector('marker')?.id;
      const line = diagram.querySelector('line');
      expect(id).toBeTruthy();
      expect(id).not.toBe('arrow');
      expect(line?.getAttribute('marker-end')).toBe(`url(#${id})`);
      expect(line?.getAttribute('marker-mid')).toBe(`url(#${id})`);
      expect(line?.getAttribute('marker-start')).toBeNull();
      expect(diagram.querySelector('text')?.getAttribute('font-style')).toBe('italic');
      return id;
    });
    expect(new Set(ids).size).toBe(2);
  });

  it.each([
    ['empty', ''],
    ['non-SVG', '<div><circle/></div>'],
    ['multiple roots', '<svg><circle/></svg><svg><path/></svg>'],
    ['oversized UTF-8', `<svg><text>${'ế'.repeat(70_000)}</text></svg>`],
  ])('shows a fallback for an %s SVG fence', async (_case, code) => {
    const { findByText, queryByRole } = render(<MarkdownMathPreview content={fencedSvg(code)} />);
    expect(await findByText('Không thể hiển thị hình minh họa SVG')).toBeTruthy();
    expect(queryByRole('img')).toBeNull();
  });

  it('removes executable HTML, event handlers, and unsafe links', () => {
    const markdown =
      '<script>alert(1)</script>\n\n<img src="x" onerror="alert(1)"> [bad](javascript:alert%281%29) $\\href{javascript:alert(1)}{x}$ [safe](https://example.com)';
    const { container } = render(<MarkdownMathPreview content={markdown} />);
    expect(container.querySelector('script, img')).toBeNull();
    expect(container.querySelector('[onerror]')).toBeNull();
    expect(container.querySelector('a[href^="javascript:"]')).toBeNull();
    expect(container.querySelector('.katex a[href]')).toBeNull();
    expect(container.querySelector('a[href="https://example.com"]')?.getAttribute('rel')).toBe(
      'noopener noreferrer',
    );
  });

  function fencedSvg(code: string) {
    return `\`\`\`svg\n${code}\n\`\`\``;
  }

  it('renders plain markdown text with paragraphs', () => {
    const { container } = render(<MarkdownMathPreview content="Hello **QuizForge**" />);
    expect(container.textContent).toContain('Hello QuizForge');
    expect(container.querySelector('strong')?.textContent).toBe('QuizForge');
  });

  it('renders a safe image with accessible text, lazy loading, and responsive sizing', () => {
    const url = 'https://example.com/triangle.png';
    const { getByRole } = render(<MarkdownMathPreview content={`![Tam giác](${url})`} />);
    const image = getByRole('img', { name: 'Tam giác' });

    expect(image.getAttribute('src')).toBe(url);
    expect(image.getAttribute('loading')).toBe('lazy');
    expect(image.getAttribute('decoding')).toBe('async');
    expect(image.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect([...image.classList]).toEqual(
      expect.arrayContaining(['max-w-full', 'h-auto', 'bg-white']),
    );
  });

  it.each([
    ['/api/v1', ''],
    ['https://api.example.com/api/v1', 'https://api.example.com'],
    ['data:text/plain,invalid', ''],
  ])('renders a safe media image with API base %s', (baseUrl, origin) => {
    apiConfig.baseUrl = baseUrl;
    const id = 'd9428888-122b-422b-9222-7bfeb029343b';
    const { getByRole } = render(<MarkdownMathPreview content={`![Sơ đồ](/api/v1/media/${id})`} />);
    expect(getByRole('img', { name: 'Sơ đồ' }).getAttribute('src')).toBe(
      `${origin}/api/v1/media/${id}`,
    );
  });

  it.each(['javascript:alert%281%29', 'vbscript:msgbox%281%29', 'data:image/png;base64,AA=='])(
    'does not render an image for unsafe scheme %s',
    (src) => {
      const { queryByRole, getByText } = render(
        <MarkdownMathPreview content={`![Unsafe](${src})`} />,
      );
      expect(queryByRole('img')).toBeNull();
      expect(getByText('Không thể tải hình ảnh: Unsafe')).toBeTruthy();
    },
  );

  it('shows a fallback after an image error and retries when the URL changes', () => {
    const { getByRole, getByText, queryByText, rerender } = render(
      <MarkdownMathPreview content="![Tam giác](https://example.com/missing.png)" />,
    );

    fireEvent.error(getByRole('img', { name: 'Tam giác' }));
    expect(getByText('Không thể tải hình ảnh: Tam giác')).toBeTruthy();

    rerender(<MarkdownMathPreview content="![Tam giác](https://example.com/triangle.png)" />);
    expect(queryByText('Không thể tải hình ảnh: Tam giác')).toBeNull();
    expect(getByRole('img', { name: 'Tam giác' }).getAttribute('src')).toBe(
      'https://example.com/triangle.png',
    );
  });

  it('normalizes decomposed Vietnamese text to NFC', () => {
    const decomposed = 'a\u0306\u0301';
    const { container } = render(<MarkdownMathPreview content={decomposed} />);
    expect(container.textContent).toBe(decomposed.normalize('NFC'));
  });

  it('renders inline math expressions with KaTeX', () => {
    const { container } = render(
      <MarkdownMathPreview content="Công thức $E = mc^2$ của Einstein" />,
    );
    expect(container.textContent).toContain('Công thức');
    // KaTeX wraps math in span.katex
    const katexElement = container.querySelector('.katex');
    expect(katexElement).toBeTruthy();
  });

  it('renders not-equal as one visual glyph while preserving MathML and TeX annotation', () => {
    const { container } = render(<MarkdownMathPreview content={'$a \\neq b$'} />);
    const math = container.querySelector('.katex');

    expect(math?.querySelector('annotation')?.textContent).toBe('a \\neq b');
    expect(math?.querySelector('mo')?.textContent).toBe('≠');
    expect(math?.querySelector('.rlap')).toBeNull();
    expect(math?.querySelector('.katex-html')?.textContent).not.toContain('/=');
  });

  it('renders fractions and square roots as KaTeX MathML', () => {
    const { container } = render(
      <MarkdownMathPreview content={'$\\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}$'} />,
    );
    expect(container.querySelector('mfrac')).toBeTruthy();
    expect(container.querySelector('msqrt')).toBeTruthy();
  });

  it('reserves vertical space for fraction stacks without disabling horizontal scrolling', () => {
    const { container } = render(
      <MarkdownMathPreview content={'$\\frac{AD^2}{AB} = \\frac{S_{ADE}}{S_{ABC}}$'} />,
    );
    const scrollContainer = container.querySelector('.katex')?.closest('.markdown-content');

    expect(scrollContainer?.classList.contains('overflow-x-auto')).toBe(true);
    expect(scrollContainer?.classList.contains('has-[.katex]:py-[0.5em]')).toBe(true);
    expect(scrollContainer?.classList.contains('overflow-y-hidden')).toBe(false);
  });

  it('renders display math block equations with KaTeX', () => {
    const { container } = render(
      <MarkdownMathPreview content={'$$\n\\lim_{x \\to \\infty} \\frac{1}{x} = 0\n$$'} />,
    );
    const katexElement = container.querySelector('.katex');
    expect(katexElement).toBeTruthy();
  });

  it('returns null for empty content without throwing', () => {
    const { container } = render(<MarkdownMathPreview content="" />);
    expect(container.firstChild).toBeNull();
  });

  it('renders complex multiline math solutions with fractions and bold titles', () => {
    const solution = `**a) Tính $C(x) = A(x) + B(x)$ và tìm nghiệm của $C(x)$:**
Ta có: $C(x) = (2x^3 - 3x^2 + 5x - 4) + (-2x^3 + 3x^2 - x - 2)$
$= 4x - 6$.
Cho $C(x) = 0 \\iff x = \\frac{6}{4} = 1{,}5$.`;

    const { container } = render(<MarkdownMathPreview content={solution} />);
    expect(container.querySelector('strong')).toBeTruthy();
    expect(container.querySelector('strong')?.textContent).toContain('a) Tính');
    const katexList = container.querySelectorAll('.katex');
    expect(katexList.length).toBeGreaterThan(0);
  });
});
