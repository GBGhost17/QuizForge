import { expect, test, type Page } from '@playwright/test';

/**
 * S10 Golden Path: teacher publishes a test → student joins by code and submits →
 * teacher finalizes and releases → student sees the score and explanation.
 *
 * Prerequisites (documented in docs/DEPLOYMENT.md):
 * - PostgreSQL running (`pnpm db:up`) with migrations applied.
 * - API + web running (`pnpm dev`).
 */

const API_BASE = 'http://localhost:3000/api/v1';
const explanation = 'Adding two and two gives four.';

test.describe('S10 golden path: submissions & history', () => {
  test.use({ viewport: { width: 390, height: 844 } });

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
        explanation,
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

  async function login(page: Page, email: string) {
    await page.goto('/login');
    const emailInput = page.getByLabel(/email/i);
    const passwordInput = page.getByLabel('Mật khẩu', { exact: true });
    await emailInput.fill(email);
    await emailInput.press('Tab');
    await expect(passwordInput).toBeFocused();
    await passwordInput.fill(password);
    await page
      .locator('#main-content')
      .getByRole('button', { name: 'Đăng nhập', exact: true })
      .click();
    await expect(page.getByRole('heading', { name: /xin chào/i })).toBeVisible({ timeout: 15000 });
  }

  test('student submits, teacher releases, and student sees the published result', async ({
    page,
    browser,
  }) => {
    await login(page, studentEmail);

    // Join the session by code.
    await page.goto(`/join?code=${joinCode}`);
    await expect(page.getByRole('heading', { name: `E2E Test ${stamp}`, level: 2 })).toBeVisible();
    await page.getByRole('button', { name: /bắt đầu làm bài thi/i }).click();

    // Take-test page loads with the question.
    await expect(page.getByText('2 + 2 = ?')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(explanation, { exact: true })).toHaveCount(0);

    // Select the correct answer and submit.
    await page.getByText('4', { exact: true }).first().click();
    await page.getByRole('button', { name: 'Nộp bài', exact: true }).click();
    await page.getByRole('button', { name: 'Xác nhận nộp bài', exact: true }).click();

    await expect(page.getByRole('heading', { name: /nộp bài thi thành công/i })).toBeVisible({
      timeout: 15000,
    });
    const attemptId = new URL(page.url()).pathname.split('/')[2];
    const resultPath = `/results/${attemptId}`;

    // History shows the attempt with gated score.
    await page.goto('/attempts');
    await expect(page.getByRole('heading', { name: /lịch sử bài làm của bạn/i })).toBeVisible();
    await expect(page.getByText(`E2E Test ${stamp}`)).toBeVisible();
    await expect(page.getByText(/chưa công bố|thang 10đ/i).first()).toBeVisible();

    const teacher = await browser.newPage({ baseURL: new URL(page.url()).origin });
    try {
      await login(teacher, teacherEmail);
      await teacher.goto(`/tests/${testId}/submissions`);
      await expect(teacher.getByRole('heading', { name: 'E2E Student', level: 3 })).toBeVisible();
      await expect(teacher.getByText(/chưa công bố/i)).toBeVisible();

      await teacher.goto(`/tests/${testId}/grading`);
      await teacher
        .getByRole('row', { name: /E2E Student/ })
        .getByRole('button', { name: 'Chấm bài' })
        .click();
      await expect(teacher).toHaveURL(new RegExp(`/tests/${testId}/grading/${attemptId}$`));
      const release = teacher.getByRole('button', { name: 'Công bố bài này' });
      const finalize = teacher.getByRole('button', { name: 'Chốt điểm', exact: true });
      await expect(finalize.or(release)).toBeVisible();
      if (await finalize.isVisible()) await finalize.click();
      await expect(release).toBeVisible();

      const unpublished = page.waitForResponse((response) =>
        response.url().endsWith(`/api/v1${resultPath}`),
      );
      await page.goto(resultPath);
      expect((await unpublished).status()).toBe(400);
      await expect(page.getByRole('heading', { name: 'Kết quả chưa được công bố' })).toBeVisible({
        timeout: 10000,
      });
      await expect(page.getByText('100% điểm', { exact: true })).toHaveCount(0);
      await expect(page.getByText(explanation, { exact: true })).toHaveCount(0);

      await release.click();
      await expect(teacher.getByText('Đã công bố kết quả cho bài làm này.')).toBeVisible();
    } finally {
      await teacher.close();
    }

    const published = page.waitForResponse((response) =>
      response.url().endsWith(`/api/v1${resultPath}`),
    );
    await page.reload();
    await expect(published.then((response) => response.json())).resolves.toMatchObject({
      status: 'RELEASED',
    });
    await expect(page.getByRole('heading', { name: `E2E Test ${stamp}` })).toBeVisible();
    await expect(page.getByText('100% điểm', { exact: true })).toBeVisible();
    await expect(page.getByText('10/10 điểm', { exact: true })).toBeVisible();
    await expect(page.getByText(explanation, { exact: true })).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(390);
  });
});
