import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import { API_BASE_URL } from '../../lib/api-client';

const SvgDiagramBlock = React.lazy(() => import('./SvgDiagramBlock'));

interface MarkdownMathPreviewProps {
  content: string;
  className?: string;
  variant?: 'block' | 'compact' | 'inline';
  eagerImages?: boolean;
}

const markdownSchema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), 'del', 's'],
  attributes: {
    ...defaultSchema.attributes,
    code: [
      ...(defaultSchema.attributes?.code ?? []),
      ['className', /^(language-\w+|math-inline|math-display)$/],
    ],
    span: [
      ...(defaultSchema.attributes?.span ?? []),
      ['className', /^(language-\w+|math-inline|math-display)$/],
      'ariaHidden',
    ],
    div: [
      ...(defaultSchema.attributes?.div ?? []),
      ['className', /^(language-\w+|math-inline|math-display)$/],
    ],
    math: ['xmlns'],
    annotation: ['encoding'],
  },
  protocols: {
    ...defaultSchema.protocols,
    href: ['http', 'https', 'mailto'],
    src: ['http', 'https'],
  },
};

const katexOptions = {
  trust: false,
  strict: 'ignore' as const,
  macros: {
    // KaTeX 0.19.1's default private-use overlay can display as a separated /=.
    '\\neq': '\\mathrel{\\char"2260}',
  },
};
function imageUrl(src: string): string {
  if (
    !/^\/api\/v1\/media\/[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(src)
  ) {
    return src;
  }
  try {
    const apiUrl = new URL(API_BASE_URL, window.location.origin);
    if (/^https?:$/.test(apiUrl.protocol) && apiUrl.origin !== window.location.origin) {
      return `${apiUrl.origin}${src}`;
    }
  } catch {
    // Keep the canonical same-origin path if the configured base is not a URL.
  }
  return src;
}

function SafeMarkdownImage({ src, alt, eager }: { src?: string; alt?: string; eager: boolean }) {
  const [failed, setFailed] = React.useState(false);

  if (!src || failed) {
    return (
      <span className="mx-auto block max-w-full break-words rounded-lg border border-slate-200 p-2">
        Không thể tải hình ảnh{alt ? `: ${alt}` : ''}
      </span>
    );
  }

  return (
    <img
      src={imageUrl(src)}
      alt={alt ?? ''}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      referrerPolicy="no-referrer"
      className="bg-white border border-slate-200 rounded-lg p-2 max-w-full h-auto block mx-auto"
      onError={() => setFailed(true)}
    />
  );
}

/**
 * Renders Markdown rich text with KaTeX mathematical formulas.
 * Supports inline math ($...$) and block display math ($$...$$).
 */
export const MarkdownMathPreview: React.FC<MarkdownMathPreviewProps> = ({
  content,
  className = '',
  variant = 'block',
  eagerImages = false,
}) => {
  if (!content) return null;

  const compact = variant !== 'block';
  const inline = variant === 'inline';

  return (
    <div
      // KaTeX's positioned fraction stacks can extend beyond the line box.
      className={`markdown-content max-w-full min-w-0 overflow-x-auto has-[.katex]:py-[0.5em] text-sm text-slate-800 dark:text-slate-200 ${className}`}
      data-variant={variant}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[
          [rehypeSanitize, markdownSchema],
          [rehypeKatex, katexOptions],
        ]}
        components={{
          img: ({ src, alt }) => (
            <SafeMarkdownImage key={src} src={src} alt={alt} eager={eagerImages} />
          ),
          p: ({ children }) =>
            inline ? (
              <span className="leading-relaxed">{children}</span>
            ) : (
              <p
                className={`${compact ? 'mb-1' : 'mb-2'} last:mb-0 leading-relaxed whitespace-pre-line`}
              >
                {children}
              </p>
            ),
          h1: ({ children }) => (
            <h2 className={`${compact ? 'my-1 text-sm' : 'my-3 text-xl'} font-bold`}>{children}</h2>
          ),
          h2: ({ children }) => (
            <h3 className={`${compact ? 'my-1 text-sm' : 'my-3 text-lg'} font-bold`}>{children}</h3>
          ),
          h3: ({ children }) => (
            <h4 className={`${compact ? 'my-1 text-sm' : 'my-2 text-base'} font-semibold`}>
              {children}
            </h4>
          ),
          h4: ({ children }) => <h5 className="my-1 font-semibold">{children}</h5>,
          h5: ({ children }) => <h6 className="my-1 font-semibold">{children}</h6>,
          h6: ({ children }) => <h6 className="my-1 font-semibold">{children}</h6>,
          strong: ({ children }) => (
            <strong className="font-semibold text-slate-900 dark:text-slate-100">{children}</strong>
          ),
          em: ({ children }) => <em className="italic">{children}</em>,
          del: ({ children }) => <del className="text-slate-500">{children}</del>,
          a: ({ href, children }) => {
            const safe = href && /^(https?:|mailto:)/i.test(href);
            return safe ? (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sky-700 underline dark:text-sky-300"
              >
                {children}
              </a>
            ) : (
              <span>{children}</span>
            );
          },
          pre: ({ children, node }) => {
            const code = node?.children.length === 1 ? node.children[0] : undefined;
            if (
              code?.type === 'element' &&
              code.tagName === 'code' &&
              Array.isArray(code.properties.className) &&
              code.properties.className.some(
                (name) => typeof name === 'string' && /^language-svg$/i.test(name),
              ) &&
              code.children.every((child) => child.type === 'text')
            ) {
              const source = code.children
                .map((child) => (child.type === 'text' ? child.value : ''))
                .join('');
              return (
                <React.Suspense
                  fallback={
                    <span className="block" data-svg-loading>
                      Đang tải hình minh họa SVG…
                    </span>
                  }
                >
                  <SvgDiagramBlock code={source} />
                </React.Suspense>
              );
            }
            return (
              <pre className="max-w-full overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100 my-2">
                {children}
              </pre>
            );
          },
          code: ({ children, className: codeClass, node, ...props }) => {
            const isBlock = node?.position && node.position.start.line !== node.position.end.line;
            return (
              <code
                className={
                  isBlock
                    ? codeClass
                    : 'rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-indigo-700 dark:text-indigo-300'
                }
                {...props}
              >
                {children}
              </code>
            );
          },
          blockquote: ({ children }) => (
            <blockquote className="border-l-4 border-indigo-500 pl-3 italic text-slate-600 dark:text-slate-400 my-2">
              {children}
            </blockquote>
          ),
          ul: ({ children }) => <ul className="list-disc pl-5 my-1 space-y-1">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal pl-5 my-1 space-y-1">{children}</ol>,
          table: ({ children }) => (
            <div className="my-2 max-w-full overflow-x-auto">
              <table className="min-w-full border-collapse text-left">{children}</table>
            </div>
          ),
          th: ({ children }) => (
            <th className="border border-slate-300 bg-slate-100 px-2 py-1 font-semibold dark:border-slate-700 dark:bg-slate-800">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border border-slate-300 px-2 py-1 dark:border-slate-700">{children}</td>
          ),
        }}
      >
        {content.normalize('NFC')}
      </ReactMarkdown>
    </div>
  );
};
