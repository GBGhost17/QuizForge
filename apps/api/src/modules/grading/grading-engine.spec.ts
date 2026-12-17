import { gradeQuestion, normalizeShortAnswer, type GradeQuestionInput } from './grading-engine';

// Helper: minimal question fixture
const makeQ = (overrides: Partial<GradeQuestionInput> = {}): GradeQuestionInput => ({
  type: 'SINGLE_CHOICE',
  points: 2,
  options: [
    { id: 'a', text: 'Đúng', isCorrect: true, order: 0 },
    { id: 'b', text: 'Sai', isCorrect: false, order: 1 },
  ],
  multipleChoiceScoring: 'EXACT_MATCH',
  ...overrides,
});

// ---------------------------------------------------------
// SINGLE_CHOICE
// ---------------------------------------------------------
describe('gradeQuestion — SINGLE_CHOICE', () => {
  it('awards full points for correct answer', () => {
    const r = gradeQuestion(makeQ(), { selectedOptionIds: ['a'] });
    expect(r.score).toBe(2);
    expect(r.isCorrect).toBe(true);
    expect(r.isAutoGraded).toBe(true);
    expect(r.needsManualReview).toBe(false);
  });

  it('awards zero for wrong answer', () => {
    const r = gradeQuestion(makeQ(), { selectedOptionIds: ['b'] });
    expect(r.score).toBe(0);
    expect(r.isCorrect).toBe(false);
  });

  it('awards zero for empty selection', () => {
    const r = gradeQuestion(makeQ(), { selectedOptionIds: [] });
    expect(r.score).toBe(0);
    expect(r.isCorrect).toBe(false);
  });
});

// ---------------------------------------------------------
// TRUE_FALSE
// ---------------------------------------------------------
describe('gradeQuestion — TRUE_FALSE', () => {
  const tf = makeQ({
    type: 'TRUE_FALSE',
    options: [
      { id: 'true', text: 'Đúng', isCorrect: true, order: 0 },
      { id: 'false', text: 'Sai', isCorrect: false, order: 1 },
    ],
  });

  it('correct → full points', () => {
    expect(gradeQuestion(tf, { selectedOptionIds: ['true'] }).score).toBe(2);
  });

  it('wrong → zero', () => {
    expect(gradeQuestion(tf, { selectedOptionIds: ['false'] }).score).toBe(0);
  });
});

// ---------------------------------------------------------
// MULTIPLE_CHOICE — EXACT_MATCH
// ---------------------------------------------------------
describe('gradeQuestion — MULTIPLE_CHOICE EXACT_MATCH', () => {
  const mc = makeQ({
    type: 'MULTIPLE_CHOICE',
    points: 4,
    options: [
      { id: 'a', text: 'A', isCorrect: true, order: 0 },
      { id: 'b', text: 'B', isCorrect: true, order: 1 },
      { id: 'c', text: 'C', isCorrect: false, order: 2 },
    ],
    multipleChoiceScoring: 'EXACT_MATCH',
  });

  it('exact correct set → full points', () => {
    expect(gradeQuestion(mc, { selectedOptionIds: ['a', 'b'] }).score).toBe(4);
  });

  it('missing one correct → zero', () => {
    expect(gradeQuestion(mc, { selectedOptionIds: ['a'] }).score).toBe(0);
  });

  it('extra wrong choice → zero', () => {
    expect(gradeQuestion(mc, { selectedOptionIds: ['a', 'b', 'c'] }).score).toBe(0);
  });

  it('no selection → zero', () => {
    expect(gradeQuestion(mc, { selectedOptionIds: [] }).score).toBe(0);
  });
});

