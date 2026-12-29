# QuizForge — Deployment Guide

Hướng dẫn triển khai S10 theo topology không mất phí: Cloudflare Pages + Pages Function cho web, Render Free cho API Node.js, Supabase Free cho PostgreSQL và bucket Storage riêng tư. Local dev, CI và test vẫn dùng PostgreSQL/local disk; không cần credential Supabase.

## 1. Topology và giới hạn vận hành

```text
Browser -> https://quizforge.pages.dev/api/* -> Pages Function -> https://quizforge-api.onrender.com/api/*
Browser -> Cloudflare Pages static assets
API -> Supabase Postgres transaction pooler + private Supabase Storage bucket
```

- Pages project (Git integration): Root directory `apps/web` (cùng cấp `functions/`), Build command `pnpm --dir ../.. install --frozen-lockfile && pnpm --dir ../.. --filter '@quizforge/web...' build`, Build output directory `dist`. Dấu `...` build cả workspace dependencies, gồm `@quizforge/validation`. Đặt build watch paths cho `apps/web/**`, `packages/shared-types/**`, `packages/validation/**`, và manifest/lockfile/cấu hình workspace ở root.
- Pages build variables: `NODE_VERSION=22`, `PNPM_VERSION=10.12.1`, `SKIP_DEPENDENCY_INSTALL=true` (build command tự cài ở workspace root), `VITE_API_BASE_URL=/api/v1`, `VITE_GOOGLE_OAUTH_ENABLED=false`. Function runtime binding (không phải `VITE_*`): `API_ORIGIN=https://quizforge-api.onrender.com`. Dùng môi trường riêng cho preview, không nối preview với API production. Chọn fail closed khi Functions hết quota; không áp dụng Cache Everything cho `/api/*`.
- `apps/web/public/_routes.json` chỉ đưa `/api/*` vào Functions; static assets không tốn invocation. `_redirects` chỉ có rule SPA `/* /index.html 200`; Pages áp dụng redirect kể cả khi asset tồn tại, nên kiểm tra deep link và MIME của JS/CSS trên Pages preview. Nếu rule làm hỏng static assets, bỏ rule và dùng [SPA fallback có sẵn của Pages](https://developers.cloudflare.com/pages/configuration/serving-pages/) (không thêm `404.html` ở root).
- Sau build, chạy `Get-ChildItem -LiteralPath 'apps\web\dist' -Recurse -Filter '*.map'`; kết quả phải rỗng. Kiểm tra `_redirects` và `_routes.json` nằm trong output.
- Render Free web service có 750 instance-hours/workspace/tháng, ngủ sau 15 phút không có inbound request và cold start khoảng một phút. Khi API ngủ, `AttemptExpirationWorker` không poll; lần gọi sau sẽ đánh thức API, còn deadline/grace vẫn do transaction server-side quyết định.
- [Supabase Free](https://supabase.com/pricing) có 1 GB file storage, hai project hoạt động và có thể tự pause sau khoảng một tuần ít hoạt động. [Render Free](https://render.com/docs/free) và [Pages Functions](https://developers.cloudflare.com/pages/functions/pricing/) cũng giới hạn tài nguyên/lưu lượng. Đây là cấu hình miễn phí trong giới hạn quota, không phải cam kết uptime.

## 2. API PaaS (Render Free)

Tạo Web Service Node 22 từ repository:

```text
Root directory: (để trống, dùng root repository)
Build command: corepack enable && pnpm install --frozen-lockfile --prod=false && pnpm --filter @quizforge/api prisma:generate && pnpm --filter '@quizforge/api...' build
Start command: pnpm --filter @quizforge/api start
Health check: /api/v1/health/ready
```

Production env matrix:

| Biến | Giá trị |
| --- | --- |
| `NODE_ENV` | `production` |
| `NODE_VERSION` | `22.22.0` (Node 22; cập nhật bản vá trước release theo chính sách vận hành) |
| `API_PORT` | `10000`, khớp `PORT` mặc định của Render; API đọc `API_PORT`, không đọc `PORT` |
| `DATABASE_URL` | Supabase **transaction pooler** port `6543`, ví dụ `postgresql://<db-user>.<ref>:<encoded-password>@<pooler-host>:6543/postgres?pgbouncer=true&sslmode=require` |
| `JWT_SECRET` | Secret ngẫu nhiên >=32 ký tự |
| `CORS_ORIGIN` | `https://quizforge.pages.dev` (thay bằng origin thực tế, không dấu `/` cuối) |
| `FRONTEND_URL` | `https://quizforge.pages.dev` (thay bằng origin thực tế) |
| `TRUST_PROXY` | `false` cho Render shared proxy; trade-off: các client qua cùng IP proxy dùng chung rate-limit bucket |
| `MEDIA_STORAGE_DRIVER` | `supabase` |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret server-side của Supabase; không log/không đưa vào web |
| `SUPABASE_STORAGE_BUCKET` | Tên bucket private, ví dụ `quizforge-media` |
| `GOOGLE_OAUTH_ENABLED` | `false` |
| `PASSWORD_RESET_EMAIL_ENABLED` | `false` |

Không đặt `SUPABASE_*` nếu `MEDIA_STORAGE_DRIVER=local`. Adapter local vẫn là mặc định cho máy cá nhân và CI. API phục vụ media qua `/api/v1/media/<uuid>`; không trả public URL/signed URL của Supabase. Question media giữ `public, max-age=31536000, immutable`; answer image giữ `private, no-store`.

API trả `status: ok` tại `/api/v1/health`, `status: ready` hoặc `503` tại `/api/v1/health/ready`. Swagger không đăng ký trên production. Giữ log không có token, cookie, secret, dữ liệu bài làm hoặc query string. Với `TRUST_PROXY=false`, các request cùng IP proxy chia sẻ giới hạn theo nhóm: auth 20, upload media 30, đọc media 600 và API còn lại 120 request/phút (trừ health). Không cấu hình IP proxy phỏng đoán. Đánh giá giới hạn thực tế trước khi dùng cho lớp học.

## 3. Supabase PostgreSQL

1. Tạo project Free và lấy **transaction pooler** URL cho API; thêm `pgbouncer=true` để Prisma tắt prepared statements.
2. Chạy migration bằng kết nối direct/session, không dùng transaction pooler:

```bash
DATABASE_URL="$DIRECT_URL" pnpm --filter @quizforge/api prisma:migrate:deploy
```

`DIRECT_URL` là URL port `5432`/direct database connection dùng tạm bởi operator. Không sửa `prisma/schema.prisma` để ép `DIRECT_URL` vì local/CI hiện không cần biến đó.

3. **Không chạy `prisma:seed` trên production.** Dùng seed chỉ cho DB test/dev.
4. Thiết lập backup thủ công định kỳ. Dùng `PGSERVICE`/`.pgpass` thay vì truyền mật khẩu qua tham số; service restore phải trỏ tới DB trống, tách biệt production:

```bash
pg_dump --dbname='service=quizforge_prod' --schema=public --format=custom --file=quizforge.dump
pg_restore --dbname='service=quizforge_restore' --no-owner --no-privileges --exit-on-error quizforge.dump
```

Mã hoá dump và diễn tập restore. `pg_dump` không sao lưu bytes của Storage; sao lưu bucket riêng tư riêng, giữ nguyên `storageKey` và kiểm tra đối chiếu với metadata. Supabase Free có thể pause khi ít hoạt động; theo dõi readiness sau khi unpause.

## 4. Supabase Storage private bucket

1. Supabase Dashboard → Storage → New bucket → tên `quizforge-media` (hoặc `SUPABASE_STORAGE_BUCKET`) → **Public bucket = off**. Đặt giới hạn 5 MiB và cho phép `image/png`, `image/jpeg`, `image/webp`. Không cấp quyền đọc cho `anon` hay `authenticated`.
2. Chỉ đặt `SUPABASE_SERVICE_ROLE_KEY` trên API PaaS (ưu tiên key `sb_secret_…`, hoặc legacy `service_role` JWT). Không dùng key trong Pages Function, browser, source map hoặc log.
3. Kiểm tra qua Pages: upload question/answer, public question trả đúng ảnh, public URL của answer trả `404`, người không có quyền không đọc được answer, người có quyền nhận `private, no-store` và `X-Content-Type-Options: nosniff`. Thử trực tiếp URL public của bucket bằng trình duyệt không đăng nhập: phải bị từ chối.
4. Không chuyển sang local trên filesystem tạm của Render. Khi buộc phải chuyển driver, ngừng ghi, sao chép và kiểm tra toàn bộ object theo `storageKey` về volume bền vững riêng tư, rồi chuyển driver và kiểm tra quyền qua API. Không xoá bucket/metadata. Giữ kiểm tra private answer-image từ PR #32 khi rollback; nếu bản cũ không giữ kiểm tra này, tắt media serving trước khi rollback.

## 5. Cloudflare Pages same-origin proxy

`apps/web/functions/api/[[path]].ts` chỉ chấp nhận `API_ORIGIN` HTTPS origin không có credentials/path/query/fragment, forward method/query/body và safe headers, loại hop-by-hop headers, dùng `redirect: manual` và `cf.cacheTtl=0/cacheEverything=false` để không cache API responses. Nó giữ `Set-Cookie` nhiều giá trị và passthrough origin `Cache-Control` (bao gồm `private, no-store`); lỗi cấu hình/đích không truy cập được trả JSON 500/502 không chứa secret.

Set `VITE_API_BASE_URL=/api/v1` hoặc bỏ trống (mặc định `/api/v1`); client loại trailing slash để không tạo `/api/v1/api/v1`.

## 6. Kiểm tra trước release

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build` đều pass.
- [ ] API/web/validation tests pass; API integration dùng DB tạm rồi drop.
- [ ] `apps/web/dist` không có `*.map`; `_redirects` và `_routes.json` có trong output.
- [ ] Liveness/readiness pass sau cold start; migration deploy pass trên DB backup mới.
- [ ] `GOOGLE_OAUTH_ENABLED=false` ở API, `VITE_GOOGLE_OAUTH_ENABLED=false` ở Pages; password recovery email vẫn off.
- [ ] `pnpm audit --prod --audit-level=high`: PR #39 còn `deepmerge-ts` (`GHSA-ggr8-5vv4-36mx`, Prisma CLI/config) và `zod` (`GHSA-mrhx-c7xc-m3w5`, runtime). Chạy lại audit; chặn release nếu còn high chưa sửa hoặc chưa có ngoại lệ được phê duyệt.
- [ ] Kiểm tra refresh/deep link, JS/CSS trả đúng MIME, login/refresh qua cookie, upload 5 MiB và Markdown import qua Pages preview.
- [ ] Chốt lưu giữ/xóa dữ liệu bài làm, log và backup, đồng thời diễn tập restore trên DB tách biệt trước khi nhận dữ liệu thật.
- [ ] Không có `.env`, secret, token, private answer image hoặc source map trong repository/build artifact.

Rollback ứng dụng: redeploy artifact trước đó, giữ migrations và media metadata/object keys. Rollback schema/data chỉ theo kế hoạch backup/restore đã được phê duyệt.
