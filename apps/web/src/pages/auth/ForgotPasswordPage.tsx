import { Link } from 'react-router-dom';
import { KeyRound, ArrowLeft } from 'lucide-react';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card';

export function ForgotPasswordPage() {
  return (
    <div className="flex min-h-[80vh] items-center justify-center px-4 py-12">
      <Card className="w-full max-w-md shadow-md border-slate-200">
        <CardHeader className="space-y-1 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 mb-2">
            <KeyRound className="h-6 w-6" aria-hidden="true" />
          </div>
          <CardTitle className="text-2xl font-bold tracking-tight">Quên mật khẩu?</CardTitle>
          <CardDescription>Khôi phục mật khẩu tự động qua email chưa được bật.</CardDescription>
        </CardHeader>
        <CardContent className="text-center">
          <Link
            to="/login"
            className="inline-flex items-center text-sm font-medium text-slate-600 hover:text-indigo-600 transition-colors"
          >
            <ArrowLeft className="h-4 w-4 mr-1.5" aria-hidden="true" />
            Quay lại trang Đăng nhập
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
