# Hướng dẫn sử dụng 9Router

> **Phiên bản:** 1.0 — Cập nhật: 2026-07-15  
> **Dành cho:** Người mới bắt đầu, không cần biết về Cloudflare Workers hay SQLite.

---

## Mục lục

1. [9Router là gì?](#1-9router-là-gì)
2. [Bắt đầu nhanh](#2-bắt-đầu-nhanh)
3. [Dashboard — Tổng quan](#3-dashboard--tổng-quan)
4. [Providers — Kết nối AI](#4-providers--kết-nối-ai)
5. [Tuyến Fallback — Định tuyến model](#5-tuyến-fallback--định-tuyến-model)
6. [API Keys — Kết nối client](#6-api-keys--kết-nối-client)
7. [Nhật ký — Debug lỗi](#7-nhật-ký--debug-lỗi)
8. [Troubleshooting](#8-troubleshooting)
9. [Bảo mật](#9-bảo-mật)
10. [Thuật ngữ cần biết](#10-thuật-ngữ-cần-biết)

---

## 1. 9Router là gì?

**9Router** là một "cửa ngõ" AI — một điểm duy nhất mà bạn dùng để gọi tất cả các dịch vụ AI (OpenAI, Anthropic, Gemini, Groq...).

### Vấn đề nó giải quyết

Bạn có thể đang dùng nhiều dịch vụ AI:
- OpenAI (GPT-4o)
- Anthropic (Claude)
- Google (Gemini)
- Groq, Together, xAI...

Mỗi dịch vụ có **API key riêng**, **URL riêng**, và **định dạng request khác nhau**. Client của bạn (Codex, Claude Desktop, script Python...) phải biết tất cả các thông tin này.

9Router gom tất cả vào **một endpoint duy nhất**:
```
https://truehieu.eu.cc/v1
```

Bạn chỉ cần **một API key** để gọi tất cả.

### Nó hoạt động như thế nào?

```
Client (Codex, Claude Desktop, curl...)
    │
    │  gửi request với model="lap-trinh"
    ▼
9Router (Cloudflare Workers)
    │
    │  tra tuyến "lap-trinh" → thử provider #1
    ▼
Provider #1 (OpenAI) → thành công ✓
    │
    │  trả kết quả
    ▼
Client nhận kết quả
```

**Nếu Provider #1 lỗi:**
```
9Router → thử Provider #2 → thử Provider #3...
```

Đây gọi là **fallback** — tự động chuyển sang phương án dự phòng.

### Tính năng chính

| Tính năng | Mô tả |
|-----------|--------|
| **Multi-API Key** | Thêm nhiều key cho cùng một provider để tăng tốc độ (RPM). Router tự động xoay key. |
| **Fallback tự động** | Thử từng provider theo thứ tự nếu provider trước lỗi. |
| **Streaming** | Hỗ trợ trả kết quả từng phần (SSE) — không phải chờ cả câu trả lời xong. |
| **Circuit cooldown** | Tạm dừng provider bị lỗi 401/403/429/5xx trong vài phút, rồi thử lại. |
| **Dashboard quản trị** | Giao diện web để quản lý providers, routes, keys và xem logs. |
| **Mã hóa key** | API key provider được mã hóa AES-256-GCM trước khi lưu. |

---

## 2. Bắt đầu nhanh

### Bước 1: Thêm Provider

Provider là dịch vụ AI mà router sẽ gọi (OpenAI, Anthropic, Gemini...).

**Cách làm:**
1. Vào **Providers** → click **Thêm provider**
2. Chọn mẫu (ví dụ: "OpenAI")
3. Nhập **API Key** của bạn
4. Click **Lưu provider**

> 💡 **Mẹo:** Chọn mẫu có sẵn để tự động điền Base URL và API format. Chỉ cần thêm API key là xong.

### Bước 2: Tạo Tuyến Fallback

Tuyến (Route) là cách bạn "đặt tên" cho một nhóm provider. Client chỉ cần biết tên tuyến, không cần biết provider nào phía sau.

**Ví dụ:** Tạo tuyến tên `coding` với 2 provider:
- Ưu tiên 1: OpenAI GPT-4o
- Ưu tiên 2: Anthropic Claude (nếu OpenAI lỗi)

**Cách làm:**
1. Vào **Tuyến fallback** → click **Tạo tuyến**
2. Đặt **Tên:** `Coding`
3. Đặt **Slug:** `coding` (đây là tên client sẽ gửi)
4. Chọn protocol: **Chat** (cho /v1/chat/completions)
5. Thêm ít nhất 1 đích (chọn provider + model)
6. Click **Lưu tuyến**

### Bước 3: Lấy Router API Key

Đây là key duy nhất bạn cần để client gọi 9Router.

**Cách làm:**
1. Vào **API keys** → click **Tạo API key**
2. Đặt tên (ví dụ: "MacBook Codex")
3. **COPY NGAY** — key chỉ hiện 1 lần!
4. Dán vào cấu hình client

### Bước 4: Kết nối Client

**Ví dụ với OpenAI SDK:**

```bash
# .env hoặc cấu hình client
OPENAI_BASE_URL=https://truehieu.eu.cc/v1
OPENAI_API_KEY=tr_live_... (key vừa tạo)
```

**Ví dụ với curl:**

```bash
curl https://truehieu.eu.cc/v1/chat/completions \
  -H "Authorization: Bearer tr_live_..." \
  -H "Content-Type: application/json" \
  -d '{
    "model": "coding",
    "messages": [{"role": "user", "content": "Hello"}]
  }'
```

Thay `coding` bằng slug của tuyến bạn đã tạo.

---

## 3. Dashboard — Tổng quan

Trang **Tổng quan** là "bảng điều khiển" hiển thị tình trạng hoạt động.

### Các chỉ số chính

| Chỉ số | Ý nghĩa |
|--------|---------|
| **Yêu cầu / 24h** | Tổng số API call trong 24 giờ qua |
| **Tỷ lệ thành công** | % yêu cầu nhận được phản hồi 2xx/3xx |
| **Token / 24h** | Tổng token đã xử lý |
| **Provider hoạt động** | Số provider đang bật và không trong cooldown |
| **Tuyến hoạt động** | Số tuyến đang bật |

### Biểu đồ lưu lượng

Hiển thị số yêu cầu theo từng giờ trong 24h qua. Dùng để xem giờ nào router bận nhất.

### Sức khỏe Provider

Danh sách các provider với trạng thái:
- 🟢 **Sẵn sàng** — hoạt động bình thường
- 🟡 **Cooldown** — đang tạm dừng do lỗi, sẽ thử lại sau
- 🔴 **Lỗi** — kiểm tra kết nối thất bại

### Yêu cầu gần đây

6 yêu cầu mới nhất: thời gian, tuyến, provider, trạng thái HTTP, độ trễ.

### Kết nối Router

Mẫu cấu hình cho client — click **Sao chép** để copy:
- **OpenAI SDK** — cho các client hỗ trợ OpenAI
- **Codex** — cho Codex CLI
- **Claude** — cho client Anthropic với custom base URL

---

## 4. Providers — Kết nối AI

Provider là nguồn AI mà router sẽ gửi yêu cầu đến.

### Thêm Provider mới

1. Click **Thêm provider**
2. Chọn **Mẫu provider** (ví dụ: OpenAI, Anthropic, Groq...)
3. Điền **Tên hiển thị** (ví dụ: "OpenAI chính")
4. Điền **Slug** (ví dụ: `openai-chinh`) — dùng để tham chiếu trong route
5. Điền **Base URL** (ví dụ: `https://api.openai.com/v1`)
6. Chọn **Kiểu xác thực**:
   - `Authorization: Bearer` — dùng header `Authorization: Bearer sk-...`
   - `x-api-key header` — dùng header `x-api-key`
   - `Query parameter` — thêm `?key=` vào URL
7. Điền **API Key** (hoặc để trống và quản lý ở bảng API Keys bên dưới)
8. Thêm danh sách **Models** (ví dụ: `gpt-4o`, `gpt-4o-mini`)
9. Click **Lưu provider**

### Quản lý API Keys của Provider

Mỗi provider có thể có **nhiều API key** để tăng RPM (requests per minute).

**Cách thêm key:**
1. Mở provider → scroll xuống phần **API Keys**
2. Click **Thêm key**
3. Điền key, đặt RPM limit (giới hạn request/phút cho key này)
4. Lưu

Router sẽ tự động chọn key còn available (dưới RPM limit) khi gọi API.

### Kiểm tra Provider

Click **Kiểm tra** để test kết nối. Router sẽ:
- Gửi request test đến provider
- Hiển thị độ trễ, status code, protocol
- Báo lỗi nếu không kết nối được

### Đồng bộ Models

Click **Đồng bộ** để tự động lấy danh sách models từ provider (qua `/models` endpoint).

---

## 5. Tuyến Fallback — Định tuyến Model

Tuyến (Route) là cách ánh xạ một **tên model** (slug) → **chuỗi provider** sẽ thử theo thứ tự.

### Tạo Tuyến

1. Vào **Tuyến fallback** → click **Tạo tuyến**
2. Điền **Tên tuyến** (ví dụ: "Lập trình")
3. Điền **Slug model** (ví dụ: `coding`) — đây là tên client sẽ gửi
4. Chọn **Giao thức**:
   - **Chat** — dùng `/v1/chat/completions` (OpenAI format)
   - **Responses** — dùng `/v1/responses`
   - **Messages** — dùng `/v1/messages` (Anthropic format)
   - **Embeddings** — dùng `/v1/embeddings`
5. Thêm **đích (target)** — mỗi đích là một provider + model cụ thể
6. Sắp xếp thứ tự ưu tiên bằng cách kéo thả trên canvas
7. Click **Lưu tuyến**

### Thứ tự Fallback

Router thử đích theo thứ tự từ trái sang phải:
1. Đích #1 (OpenAI GPT-4o) → nếu thành công → trả kết quả
2. Nếu lỗi → Đích #2 (Anthropic Claude) → thử lại
3. Nếu vẫn lỗi → Đích #3...

### Ví dụ thực tế

**Tuyến "coding" (Chat):**
```
REQUEST → [1] OpenAI GPT-4o → [2] Anthropic Claude → [3] Gemini Pro → RESPONSE
```

Client gọi:
```json
POST /v1/chat/completions
{
  "model": "coding",
  "messages": [{"role": "user", "content": "Write a function"}]
}
```

Router tự động:
1. Gửi đến OpenAI với model=`gpt-4o`
2. Nếu OpenAI trả 429 → gửi đến Anthropic với model=`claude-sonnet-4-0`
3. Trả kết quả đầu tiên thành công về client

### Protocol (Giao thức)

| Protocol | Endpoint | Dùng cho |
|----------|----------|----------|
| **Chat** | `/v1/chat/completions` | OpenAI-compatible clients |
| **Responses** | `/v1/responses` | OpenAI Responses API |
| **Messages** | `/v1/messages` | Anthropic Messages API |
| **Embeddings** | `/v1/embeddings` | Tạo embedding vectors |

**Lưu ý quan trọng:** Route chỉ nhận yêu cầu từ protocol đã chọn. Ví dụ: tuyến Chat chỉ nhận từ `/v1/chat/completions`, không nhận từ `/v1/messages`.

---

## 6. API Keys — Kết nối Client

Router API key là "chìa khóa" để client gọi 9Router. Mỗi key có tên, trạng thái và thời gian tạo.

### Tạo API Key

1. Vào **API keys** → click **Tạo API key**
2. Đặt tên (ví dụ: "MacBook Codex", "Server production")
3. Click **Tạo khóa**
4. **COPY NGAY** — key chỉ hiện 1 lần duy nhất!
5. Nếu mất → phải thu hồi và tạo mới

### Sử dụng API Key

**Trong code:**
```python
import openai

client = openai.OpenAI(
    base_url="https://truehieu.eu.cc/v1",
    api_key="tr_live_..."
)

response = client.chat.completions.create(
    model="coding",  # slug của tuyến
    messages=[{"role": "user", "content": "Hello"}]
)
```

**Trong curl:**
```bash
curl https://truehieu.eu.cc/v1/chat/completions \
  -H "Authorization: Bearer tr_live_..." \
  -H "Content-Type: application/json" \
  -d '{"model":"coding","messages":[{"role":"user","content":"Hello"}]}'
```

**Hoặc dùng header `X-API-Key`:**
```bash
curl https://truehieu.eu.cc/v1/chat/completions \
  -H "X-API-Key: tr_live_..." \
  -H "Content-Type: application/json" \
  -d '{"model":"coding","messages":[{"role":"user","content":"Hello"}]}'
```

### Thu hồi API Key

Click icon thùng rác bên phải key → xác nhận **Thu hồi khóa**.  
Tất cả client đang dùng key này sẽ bị từ chối ngay lập tức.

---

## 7. Nhật ký — Debug lỗi

Trang **Nhật ký** hiển thị 100 yêu cầu gần nhất đi qua router.

### Cột thông tin

| Cột | Ý nghĩa |
|-----|---------|
| **Thời gian** | Thời điểm request được gửi |
| **Request ID** | ID duy nhất của request (dùng để debug) |
| **Tuyến / model** | Tuyến được gọi và model cụ thể |
| **Provider** | Provider xử lý request |
| **HTTP** | Mã trạng thái (200, 429, 500...) |
| **Fallback** | Lượt thử thứ mấy (1 = provider chính, 2+ = fallback) |
| **Độ trễ** | Thời gian phản hồi (ms) |
| **Token** | Tổng prompt + completion tokens |

### Bộ lọc

- **Tìm kiếm:** nhập Request ID, model, provider...
- **Trạng thái:** Lọc thành công (2xx-3xx) / có lỗi (4xx-5xx)
- **Tuyến:** Lọc theo slug tuyến
- **Tự làm mới:** Tự load lại mỗi 15 giây

### Xem chi tiết

Click icon con mắt → xem đầy đủ thông tin request bao gồm:
- Request ID
- Trạng thái HTTP
- Độ trễ
- Tuyến, model, provider
- Lượt fallback
- Prompt/Completion tokens
- Mã lỗi (nếu có)

---

## 8. Troubleshooting

### Lỗi phổ biến

| Lỗi | Nguyên nhân | Cách sửa |
|------|-------------|----------|
| **401 Unauthorized** | API key sai hoặc đã thu hồi | Kiểm tra lại router API key trong cấu hình client |
| **404 Not Found** | Model slug không tồn tại | Kiểm tra slug tuyến đã tạo chưa, có bật chưa |
| **429 Too Many Requests** | Vượt giới hạn RPM | Thêm key cho provider, hoặc chờ cooldown |
| **500/502/503** | Provider upstream lỗi | Router sẽ tự động fallback sang provider khác |
| **Model not found** | Model ID không đúng | Kiểm tra tên model trong provider đã thêm đúng chưa |
| **Timeout** | Provider phản hồi quá chậm | Tăng timeout ở client, hoặc kiểm tra kết nối provider |

### Cooldown Circuit

Khi provider trả lỗi liên tục (401, 403, 429, 5xx), router sẽ:
1. Tạm dừng provider trong **cooldown** (vài phút)
2. Tự động chuyển sang provider tiếp theo trong tuyến
3. Thử lại sau cooldown kết thúc

Trạng thái cooldown hiển thị trên dashboard và danh sách provider.

### Kiểm tra Provider

Luôn click **Kiểm tra** sau khi thêm/sửa provider để đảm bảo kết nối hoạt động.

---

## 9. Bảo mật

### Những điều KHÔNG ĐƯỢC làm

- ❌ **Không commit** `.dev.vars` hoặc `.secrets.local` lên Git
- ❌ **Không chia sẻ** router API key với người khác
- ❌ **Không lưu** API key trong mã nguồn
- ❌ **Không dùng** HTTP — chỉ dùng HTTPS
- ❌ **Không gọi** localhost, 127.0.0.1, hoặc private IP làm provider URL

### Những điều CẦN làm

- ✅ **Dùng mật khẩu mạnh** cho dashboard admin
- ✅ **Xoay key định kỳ** — tạo key mới, thu hồi key cũ
- ✅ **Rate-limit** — thêm nhiều key cho provider thay vì tăng RPM trên 1 key
- ✅ **Monitor logs** — kiểm tra nhật ký để phát hiện lạm dụng

### Cách mã hóa hoạt động

| Loại key | Cách lưu |
|----------|----------|
| **Router API key** | Chỉ lưu SHA-256 hash trong D1. Key gốc chỉ hiện 1 lần khi tạo. |
| **Provider API key** | Mã hóa AES-256-GCM trước khi lưu D1. Key gốc không bao giờ được trả về dashboard. |

---

## 10. Thuật ngữ cần biết

| Thuật ngữ | Giải thích đơn giản |
|-----------|---------------------|
| **Router** | 9Router — điểm duy nhất bạn gọi thay vì gọi từng provider |
| **Provider** | Dịch vụ AI (OpenAI, Anthropic, Gemini...) |
| **Route / Tuyến** | Tên gọi thay thế cho nhóm provider + thứ tự fallback |
| **Slug** | Tên ngắn của route, dùng trong trường `model` khi gọi API |
| **Fallback** | Tự động chuyển sang provider khác khi provider hiện tại lỗi |
| **RPM** | Requests Per Minute — số request tối đa trong 1 phút |
| **API Key** | Chìa khóa để xác thực với dịch vụ |
| **Router API Key** | Chìa khóa dùng để gọi 9Router (không phải key của OpenAI/Anthropic) |
| **Model** | Tên cụ thể của AI model (gpt-4o, claude-sonnet-4-0...) |
| **Protocol** | Loại API endpoint (Chat, Messages, Responses, Embeddings) |
| **Cooldown** | Thời gian tạm dừng provider khi nó bị lỗi liên tục |
| **Streaming** | Trả kết quả từng phần thay vì chờ cả câu trả lời xong |
| **D1** | Database của Cloudflare (SQLite trên cloud) |
| **Worker** | Code chạy trên Cloudflare Edge — backend của 9Router |

---

## Cần giúp đỡ thêm?

- **Dashboard:** Hover chuột vào icon ℹ️ (chấm than xanh) bên cạnh các trường để xem hướng dẫn.
- **Bắt đầu:** Trang **Tổng quan** có section "Bắt đầu nhanh" với 3 bước hướng dẫn.
- **Chào mừng:** Lần đầu đăng nhập sẽ có banner chào mừng với 3 bước cơ bản.

---

*Hướng dẫn này được viết cho người mới bắt đầu. Nếu bạn cần hỗ trợ kỹ thuật sâu hơn, xem [README.md](../README.md) hoặc liên hệ admin.*
