# QuizForge — Deployment Guide

Tài liệu triển khai production cho QuizForge (API NestJS + Web React/Vite + PostgreSQL). Phạm vi: stage S10.

## 1. Yêu cầu hệ thống

- Node.js 22 LTS, pnpm 10 (`corepack enable`).
- PostgreSQL 16 (Docker Compose hoặc managed instance).
- HTTPS termination ở tầng reverse proxy (nginx/Caddy/cloud load balancer) — API không tự terminate TLS.

## 2. Biến môi trường

Tham khảo [`.env.example`](../.env.example) để cấu hình local. Trên production, đặt biến qua môi trường của host/container; không dùng các giá trị mẫu.

| Biến | Yêu cầu production | Hành vi hiện tại |
| --- | --- | --- |
| `NODE_ENV` | Đặt `production` | Chấp nhận `development`, `test`, `production`; mặc định `development`. |
| `API_PORT` | Tuỳ chọn | Số nguyên từ 1 đến 65535; mặc định `3000`. |
| `TRUST_PROXY` | Tuỳ chọn | Mặc định `false` (bỏ qua `X-Forwarded-For`). Nếu chạy sau proxy, chỉ liệt kê các IP proxy tin cậy, phân cách bằng dấu phẩy. Không chấp nhận `true`, số hop hoặc CIDR. |
| `CORS_ORIGIN` | Bắt buộc trong production | Danh sách origin HTTPS duy nhất, phân cách bằng dấu phẩy; không chấp nhận mục trống, wildcard, host loopback, thông tin đăng nhập, path, query hay fragment. Ngoài production mặc định `http://localhost:5173`. |
| `DATABASE_URL` | Bắt buộc | Dùng tài khoản DB riêng cho app. API dừng trước khi khởi động nếu biến bị thiếu hoặc chỉ chứa khoảng trắng. |
| `MEDIA_STORAGE_DIR` | `./storage/media` (tương đối với thư mục làm việc của API) | Dùng volume lưu trữ bền vững hỗ trợ hard link; chỉ tiến trình API được ghi. Sao lưu cùng metadata PostgreSQL. Có thể thay bộ lưu trữ cục bộ bằng adapter Supabase Storage sau này. |
| `JWT_SECRET` | Bắt buộc | Ít nhất 32 ký tự; từ chối giá trị placeholder/dev. Ngoài production, auth dùng dev fallback nếu thiếu. |
| `GOOGLE_OAUTH_ENABLED` | `false` | Chỉ bật khi đã cấu hình đủ ba biến Google bên dưới. Hai endpoint Google trả `503` khi tắt. |
| `GOOGLE_CLIENT_ID` | Bắt buộc khi `GOOGLE_OAUTH_ENABLED=true` | Phải đúng định dạng Google OAuth web client ID. |
| `GOOGLE_CLIENT_SECRET` | Bắt buộc khi `GOOGLE_OAUTH_ENABLED=true` | Ít nhất 16 ký tự (`A-Z`, `a-z`, `0-9`, `_`, `-`); không dùng placeholder/dev secret. |
| `GOOGLE_CALLBACK_URL` | Bắt buộc khi `GOOGLE_OAUTH_ENABLED=true` | URL tuyệt đối tới `/api/v1/auth/google/callback`, không có thông tin đăng nhập hoặc fragment. Production yêu cầu HTTPS và cấm localhost/loopback. |
| `PASSWORD_RESET_EMAIL_ENABLED` | `false` | Launch v1 chưa có nhà cung cấp email. API từ chối khởi động nếu đặt `true`; endpoint yêu cầu khôi phục trả `503` mà không tạo token. |
| `FRONTEND_URL` | Bắt buộc trong production | URL HTTPS tuyệt đối của web app, không có thông tin đăng nhập, fragment hay host loopback. Chỉ dùng cho Google OAuth redirect, không dùng cho CORS. Ngoài production mặc định `http://localhost:5173`. |
| `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN` | Tuỳ chọn | Auth đọc riêng, mặc định lần lượt `15m` và `7d`; không thuộc schema startup. |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT` | Chỉ khi cấu hình Docker Compose | Cấu hình service PostgreSQL và cổng host; API không đọc trực tiếp các biến này. |

API chia `CORS_ORIGIN` theo dấu phẩy, bỏ khoảng trắng ở hai đầu từng mục và bật `credentials: true`. Production kiểm tra và chuẩn hoá từng origin trước khi bật CORS. Khi validation thất bại, API dừng trước khi tạo ứng dụng Nest và báo lỗi dạng `NAME: reason` mà không in giá trị env.

Web ẩn nút đăng nhập/đăng ký Google mặc định. Khi đã bật Google trên API, đặt `VITE_GOOGLE_OAUTH_ENABLED=true` trong môi trường build hoặc tệp `.env` của `apps/web` và build lại web. Không đặt Google client secret trong biến `VITE_*`.

Quy tắc bảo mật:

- **Không** commit `.env`; file này đã nằm trong `.gitignore`.
- Secret chỉ được đặt qua env của host/container, không nhúng vào image.
- Không ghi secret, mật khẩu, token, cookie, header `Authorization` hay nội dung đáp án vào log.

## 3. Database

```bash
pnpm install --frozen-lockfile
pnpm --filter @quizforge/api prisma:generate
pnpm --filter @quizforge/api prisma:migrate:deploy   # áp dụng migrations
# Tuỳ chọn, chỉ cho môi trường demo/dev:
pnpm --filter @quizforge/api prisma:seed
```

- Kiểm tra trạng thái: `pnpm --filter @quizforge/api exec prisma migrate status`. Xem lại từng migration và backup trước khi áp dụng lên DB có dữ liệu thật.

Backup và diễn tập restore với PostgreSQL client tools. Dùng `PGSERVICE`/`.pgpass` (hoặc cơ chế cấp thông tin đăng nhập của host) thay vì đưa mật khẩu lên dòng lệnh. Các tên service dưới đây cần được cấu hình trước; `quizforge_restore` phải trỏ đến một DB trống, tách biệt với production.

```bash
pg_dump --dbname='service=quizforge_prod' --format=custom --file=quizforge.dump
pg_restore --dbname='service=quizforge_restore' --no-owner --no-privileges --exit-on-error quizforge.dump
```

Mã hoá và giới hạn quyền đọc file backup. Sau khi restore, kiểm tra trạng thái migrations và readiness với API trỏ đến DB phục hồi trước khi dùng backup cho sự cố thật.

## 4. Build & chạy

```bash
pnpm build                       # build shared-types, validation, api, web
pnpm --filter @quizforge/api start  # chạy API đã build
# Web: serve apps/web/dist bằng static host hoặc nginx; trỏ /api về API.
```

API lắng nghe `0.0.0.0:API_PORT` và đặt prefix `api/v1` cho các route. Health checks:

- Liveness: `GET /api/v1/health` trả `status: ok`, không truy cập DB.
- Readiness: `GET /api/v1/health/ready` chạy `SELECT 1`; trả `status: ready` khi thành công hoặc HTTP 503 khi DB không truy cập được.
- Swagger chỉ bật ngoài production: `/api/docs`, `/api/docs-json` và `/api/docs-yaml` không được đăng ký trong production.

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
- Chỉ đặt `TRUST_PROXY` khi API chỉ nhận lưu lượng qua proxy tin cậy. Proxy biên phải ghi đè `X-Forwarded-For` bằng IP kết nối thực (ví dụ `proxy_set_header X-Forwarded-For $remote_addr;` cho một tầng nginx). Nếu không bật, các client dùng chung IP proxy sẽ dùng chung hạn mức.
- API giới hạn theo IP mỗi 60 giây: 20 request cho `/api/v1/auth/*` (gồm login, register, forgot-password, reset-password và refresh), 120 cho các route `/api/v1/*` khác. Liveness và readiness được miễn. Khi vượt hạn mức, API trả `429` và `Retry-After` (giây). Mỗi nhóm giữ tối đa 5.000 IP trong bộ nhớ, loại mục cũ nhất khi đầy. Bộ đếm không chia sẻ giữa các instance; khi mở rộng ngang, dùng giới hạn chung ở gateway hoặc bộ đếm Redis dùng chung.
- API trả `X-Request-Id`: dùng ID hợp lệ từ client (8–128 ký tự ASCII chữ, số, `.`, `_`, `-`) hoặc tạo UUID. Mỗi response hoàn tất có một dòng JSON access log với `event`, `timestamp`, `requestId`, `method`, `path` (mẫu route, không có query; `[unmatched]` nếu chưa khớp route), `statusCode`, `durationMs` và UUID `userId` nếu có. Không ghi body, header xác thực/cookie, email, token hay nội dung bài làm. Nếu bật log ở proxy, áp dụng cùng quy tắc lọc.

## 6. Checklist trước khi lên production

- [ ] `JWT_SECRET` production ≥32 ký tự, không dùng lại secret dev.
- [ ] Nếu bật Google OAuth: dùng credentials thật và callback HTTPS, đồng thời bật cờ ở cả API lẫn bản build web; `FRONTEND_URL` trỏ đến web app production.
- [ ] `prisma migrate deploy` thành công trên DB production; có backup gần nhất.
- [ ] Liveness trả `ok` và readiness trả `ready` sau khi khởi động.
- [ ] Không có `.env`, secret hay dữ liệu thí sinh trong repository/image.
- [ ] `CORS_ORIGIN` chỉ chứa các origin web HTTPS tin cậy; rate limit ở proxy đã được kiểm tra.
- [ ] Xác nhận Swagger UI và các endpoint OpenAPI không truy cập được trong production.
- [ ] Backup/restore PostgreSQL đã được diễn tập.
- [ ] Chính sách lưu giữ/xoá dữ liệu đã được phê duyệt trước khi nhận dữ liệu thật. Xác định thời hạn cho tài khoản, bài làm, log và backup, người xử lý yêu cầu xoá, và cách để bản sao hết hạn mà không làm sai lệch lịch sử chấm điểm. Chỉ dùng dữ liệu giả lập trước khi có quy trình.

## 7. Vận hành E2E

GitHub Actions chạy Chromium smoke và golden path trên PostgreSQL đã migrate và seed. Playwright khởi động API đã build và web; CI lưu report và trace khi thất bại. Chạy local với DB thử nghiệm riêng:

```bash
pnpm db:up                                        # PostgreSQL local
pnpm --filter @quizforge/api prisma:generate
pnpm --filter @quizforge/api prisma:migrate:deploy
pnpm --filter @quizforge/web exec playwright install chromium
pnpm dev                                          # API + web; giữ terminal này chạy
# Terminal khác:
pnpm --filter @quizforge/web test:e2e              # smoke + golden path
```

Golden path (`apps/web/e2e/golden-path.spec.ts`) yêu cầu API + web + DB đang chạy và tự đăng ký user test qua API; không phụ thuộc OAuth Google thật.

## 8. Quyết định còn mở trước production

- Chọn hosting cho web, API và PostgreSQL.
- Chọn và tích hợp nhà cung cấp email trước khi bật khôi phục mật khẩu tự động.
- Chốt chính sách lưu giữ/xoá dữ liệu và trách nhiệm vận hành.
- Chốt timeout khi mất kết nối, đặc biệt với bài làm không có deadline; worker hiện chỉ xử lý bài có thời điểm hết hạn. Xem [ADR-007](DECISIONS.md#adr-007--independent-attempt-expiration-processing).