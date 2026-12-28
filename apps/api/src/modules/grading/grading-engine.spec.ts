import { gradeQuestion, type GradeQuestionInput } from './grading-engine';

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

describe('gradeQuestion — written answers', () => {
  it.each(['SHORT_ANSWER', 'ESSAY'] as const)('%s requires manual review', (type) => {
    const r = gradeQuestion(makeQ({ type }), {});
    expect(r.needsManualReview).toBe(true);
    expect(r.isAutoGraded).toBe(false);
    expect(r.score).toBe(0);
  });
});
