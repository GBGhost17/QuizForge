import { useState } from 'react';
import type { ExamExportOptions } from '@quizforge/shared-types';
import { MAX_EXAM_START_CODE, MAX_EXAM_VARIANTS } from '@quizforge/validation';
import { downloadExamDocx, examExportError } from '../../lib/exam-export-api';
import { Button } from '../ui/button';

const fieldClass = 'rounded border border-slate-300 bg-white px-2 py-1 text-slate-900';

interface Props {
  options: ExamExportOptions;
  onChange: (options: ExamExportOptions) => void;
}

export function ExamExportControls({ options, onChange }: Props) {
  return (
    <fieldset className="flex flex-wrap items-end gap-3 text-sm">
      <legend className="mb-2 font-semibold">Tùy chọn xuất đề</legend>
      <label className="grid gap-1">
        Loại bản in
        <select
          className={fieldClass}
          value={options.mode}
          onChange={(e) =>
            onChange({ ...options, mode: e.target.value === 'teacher' ? 'teacher' : 'student' })
          }
        >
          <option value="student">Bản làm bài</option>
          <option value="teacher">Bản kèm đáp án</option>
        </select>
      </label>
      <label className="grid gap-1">
        Số mã đề
        <input
          className={`${fieldClass} w-20`}
          type="number"
          min={1}
          max={MAX_EXAM_VARIANTS}
          value={Number.isNaN(options.variantCount) ? '' : options.variantCount}
          onChange={(e) => onChange({ ...options, variantCount: e.target.valueAsNumber })}
        />
      </label>
      <label className="grid gap-1">
        Mã đề bắt đầu
        <input
          className={`${fieldClass} w-28`}
          type="number"
          min={1}
          max={MAX_EXAM_START_CODE}
          value={(Number.isNaN(options.startCode) ? '' : options.startCode) ?? 101}
          onChange={(e) => onChange({ ...options, startCode: e.target.valueAsNumber })}
        />
      </label>
      <label className="grid gap-1">
        Seed (tùy chọn)
        <input
          className={`${fieldClass} w-44`}
          maxLength={200}
          value={options.seed ?? ''}
          onChange={(e) => onChange({ ...options, seed: e.target.value })}
        />
      </label>
      <label className="flex items-center gap-2 py-1">
        <input
          type="checkbox"
          checked={options.shuffleQuestions}
          onChange={(e) => onChange({ ...options, shuffleQuestions: e.target.checked })}
        />
        Trộn câu hỏi
      </label>
      <label className="flex items-center gap-2 py-1">
        <input
          type="checkbox"
          checked={options.shuffleOptions}
          onChange={(e) => onChange({ ...options, shuffleOptions: e.target.checked })}
        />
        Trộn lựa chọn
      </label>
    </fieldset>
  );
}

export function isValidExamExportOptions({
  startCode = 101,
  variantCount,
}: ExamExportOptions): boolean {
  return (
    Number.isSafeInteger(startCode) &&
    startCode >= 1 &&
    startCode <= MAX_EXAM_START_CODE &&
    Number.isInteger(variantCount) &&
    variantCount >= 1 &&
    variantCount <= MAX_EXAM_VARIANTS
  );
}

export function ExamDocxButton({
  testId,
  options,
  disabled,
}: {
  testId: string;
  options: ExamExportOptions;
  disabled?: boolean;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();

  async function download() {
    setLoading(true);
    setError(undefined);
    try {
      await downloadExamDocx(testId, options);
    } catch (error) {
      setError(examExportError(error));
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled}
        isLoading={loading}
        onClick={() => void download()}
      >
        Xuất DOCX
      </Button>
      {error && (
        <span role="alert" className="text-sm text-red-600">
          {error}
        </span>
      )}
    </>
  );
}
