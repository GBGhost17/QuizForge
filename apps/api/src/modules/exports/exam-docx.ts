import type { ExamAnswerKeyEntry, ExamExportSource, ExamVariant } from '@quizforge/shared-types';
import {
  AlignmentType,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type ImportedXmlComponent,
} from 'docx';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { latexToOmmlElement, svgToPngBuffer } from './exam-docx-math';

const markdown = unified().use(remarkParse).use(remarkMath);

interface MarkdownNode {
  type: string;
  children?: MarkdownNode[];
  value?: string;
  lang?: string | null;
  alt?: string | null;
  ordered?: boolean | null;
  start?: number | null;
  position?: { start: { offset?: number } };
}

function* renderNodes(node: MarkdownNode): Generator<string | MarkdownNode> {
  const { type, value = '', children = [] } = node;
  switch (type) {
    case 'math':
    case 'inlineMath':
      yield node;
      break;
    case 'html':
    case 'definition':
      break;
    case 'code':
      yield node.lang?.toLowerCase() === 'svg' ? node : value;
      break;
    case 'image':
    case 'imageReference':
      yield `[Hình ảnh${node.alt ? `: ${node.alt}` : ''}]`;
      break;
    case 'break':
      yield '\n';
      break;
    case 'thematicBreak':
      yield '—';
      break;
    case 'list':
    case 'root':
    case 'listItem':
    case 'blockquote':
      for (const [index, child] of children.entries()) {
        if (index > 0) yield '\n';
        if (type === 'list') yield node.ordered ? `${(node.start ?? 1) + index}. ` : '• ';
        yield* renderNodes(child);
      }
      break;
    default:
      if (children.length) for (const child of children) yield* renderNodes(child);
      else yield value;
  }
}

function paragraphs(content: string, prefix = ''): Paragraph[] {
  const result: Paragraph[] = [];
  let runs: (TextRun | ImportedXmlComponent)[] = [];
  let text = prefix;
  function flushText() {
    if (text) runs.push(new TextRun(text));
    text = '';
  }
  function flushParagraph() {
    flushText();
    if (!runs.length) return;
    const paragraph = new Paragraph({ spacing: { after: 60 } });
    for (const run of runs) paragraph.addChildElement(run);
    result.push(paragraph);
    runs = [];
  }
  for (const node of renderNodes(markdown.parse(content))) {
    if (typeof node === 'string') {
      for (const [index, line] of node.split(/\r?\n/).entries()) {
        if (index > 0) flushParagraph();
        text += line;
      }
      continue;
    }
    const value = node.value ?? '';
    const offset = node.position?.start.offset;
    const displayMath =
      node.type === 'math' ||
      (node.type === 'inlineMath' && offset !== undefined && content.startsWith('$$', offset));
    if (node.type === 'inlineMath' && !displayMath) {
      const equation = latexToOmmlElement(value, false);
      if (equation) {
        flushText();
        runs.push(equation);
      } else text += `$${value}$`;
      continue;
    }
    flushParagraph();
    const paragraph = new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 60 } });
    if (displayMath) {
      paragraph.addChildElement(latexToOmmlElement(value, true) ?? new TextRun(`$$${value}$$`));
    } else {
      const png = svgToPngBuffer(value);
      paragraph.addChildElement(
        png
          ? new ImageRun({
              type: 'png',
              data: png,
              transformation: { width: png.readUInt32BE(16) / 2, height: png.readUInt32BE(20) / 2 },
            })
          : new TextRun('[Hình SVG: xem bản in/PDF]'),
      );
    }
    result.push(paragraph);
  }
  flushParagraph();
  return result.length ? result : [new Paragraph('')];
}

function answerParagraphs(entry: ExamAnswerKeyEntry): Paragraph[] {
  if (entry.labels.length) return [new Paragraph(entry.labels.join(', '))];
  const answers = [
    ...(entry.acceptedAnswers ?? []).flatMap((answer) => paragraphs(answer)),
    ...(entry.modelAnswer ? paragraphs(entry.modelAnswer) : []),
    ...(entry.criteria ?? []).flatMap(({ points, description }) =>
      paragraphs(description, `${points} đ — `),
    ),
  ];
  return answers.length ? answers : [new Paragraph('Chấm thủ công')];
}

export function renderExamDocx(source: ExamExportSource, variants: ExamVariant[]): Promise<Buffer> {
  const children: (Paragraph | Table)[] = [];
  for (const [index, variant] of variants.entries()) {
    children.push(
      new Paragraph({
        text: source.title,
        heading: HeadingLevel.HEADING_1,
        ...(index > 0 ? { pageBreakBefore: true } : {}),
      }),
      new Paragraph(
        `Mã đề ${variant.examCode}${source.timeLimitMinutes != null ? ` — ${source.timeLimitMinutes} phút` : ''}`,
      ),
    );
    if (source.instructions) children.push(...paragraphs(source.instructions));
    for (const question of variant.questions) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: `Câu ${question.order} (${question.points} đ)`, bold: true }),
          ],
          keepNext: true,
          spacing: { before: 160, after: 60 },
        }),
        ...paragraphs(question.prompt),
      );
      for (const option of question.options)
        children.push(...paragraphs(option.text, `${option.label}. `));
      if (question.type === 'SHORT_ANSWER' || question.type === 'ESSAY') {
        for (let line = 0; line < (question.type === 'ESSAY' ? 4 : 1); line++) {
          children.push(
            new Paragraph(
              '...............................................................................................',
            ),
          );
        }
      }
    }
  }
  const keys = variants.filter((variant) => variant.answerKey !== undefined);
  for (const [index, variant] of keys.entries()) {
    children.push(
      new Paragraph({
        text: `Đáp án — Mã đề ${variant.examCode}`,
        heading: HeadingLevel.HEADING_2,
        ...(index === 0 ? { pageBreakBefore: true } : {}),
        keepNext: true,
      }),
    );
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            tableHeader: true,
            children: ['Câu', 'Đáp án / tham khảo'].map(
              (text) => new TableCell({ children: [new Paragraph(text)] }),
            ),
          }),
          ...(variant.answerKey ?? []).map(
            (entry) =>
              new TableRow({
                children: [
                  new TableCell({ children: [new Paragraph(String(entry.order))] }),
                  new TableCell({ children: answerParagraphs(entry) }),
                ],
              }),
          ),
        ],
      }),
    );
  }
  return Packer.toBuffer(new Document({ sections: [{ children }] }));
}
