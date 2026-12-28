import { useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router-dom';
import type {
  ExamAnswerKeyEntry,
  ExamExportOptions,
  ExamExportSource,
  ExamVariant,
} from '@quizforge/shared-types';
import {
  buildExamVariants,
  DEFAULT_EXAM_EXPORT_OPTIONS,
  ExamExportQuerySchema,
  MAX_EXAM_VARIANTS,
} from '@quizforge/validation';
import { MarkdownMathPreview } from '../../components/common/MarkdownMathPreview';
import {
  ExamDocxButton,
  ExamExportControls,
  isValidExamExportOptions,
} from '../../components/tests/ExamExportControls';
import { Button } from '../../components/ui/button';
import { examExportError, fetchExamExportSource } from '../../lib/exam-export-api';
import './test-print.css';

export function TestPrintPage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const [initial] = useState(() => ExamExportQuerySchema.safeParse(Object.fromEntries(params)));
  const [options, setOptions] = useState<ExamExportOptions>(() =>
    initial.success
      ? {
          ...DEFAULT_EXAM_EXPORT_OPTIONS,
          ...initial.data,
          variantCount: Math.max(1, Math.min(MAX_EXAM_VARIANTS, initial.data.variantCount)),
        }
      : DEFAULT_EXAM_EXPORT_OPTIONS,
  );
  const [notice, setNotice] = useState(
    initial.success ? '' : 'Tùy chọn trong liên kết không hợp lệ. Đang dùng tùy chọn mặc định.',
  );
  const content = useRef<HTMLDivElement>(null);
  const valid = isValidExamExportOptions(options);
  const {
    data: source,
    error,
    isPending,
  } = useQuery({
    queryKey: ['exam-export', id, options.mode],
    queryFn: ({ signal }) => fetchExamExportSource(id, options.mode, signal),
    retry: false,
    gcTime: 0,
  });
  const variants = useMemo(
    () => (source && valid ? buildExamVariants(source, options) : []),
    [source, valid, options],
  );

  function print() {
    const root = content.current;
    if (
      !root ||
      root.querySelector('[data-svg-loading]') ||
      Array.from(root.querySelectorAll('img')).some((img) => !img.complete)
    ) {
      setNotice('Hình minh họa đang tải. Vui lòng đợi rồi in lại.');
      return;
    }
    setNotice('');
    window.print();
  }

  return (
    <div className="exam-print space-y-4">
      <div className="exam-print-controls space-y-3 rounded-lg border border-slate-200 bg-white p-4">
        <ExamExportControls
          options={options}
          onChange={(next) => {
            setOptions(next);
            setNotice('');
          }}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" disabled={!variants.length} onClick={print}>
            In / Lưu PDF
          </Button>
          <ExamDocxButton testId={id} options={options} disabled={!variants.length} />
        </div>
        {!valid && <p role="alert">Nhập số mã đề từ 1 đến 20 và mã đề bắt đầu hợp lệ.</p>}
        {notice && <p role="status">{notice}</p>}
        {isPending && <p role="status">Đang tải đề thi...</p>}
        {error && (
          <p role="alert" className="text-red-600">
            {examExportError(error)}
          </p>
        )}
      </div>
      {source && valid && (
        <div ref={content}>
          <ExamPrintDocument source={source} variants={variants} />
        </div>
      )}
    </div>
  );
}

function RichText({ content }: { content: string }) {
  return <MarkdownMathPreview content={content} eagerImages />;
}

function KeyAnswer({ entry }: { entry: ExamAnswerKeyEntry }) {
  if (entry.labels.length) return entry.labels.join(', ');
  const { acceptedAnswers = [], modelAnswer, criteria = [] } = entry;
  if (!acceptedAnswers.length && !modelAnswer && !criteria.length) return 'Chấm thủ công';
  return (
    <>
      {acceptedAnswers.map((answer, index) => (
        <RichText key={index} content={answer} />
      ))}
      {modelAnswer && <RichText content={modelAnswer} />}
      {criteria.map(({ points, description }, index) => (
        <RichText key={index} content={`${points} đ — ${description}`} />
      ))}
    </>
  );
}

function ExamPrintDocument({
  source,
  variants,
}: {
  source: ExamExportSource;
  variants: ExamVariant[];
}) {
  return (
    <>
      {variants.map(({ examCode, questions }) => (
        <article
          className="exam-paper mb-4 rounded-lg border border-slate-200 bg-white p-4 sm:p-8"
          key={examCode}
          aria-label={`Mã đề ${examCode}`}
        >
          <div className="mb-4 border-b border-slate-300 pb-3">
            <h1 className="text-xl font-bold">{source.title}</h1>
            <p>
              Mã đề {examCode}
              {source.timeLimitMinutes != null ? ` — ${source.timeLimitMinutes} phút` : ''}
            </p>
            {source.instructions && <RichText content={source.instructions} />}
          </div>
          <ol className="space-y-4">
            {questions.map((question) => (
              <li className="exam-question" key={question.id}>
                <h2 className="font-semibold">
                  Câu {question.order} ({question.points} đ)
                </h2>
                <RichText content={question.prompt} />
                {question.options.length > 0 && (
                  <ul className="ml-4 mt-1 space-y-1">
                    {question.options.map(({ id, label, text }) => (
                      <li className="flex items-baseline gap-2" key={id}>
                        <span>{label}.</span>
                        <RichText content={text} />
                      </li>
                    ))}
                  </ul>
                )}
                {(question.type === 'SHORT_ANSWER' || question.type === 'ESSAY') && (
                  <div aria-hidden="true">
                    {Array.from({ length: question.type === 'ESSAY' ? 4 : 1 }, (_, index) => (
                      <div key={index} className="h-7 border-b border-dotted border-slate-400" />
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </article>
      ))}
      {variants.some((variant) => variant.answerKey) && (
        <section
          className="exam-keys space-y-4 rounded-lg border border-slate-200 bg-white p-4 sm:p-8"
          aria-label="Đáp án"
        >
          {variants.map(
            ({ examCode, answerKey }) =>
              answerKey && (
                <table className="w-full text-left text-sm" key={examCode}>
                  <caption className="mb-1 text-left font-semibold">
                    Đáp án — Mã đề {examCode}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Câu</th>
                      <th scope="col">Đáp án / tham khảo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {answerKey.map((entry) => (
                      <tr className="border-t border-slate-200 align-top" key={entry.order}>
                        <th scope="row" className="w-12 py-1">
                          {entry.order}
                        </th>
                        <td className="py-1">
                          <KeyAnswer entry={entry} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ),
          )}
        </section>
      )}
    </>
  );
}
