import { expect, test } from '@playwright/test';

/**
 * S10 Golden Path: teacher publishes a test → student joins by code and submits →
 * teacher sees the submission (score hidden until release) → student sees history.
 *
 * Prerequisites (documented in docs/DEPLOYMENT.md):
 * - PostgreSQL running (`pnpm db:up`) with migrations applied.
 * - API + web running (`pnpm dev`).
 */

const API_BASE = 'http://localhost:3000/api/v1';

test.describe('S10 golden path: submissions & history', () => {
  const stamp = Date.now();
  const teacherEmail = `e2e.teacher.${stamp}@quizforge.local`;
  const studentEmail = `e2e.student.${stamp}@quizforge.local`;
  const password = 'E2E_StrongPass123';

  let teacherToken: string;
  let joinCode: string;
  let testId: string;

  test.beforeAll(async ({ request }) => {
    // Register users via API directly to keep the E2E deterministic.
    const teacher = await request.post(`${API_BASE}/auth/register`, {
      data: { email: teacherEmail, password, name: 'E2E Teacher' },
    });
    expect(teacher.ok()).toBeTruthy();
    teacherToken = (await teacher.json()).accessToken;

    const student = await request.post(`${API_BASE}/auth/register`, {
      data: { email: studentEmail, password, name: 'E2E Student' },
    });
    expect(student.ok()).toBeTruthy();

    // Seed a published test with one question via API so a join code exists.
    const bankRes = await request.post(`${API_BASE}/question-banks`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
      data: { title: `E2E Bank ${stamp}` },
    });
    expect(bankRes.ok()).toBeTruthy();
    const bank = await bankRes.json();

    const questionRes = await request.post(`${API_BASE}/question-banks/${bank.id}/questions`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
      data: {
        type: 'SINGLE_CHOICE',
        prompt: '2 + 2 = ?',
        difficulty: 'EASY',
        defaultPoints: 10,
        options: [
          { text: '4', isCorrect: true, order: 0 },
          { text: '5', isCorrect: false, order: 1 },
        ],
      },
    });
    expect(questionRes.ok()).toBeTruthy();
    const question = await questionRes.json();

    const testRes = await request.post(`${API_BASE}/tests`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
      data: { title: `E2E Test ${stamp}` },
    });
    expect(testRes.ok()).toBeTruthy();
    const createdTest = await testRes.json();

    const addQRes = await request.post(`${API_BASE}/tests/${createdTest.id}/questions`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
      data: { questionId: question.id, points: 10 },
    });
    expect(addQRes.ok()).toBeTruthy();

    const publishRes = await request.post(`${API_BASE}/tests/${createdTest.id}/publish`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
      data: { releaseMode: 'MANUAL' },
    });
    expect(publishRes.ok()).toBeTruthy();
    const published = await publishRes.json();
    testId = published.id;
    joinCode = published.versions[0].sessions[0].joinCode;
    expect(joinCode).toMatch(/^[A-Z0-9]{6}$/);
  });

  test('student joins by code, submits, and sees history without released score', async ({
    page,
    context,
  }) => {
    // Log in through the UI.
    await page.goto('/login');
    await page.getByLabel(/email/i).fill(studentEmail);
    await page.getByLabel(/mật khẩu/i).fill(password);
    await page
      .locator('#main-content')
      .getByRole('button', { name: 'Đăng nhập', exact: true })
      .click();
    await expect(page.getByRole('heading', { name: /xin chào/i })).toBeVisible({ timeout: 15000 });

    // Join the session by code.
    await page.goto(`/join?code=${joinCode}`);
    await expect(page.getByRole('heading', { name: `E2E Test ${stamp}`, level: 2 })).toBeVisible();
    await page.getByRole('button', { name: /bắt đầu làm bài thi/i }).click();

    // Take-test page loads with the question.
    await expect(page.getByText('2 + 2 = ?')).toBeVisible({ timeout: 15000 });

    // Select the correct answer and submit.
    await page.getByText('4', { exact: true }).first().click();
    await page
      .getByRole('button', { name: /nộp bài/i })
      .first()
      .click();

    // Confirmation dialog if present.
    const confirmButton = page.getByRole('button', { name: /xác nhận|nộp bài/i }).last();
    if (await confirmButton.isVisible().catch(() => false)) {
      await confirmButton.click();
    }

    await expect(page.getByRole('heading', { name: /nộp bài thi thành công/i })).toBeVisible({
      timeout: 15000,
    });

    // History shows the attempt with gated score.
    await page.goto('/attempts');
    await expect(page.getByRole('heading', { name: /lịch sử bài làm của bạn/i })).toBeVisible();
    await expect(page.getByText(`E2E Test ${stamp}`)).toBeVisible();
    await expect(page.getByText(/chưa công bố|thang 10đ/i).first()).toBeVisible();

    void context;
  });

  test('teacher sees the submission with hidden score before release', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel(/email/i).fill(teacherEmail);
    await page.getByLabel(/mật khẩu/i).fill(password);
    await page
      .locator('#main-content')
      .getByRole('button', { name: 'Đăng nhập', exact: true })
      .click();
    await expect(page.getByRole('heading', { name: /xin chào/i })).toBeVisible({ timeout: 15000 });

    await page.goto('/tests');
    await page.getByText(`E2E Test ${stamp}`).click();
    await expect(page.getByRole('heading', { name: `E2E Test ${stamp}` })).toBeVisible();

    // Navigate directly to the submissions route (sidebar link points to the placeholder).
    await page.goto(`/tests/${testId}/submissions`);

    // The eyebrow label is a div, not a heading; assert on the test title heading instead.
    await expect(page.getByRole('heading', { name: `E2E Test ${stamp}`, level: 1 })).toBeVisible({
      timeout: 15000,
    });
    await expect(page.getByText('Bài nộp của đề thi')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'E2E Student', level: 3 })).toBeVisible();
    await expect(page.getByText(/chưa công bố/i)).toBeVisible();
  });
});
