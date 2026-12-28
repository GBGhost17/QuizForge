import { afterEach, describe, it, expect } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { MarkdownMathPreview } from './MarkdownMathPreview';

describe('MarkdownMathPreview', () => {
  afterEach(cleanup);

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

  it.each(['javascript:alert%281%29', 'data:image/png;base64,AA=='])(
    'blocks an image with unsafe src %s',
    (src) => {
      const { queryByRole, getByText } = render(
        <MarkdownMathPreview content={`![Hình](${src})`} />,
      );
      expect(queryByRole('img')).toBeNull();
      expect(getByText('Không thể tải hình ảnh: Hình')).toBeTruthy();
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
