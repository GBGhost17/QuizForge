import { createBrowserRouter } from 'react-router-dom';
import { MainLayout } from '../components/layout/MainLayout';
import { ProtectedRoute } from '../components/auth/ProtectedRoute';
import { PublicOnlyRoute } from '../components/auth/PublicOnlyRoute';
import { DashboardPage } from '../pages/DashboardPage';
import { LoginPage } from '../pages/auth/LoginPage';
import { RegisterPage } from '../pages/auth/RegisterPage';
import { ForgotPasswordPage } from '../pages/auth/ForgotPasswordPage';
import { ResetPasswordPage } from '../pages/auth/ResetPasswordPage';
import { GoogleCallbackPage } from '../pages/auth/GoogleCallbackPage';
import { PlaceholderPage } from '../pages/PlaceholderPage';
import { QuestionBanksPage } from '../pages/question-banks/QuestionBanksPage';
import { QuestionBankDetailPage } from '../pages/question-banks/QuestionBankDetailPage';
import { MarkdownImportPage } from '../pages/import/MarkdownImportPage';
import { TestsPage } from '../pages/tests/TestsPage';
import { TestEditorPage } from '../pages/tests/TestEditorPage';
import { TestDetailPage } from '../pages/tests/TestDetailPage';
import { TestPrintPage } from '../pages/tests/TestPrintPage';
import { TestSubmissionsOverviewPage } from '../pages/tests/TestSubmissionsPage';
import { JoinSessionPage } from '../pages/attempts/JoinSessionPage';
import { TakeTestPage } from '../pages/attempts/TakeTestPage';
import { AttemptSubmittedPage } from '../pages/attempts/AttemptSubmittedPage';
import { AttemptsHistoryPage } from '../pages/attempts/AttemptsHistoryPage';
import { SubmissionsPage } from '../pages/submissions/SubmissionsPage';
import { TestSubmissionsPage } from '../pages/submissions/TestSubmissionsPage';
import { SubmissionGradingPage } from '../pages/submissions/SubmissionGradingPage';
import { ResultPage } from '../pages/results/ResultPage';

export const router = createBrowserRouter([
  {
    path: '/',
    element: <MainLayout />,
    children: [
      {
        index: true,
        element: <DashboardPage />,
      },
      {
        path: 'login',
        element: (
          <PublicOnlyRoute>
            <LoginPage />
          </PublicOnlyRoute>
        ),
      },
      {
        path: 'register',
        element: (
          <PublicOnlyRoute>
            <RegisterPage />
          </PublicOnlyRoute>
        ),
      },
      {
        path: 'forgot-password',
        element: (
          <PublicOnlyRoute>
            <ForgotPasswordPage />
          </PublicOnlyRoute>
        ),
      },
      {
        path: 'reset-password',
        element: (
          <PublicOnlyRoute>
            <ResetPasswordPage />
          </PublicOnlyRoute>
        ),
      },
      {
        path: 'auth/callback',
        element: <GoogleCallbackPage />,
      },
      // Protected Routes for Creator
      {
        path: 'question-banks',
        element: (
          <ProtectedRoute>
            <QuestionBanksPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'question-banks/:id',
        element: (
          <ProtectedRoute>
            <QuestionBankDetailPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'question-banks/:id/import',
        element: (
          <ProtectedRoute>
            <MarkdownImportPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'tests',
        element: (
          <ProtectedRoute>
            <TestsPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'tests/:id',
        element: (
          <ProtectedRoute>
            <TestDetailPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'tests/:id/print',
        element: (
          <ProtectedRoute>
            <TestPrintPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'tests/:id/edit',
        element: (
          <ProtectedRoute>
            <TestEditorPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'tests/:id/submissions',
        element: (
          <ProtectedRoute>
            <TestSubmissionsOverviewPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'tests/:id/grading',
        element: (
          <ProtectedRoute>
            <TestSubmissionsPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'tests/:id/grading/:attemptId',
        element: (
          <ProtectedRoute>
            <SubmissionGradingPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'submissions',
        element: (
          <ProtectedRoute>
            <SubmissionsPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'results/:attemptId',
        element: (
          <ProtectedRoute>
            <ResultPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'import',
        element: (
          <ProtectedRoute>
            <MarkdownImportPage />
          </ProtectedRoute>
        ),
      },
      // Participant Routes
      {
        path: 'join',
        element: <JoinSessionPage />,
      },
      {
        path: 'take-test/:attemptId',
        element: (
          <ProtectedRoute>
            <TakeTestPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'attempts/:attemptId/submitted',
        element: (
          <ProtectedRoute>
            <AttemptSubmittedPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'attempts',
        element: (
          <ProtectedRoute>
            <AttemptsHistoryPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'practice',
        element: (
          <ProtectedRoute>
            <PlaceholderPage title="Tự luyện tập" />
          </ProtectedRoute>
        ),
      },
      {
        path: 'settings',
        element: (
          <ProtectedRoute>
            <PlaceholderPage title="Cài đặt tài khoản" />
          </ProtectedRoute>
        ),
      },
      {
        path: '*',
        element: (
          <PlaceholderPage
            title="Không tìm thấy trang (404)"
            description="Trang bạn đang tìm kiếm không tồn tại hoặc đã được di chuyển."
          />
        ),
      },
    ],
  },
]);
