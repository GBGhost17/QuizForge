# QuizForge — Deployment Guide

Tài liệu triển khai production cho QuizForge (API NestJS + Web React/Vite + PostgreSQL). Phạm vi: stage S10.

## 1. Yêu cầu hệ thống

- Node.js 22 LTS, pnpm 10 (`corepack enable`).
- PostgreSQL 16 (Docker Compose hoặc managed instance).
- HTTPS termination ở tầng reverse proxy (nginx/Caddy/cloud load balancer) — API không tự terminate TLS.

## 2. Biến môi trường

Sao chép `.env.example` và điền giá trị production. Các biến bắt buộc trong production:

| Biến | Bắt buộc | Ghi chú |
| --- | --- | --- |
| `DATABASE_URL` | Có | PostgreSQL connection string; dùng user riêng cho app. |
| `JWT_SECRET` | Có | ≥32 ký tự, không phải placeholder/dev secret. API fail-fast khi thiếu. |
| `NODE_ENV` | Có | Đặt `production`. |
| `GOOGLE_CLIENT_ID` | Khi bật OAuth | Bắt buộc trong production. |
| `GOOGLE_CLIENT_SECRET` | Khi bật OAuth | Bắt buộc trong production. |
| `GOOGLE_CALLBACK_URL` | Khi bật OAuth | Phải là URL `https://`, không trỏ localhost/loopback. |
| `FRONTEND_URL` | Khuyến nghị | Origin của web app để CORS/OAuth redirect. |

Quy tắc bảo mật:

- **Không** commit `.env`; file này đã nằm trong `.gitignore`.
- Secret chỉ được đặt qua env của host/container, không nhúng vào image.
- Log không chứa secret, mật khẩu hay nội dung đáp án bài làm.

Kiểm tra cấu hình trước khi deploy: API validate env lúc khởi động (`apps/api/src/config/env.ts`) và dừng ngay với lỗi dạng `NAME: reason` nếu cấu hình production không hợp lệ.

## 3. Database

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm --filter @quizforge/api prisma:migrate:deploy   # áp dụng migrations
# Tuỳ chọn, chỉ cho môi trường demo/dev:
pnpm --filter @quizforge/api prisma:seed
```

- Migration là additive; không có thao tác phá huỷ tự động. Trước khi chạy migration trên DB có dữ liệu thật, snapshot/backup trước.
- Kiểm tra trạng thái: `pnpm exec prisma migrate status` (trong `apps/api`).

## 4. Build & chạy

```bash
pnpm build                       # build shared-types, validation, api, web
node apps/api/dist/main.js       # API (mặc định cổng 3000)
# Web: serve apps/web/dist bằng static host hoặc nginx; trỏ /api về API.
```

Health checks:

- Liveness: `GET /api/v1/health`
- Readiness (kiểm tra DB): `GET /api/v1/health/ready`
- OpenAPI docs: `/api/docs` (nên chặn hoặc đặt basic auth ở production).

## 5. Reverse proxy (ví dụ nginx)

```nginx
server {
  listen 443 ssl;
  server_name quizforge.example.com;

  location /api/ { proxy_pass http://127.0.0.1:3000; }
  location / { root /var/www/quizforge/web/dist; try_files $uri /index.html; }
}
```

- Bật HTTPS bắt buộc; set `HSTS`.
- Giới hạn rate limit ở tầng proxy cho `/api/v1/auth/*` (login/register/forgot-password).

## 6. Checklist trước khi lên production

- [ ] `JWT_SECRET` production ≥32 ký tự, không dùng lại secret dev.
- [ ] Google OAuth credentials thật + callback HTTPS (nếu bật OAuth).
- [ ] `prisma migrate deploy` thành công trên DB production; có backup gần nhất.
- [ ] Health/readiness endpoint trả `ok` sau khi khởi động.
- [ ] Không có `.env`, secret hay dữ liệu thí sinh trong repository/image.
- [ ] CORS chỉ cho phép origin của web app (`FRONTEND_URL`).
- [ ] Swagger `/api/docs` được chặn hoặc bảo vệ.
- [ ] Backup/restore PostgreSQL đã được diễn tập.

## 7. Vận hành E2E (tuỳ chọn, môi trường staging)

```bash
pnpm db:up                                        # PostgreSQL local
pnpm --filter @quizforge/api prisma:migrate:deploy
pnpm dev                                          # API + web
pnpm exec playwright install chromium             # một lần
pnpm --filter @quizforge/web test:e2e             # smoke + golden path
```

Golden path (`apps/web/e2e/golden-path.spec.ts`) yêu cầu API + web + DB đang chạy và tự đăng ký user test qua API; không phụ thuộc OAuth Google thật.