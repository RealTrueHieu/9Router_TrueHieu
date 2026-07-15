# TrueHieu 9Router

AI gateway ca nhan chay tren Cloudflare Workers, duoc trien khai tai `https://truehieu.eu.cc`.

> **Moi ban moi bat dau?** Xem huong dan chi tiet tai [docs/HUONG-DAN.md](docs/HUONG-DAN.md) — giai thich bang tieng Viet, de hieu, tu buoc 1 den buoc 10.

> **Quick start:** [3 buoc don gian](#3-buoc-de-bat-dau) o phia duoi.

Du an giu lai phan cot loi cua 9Router: mot endpoint duy nhat, provider API-key, route theo alias, fallback co thu tu, cooldown khi provider loi, streaming, usage log va dashboard quan tri. Runtime duoc viet lai cho Cloudflare Workers + D1 thay vi chay Next.js/SQLite cuc bo.

## Bang doc

| Tai nguyen | Link |
|------------|------|
| 📖 Huong dan su dung (tieng Viet) | [docs/HUONG-DAN.md](docs/HUONG-DAN.md) |
| 📡 API Reference | Phia duoi |
| 🔧 Cau hinh local | Phia duoi |
| ☁️ Trien khai Cloudflare | Phia duoi |
| 🔒 Bao mat | Phia duoi |
| 💥 Nguon goc | [decolua/9router](https://github.com/decolua/9router) |

## 3 buoc de bat dau

### 1. Them Provider

Vao admin panel → **Providers** → **Them provider** → chon mau (OpenAI, Anthropic...) → them API key → **Luu**.

### 2. Tao Tuyen Fallback

Vao **Tuyen fallback** → **Tao tuyen** → dat ten va slug → chon protocol → them it nhat 1 dich (provider + model) → **Luu tuyen**.

### 3. Lay Router API Key

Vao **API keys** → **Tao API key** → copy lap (key chi hien 1 lan) → su dung trong client.

```bash
# Vi du voi curl
curl https://truehieu.eu.cc/v1/chat/completions \
  -H "Authorization: Bearer tr_live_..." \
  -H "Content-Type: application/json" \
  -d '{"model":"<slug-tuyen>","messages":[{"role":"user","content":"Hello"}]}'
```

---

- Dashboard rieng co dang nhap admin.
- Giao dien sang/toi, tu dong theo he thong lan dau va ghi nho lua chon.
- Provider presets: OpenAI, OpenRouter, Anthropic, Gemini, Groq, DeepSeek, Mistral, xAI, Together, Fireworks va custom endpoint.
- **Multi-API Key per provider** — them nhieu key cho cung mot provider de tang RPM. Router tu dong chon key dua tren rate-limit con lai trong cua so 1 phut.
- **Streaming adapter** — client goi `/v1/messages` (Anthropic format) voi `stream: true` se duoc tu dong chuyen sang OpenAI Chat Completions streaming va transform SSE real-time.
- Logo provider, setup san Base URL/auth/API format va model catalog co the dong bo tu `/models`.
- Ma hoa API key provider bang AES-256-GCM truoc khi ghi vao D1.
- Tao/revoke router API key; D1 chi luu SHA-256 hash.
- Route alias voi toi da 12 target fallback theo thu tu.
- Visual route graph de keo-tha, xem va chinh chuoi model fallback.
- Circuit cooldown cho 401/403, 429 va loi 5xx.
- Streaming SSE passthrough va thu thap usage neu provider tra usage trong stream.
- Nhat ky 30 ngay, thong ke 24 gio va tinh trang provider.
- Custom domain Cloudflare va security headers mac dinh.

## API

Base URL:

```text
https://truehieu.eu.cc/v1
```

Endpoint:

- `GET /v1/models`
- `POST /v1/chat/completions`
- `POST /v1/responses`
- `POST /v1/messages`
- `POST /v1/messages/count_tokens`
- `POST /v1/embeddings`

Xac thuc bang mot router API key tao trong dashboard:

```http
Authorization: Bearer tr_live_...
```

`X-API-Key` cung duoc chap nhan de tuong thich Anthropic client.

Model co the la slug cua route, vi du `coding`, hoac target truc tiep theo dang `provider-slug/upstream-model`.

```bash
curl https://truehieu.eu.cc/v1/chat/completions \
  -H "Authorization: Bearer tr_live_..." \
  -H "Content-Type: application/json" \
  -d '{"model":"coding","messages":[{"role":"user","content":"Hello"}]}'
```

## Multi-API Key & Rate-Limit Rotation

De vuot qua gioi han RPM cua provider (vi du NVIDIA 40 RPM), ban co the them nhieu API key cho cung mot provider. Router se:

1. Theo doi so request tren tung key trong cua so 1 phut.
2. Tu dong chon key co `requests_count < rpm_limit`.
3. Reset counter khi cua so 1 phut ket thuc.

Vi du: 3 key NVIDIA, moi key 40 RPM → tong 120 RPM.

### Cach them key

Vao admin panel → Provider → chon provider → tab **API Keys** → them key moi. Key duoc ma hoa AES-256-GCM truoc khi luu.

## Streaming Adapter (Anthropic → OpenAI)

Neu client cua ban chi ho tro Anthropic Messages API (nhu ZCode) nhung provider la OpenAI-compatible, router se tu dong:

- Chuyen `Anthropic Messages Request` → `OpenAI Chat Completions Request`.
- Chuyen `OpenAI SSE Stream` → `Anthropic SSE Stream` real-time.
- Ho tro ca streaming (`stream: true`) va non-streaming.

Vi du request Anthropic:
```json
{
  "model": "openai/gpt-oss-120b",
  "messages": [{"role": "user", "content": "Hello"}],
  "max_tokens": 96,
  "stream": true
}
```

Router se forward len NVIDIA NIM duoi dang OpenAI Chat Completions streaming va tra ve Anthropic SSE events cho client.

## Gioi han co chu dich

Router dung che do same-protocol de khong lam hong tool call hoac SSE:

- `/chat/completions` chi thu target co Chat support.
- `/responses` chi thu target co Responses support.
- `/messages` chi thu Anthropic hoac custom target khai bao endpoint tuong ung.
- `/embeddings` chi thu target co Embeddings support.

Ban cloud khong co MITM/root certificate, OAuth cookie cua IDE, local Ollama/ComfyUI, sua file config tren may, hoac spawn CLI. Cac tinh nang do can tien trinh local va khong phu hop voi Workers.

## Phat trien local

Yeu cau Node.js 20+.

```bash
npm install
npm run db:migrate:local
npm run build
npm run dev
```

Tao `.dev.vars` tu `.dev.vars.example`:

- `ADMIN_PASSWORD_HASH`: SHA-256 hex cua mat khau dashboard.
- `SESSION_SECRET`: chuoi ngau nhien de ky session.
- `ENCRYPTION_KEY`: dung 32 byte ngau nhien, ma hoa base64url.

Kiem tra:

```bash
npm test
npx tsc -p tsconfig.worker.json --noEmit
```

## Trien khai Cloudflare

```bash
npx wrangler d1 create truehieu-9router
npx wrangler d1 migrations apply truehieu-9router --remote
npx wrangler secret put ADMIN_PASSWORD_HASH
npx wrangler secret put SESSION_SECRET
npx wrangler secret put ENCRYPTION_KEY
npm run deploy
```

`wrangler.jsonc` gan Worker truc tiep vao custom domain `truehieu.eu.cc`.

## Bao mat

- Khong commit `.dev.vars` hoac `.secrets.local`.
- Mat khau admin khong duoc luu trong D1; Worker chi nhan hash qua secret.
- Session admin het han sau 12 gio va login bi rate-limit theo IP hash.
- Provider URL bat buoc HTTPS; localhost, private IPv4 va IP literal bi chan.
- Upstream redirect khong duoc tu dong follow va response headers duoc allow-list.
- Provider key khong bao gio duoc tra lai dashboard sau khi luu.
- Router API key chi hien thi mot lan luc tao.

## Nguon goc

Du an duoc thiet ke rieng cho Cloudflare va lay cam hung tu [decolua/9router](https://github.com/decolua/9router). 9Router goc duoc phat hanh theo MIT License; thong tin ban quyen duoc giu trong `LICENSE`.