// ---------------------------------------------------------
// MULTIPLE_CHOICE — PARTIAL_CREDIT
// ---------------------------------------------------------
describe('gradeQuestion — MULTIPLE_CHOICE PARTIAL_CREDIT', () => {
  const mc = makeQ({
    type: 'MULTIPLE_CHOICE',
    points: 4,
    options: [
      { id: 'a', text: 'A', isCorrect: true, order: 0 },
      { id: 'b', text: 'B', isCorrect: true, order: 1 },
      { id: 'c', text: 'C', isCorrect: false, order: 2 },
    ],
    multipleChoiceScoring: 'PARTIAL_CREDIT',
  });

  it('all correct → full points', () => {
    const r = gradeQuestion(mc, { selectedOptionIds: ['a', 'b'] });
    expect(r.score).toBe(4);
    expect(r.isCorrect).toBe(true);
  });

  it('1 correct of 2, 0 wrong → 50% = 2 pts', () => {
    const r = gradeQuestion(mc, { selectedOptionIds: ['a'] });
    expect(r.score).toBe(2);
  });

  it('1 correct + 1 wrong → (1-1)/2 = 0 pts', () => {
    const r = gradeQuestion(mc, { selectedOptionIds: ['a', 'c'] });
    expect(r.score).toBe(0);
  });

  it('only wrong → clamped to 0', () => {
    const r = gradeQuestion(mc, { selectedOptionIds: ['c'] });
    expect(r.score).toBe(0);
  });

  it('no selection → 0 pts', () => {
    expect(gradeQuestion(mc, { selectedOptionIds: [] }).score).toBe(0);
  });

  it('rounds to 2 decimal places', () => {
    // 2 correct + 1 wrong of 3 → (2-1)/3 * 3 = 1.000
    const q = makeQ({
      type: 'MULTIPLE_CHOICE',
      points: 3,
      options: [
        { id: 'a', text: 'A', isCorrect: true, order: 0 },
        { id: 'b', text: 'B', isCorrect: true, order: 1 },
        { id: 'c', text: 'C', isCorrect: true, order: 2 },
        { id: 'd', text: 'D', isCorrect: false, order: 3 },
      ],
      multipleChoiceScoring: 'PARTIAL_CREDIT',
    });
    const r = gradeQuestion(q, { selectedOptionIds: ['a', 'b', 'd'] }); // 2 correct - 1 wrong / 3
    // (2-1)/3 * 3 = 1.00
    expect(r.score).toBe(1);
  });
});

// ---------------------------------------------------------
// SHORT_ANSWER
// ---------------------------------------------------------
describe('gradeQuestion — SHORT_ANSWER', () => {
  const sa = makeQ({
    type: 'SHORT_ANSWER',
    points: 2,
    options: [],
    acceptedAnswers: ['Hà Nội', 'Ha Noi', 'HANOI'],
    caseSensitive: false,
  });

  it('exact match (case-insensitive) → full points', () => {
    expect(gradeQuestion(sa, { textAnswer: 'hà nội' }).score).toBe(2);
  });

  it('accepted variant → full points', () => {
    expect(gradeQuestion(sa, { textAnswer: '  Ha Noi  ' }).score).toBe(2);
  });

  it('wrong answer → zero', () => {
    expect(gradeQuestion(sa, { textAnswer: 'Hồ Chí Minh' }).score).toBe(0);
  });

  it('no acceptedAnswers → needs manual review', () => {
    const q = makeQ({ type: 'SHORT_ANSWER', options: [] });
    const r = gradeQuestion(q, { textAnswer: 'anything' });
    expect(r.needsManualReview).toBe(true);
    expect(r.isAutoGraded).toBe(false);
  });

  it('case-sensitive comparison works', () => {
    const q = makeQ({
      type: 'SHORT_ANSWER',
      options: [],
      acceptedAnswers: ['Hà Nội'],
      caseSensitive: true,
    });
    expect(gradeQuestion(q, { textAnswer: 'hà nội' }).score).toBe(0);
    expect(gradeQuestion(q, { textAnswer: 'Hà Nội' }).score).toBe(2);
  });
});

// ---------------------------------------------------------
// ESSAY
// ---------------------------------------------------------
describe('gradeQuestion — ESSAY', () => {
  it('always needs manual review', () => {
    const q = makeQ({ type: 'ESSAY', options: [] });
    const r = gradeQuestion(q, { textAnswer: 'Bài luận dài...' });
    expect(r.needsManualReview).toBe(true);
    expect(r.isAutoGraded).toBe(false);
    expect(r.score).toBe(0);
  });
});

// ---------------------------------------------------------
// normalizeShortAnswer
// ---------------------------------------------------------
describe('normalizeShortAnswer', () => {
  it('trims whitespace', () => {
    expect(normalizeShortAnswer('  hello  ', false)).toBe('hello');
  });

  it('collapses multiple spaces', () => {
    expect(normalizeShortAnswer('hello   world', false)).toBe('hello world');
  });

  it('lowercases when caseSensitive=false', () => {
    expect(normalizeShortAnswer('HÀ NỘI', false)).toBe('hà nội');
  });

  it('preserves Vietnamese diacritics', () => {
    expect(normalizeShortAnswer('Phở bò', false)).toBe('phở bò');
  });

  it('applies NFC normalization', () => {
    // 'ă' có thể biểu diễn nhiều cách trong Unicode
    const composed = 'ă'; // NFC
    const decomposed = 'a\u0306'; // NFD
    expect(normalizeShortAnswer(decomposed, false)).toBe(normalizeShortAnswer(composed, false));
  });

  it('preserves case when caseSensitive=true', () => {
    expect(normalizeShortAnswer('HÀ NỘI', true)).toBe('HÀ NỘI');
  });
});
