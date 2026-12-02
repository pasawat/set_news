# NOTES — SET News Daily Digest (บริบทสำหรับเริ่มงานต่อ)

อัปเดตล่าสุด **2026-12-02** (เวอร์ชัน 0.2.0) · repo `pasawat/set_news` มี 2 branch: **`main`** (default; โค้ดทั้งหมด) และ `data` (ระบบเขียนรายงาน/state/fixture เอง — ห้ามลบ) · GitHub `pasawat` · คุยภาษาไทย

## 1. เป้าหมาย
สรุปข่าวตลาดหลักทรัพย์ไทย (หุ้น, ETF, DR) จาก **หน้า SET News and Alert เท่านั้น**
`https://www.set.or.th/th/market/news-and-alert/news` แล้วส่งสรุปสั้นเข้า LINE ทุกเช้าวันทำการ **07:23 น.** เป็น Flex Carousel พร้อมปุ่มไปรายงานเต็มใน repo
"เอาแต่เนื้อ ไม่เอาน้ำ" ข้อเท็จจริงจากข่าวเท่านั้น ไม่ใส่ความเห็น ไม่ใช้ข้อมูลแหล่งอื่น ใช้ส่วนตัว (1 คน)
**ธีมสี = Modern Financial Theme** (ไม่ใช้ธีมองค์กรเดิมแล้ว): navy `#1B365D`, teal `#006D77`, green `#2E7D32`, red `#C62828` — ดู §5

## 2. สถานะ (2026-12-02)
- **ทดสอบ 188/188 ผ่าน** (`npm test`, Node 22) — เพิ่มชุดเทสต์ Gemini client, Flex carousel, การรวมกลุ่มสรุปแบบ 59, การตรวจ robots ของ `newsdetails`, retry ของ state
- เปลี่ยนผู้ให้บริการ AI: **Claude → Gemini `gemini-3.5-flash-lite`** ผ่าน REST ตรง (ไม่ใช้ SDK, ไม่มี dependency `@anthropic-ai/sdk` แล้ว) ใช้ **free tier** → ไม่มีค่าใช้จ่าย API
- ยังไม่เคยรันจริงครบวงจร: การเรียก Gemini ด้วย key จริง และการส่ง LINE/Flex (ทดสอบกับตัวจำลองเท่านั้น)
- ยังไม่ได้ตั้ง secret `GEMINI_API_KEY` บน GitHub (ผู้ใช้ต้องทำ) — `DIGEST_ENABLED` ยังไม่เปิด

## 3. กฎที่ห้ามละเมิด (spec §3) — มีเทสต์ `tests/compliance.test.js` คุม
- **ห้ามอ่าน/ดาวน์โหลดไฟล์แนบจาก `weblink.set.or.th`**: robots.txt ของโดเมนนั้น `User-agent: * / Disallow: /` เก็บลิงก์เป็นข้อความเท่านั้น
- **ห้ามปลอมตัว**: ไม่ตั้ง User-Agent/header, ไม่คัดลอก cookie, ไม่เรียก `/api/...` ตรง, ไม่ปลอมเป็นบอท OpenAI ใช้ Playwright เป็นผู้เข้าชมปกติ อ่านจาก response ที่หน้าเว็บโหลดเอง
- เปิดเฉพาะหน้า `.../news` และ `.../newsdetails` (ตัวกัน `isSetNewsUrl`); เว้น ≥ 2.5 วินาทีต่อหน้า
- **ตรวจ robots.txt ทุกรอบทั้งสองเส้นทาง** (`news` + `newsdetails`) ด้วยการ fetch ครั้งเดียว; ผิดข้อใดข้อหนึ่ง → หยุด
- `src/gemini.js` เป็นโมดูลเดียวที่เรียก HTTPS เอง (ไปที่ `generativelanguage.googleapis.com`) และห้ามเอ่ยถึง set.or.th — มีเทสต์คุม
- ผู้ใช้ต้องตรวจ ToS ของ SET เอง และควรติดต่อ SET ขอสิทธิ์อ่านไฟล์แนบ/ช่องทางทางการ

## 4. ข้อค้นพบจากเว็บจริง (วัดบน GitHub runner)
- รหัสประเภทหลักทรัพย์ที่หน้าเว็บใช้: หุ้น `S`, ETF `L`, DR `X`
- เปิด URL `...news?source=company&securityType=S,L,X&fromDate=YYYY-MM-DD&toDate=YYYY-MM-DD` แล้วหน้าเว็บตั้งตัวกรองเอง (วิธีที่ใช้จริง = `url-query`)
- แบ่งหน้าละ 20 รายการ ปุ่ม `aria-label="Go to next page"`; คำขอแรกคือหน้า 0; ตัวอย่าง 464 แถว = 24 หน้า
- **`id` ของข่าวไม่ unique**: ประกาศหนึ่งฉบับ (id เดียว) มีหลาย symbol (ตัวอย่าง: 1 id = DR 107 ตัว) ต้องใช้คีย์ `id|symbol` (`newsKey`) ทุกที่
- หน้ารายละเอียด: หัวข้อ `div.news .title h2` (มี `div.news` ว่างตัวหลอกมาก่อน), เนื้อหา `.card-content .raw-html` (มี `.raw-html` ของแบนเนอร์คุกกี้ด้วย), ไฟล์แนบ `a.btn-download`
- `node-html-parser`: ห้ามใส่ `pre:false` ใน `blockTextElements` (ทำเนื้อหาหาย)
- **53% ของข่าว (228/431) เนื้อหาอยู่ในไฟล์แนบเท่านั้น** → สรุปได้แค่หัวข้อ + ลิงก์
- ปริมาณจริง: ~430 แถว/วัน ส่วนใหญ่เป็น DR แบบฟอร์ม; ใช้หน้ารายละเอียดราว 141 หน้า/วัน (< เพดาน 150); dry-run เต็มใช้ ~10 นาที

## 5. สถาปัตยกรรม (`src/`)
`main.js` ประกอบ: `robots.js` (news + newsdetails) → `state.js` → `news.js`(หน้าต่างเวลา) → `listing.js`(Playwright) → `group.js`(รวม DR + **สรุปแบบ 59**) → `detail.js`(Playwright, ไม่ดาวน์โหลดไฟล์แนบ) → `summarize.js`(**Gemini**) + `numbers.js`(ตรวจตัวเลข) → `compose.js`(รายงาน MD/HTML + การ์ด LINE) → `line.js`(**Flex carousel** ≤5 การ์ด ≤4,200 ตัวอักษร/การ์ด + push) → `publish.js`(commit ไป branch `data`)
ช่วย: `gemini.js` (REST client), `retry.js` (exponential backoff + retry-after), `guards.js`, `config.js`, `no-ai.js`

**หมวดข่าวและสีการ์ด** (`group.js` `CATEGORY_ORDER`, `compose.js` `colorFor`)
| กลุ่มสี | หมวด | ใช้กับการ์ด |
|---|---|---|
| navy `#1B365D` | งบการเงิน, ประชุมผู้ถือหุ้น, ฝ่ายบริหาร, อื่นๆ (+บรรทัดสรุปภาพรวม) | ภาพรวม SET และหุ้นสามัญ |
| teal `#006D77` | NAV ETF, DR แบบฟอร์ม | DR และ ETF ต่างประเทศ |
| green `#2E7D32` | ปันผล (XD), เพิ่มทุน/M&A/สิทธิประโยชน์ | ข่าวเชิงบวก |
| red `#C62828` | สรุปแบบ 59, เตือนความเสี่ยง/เครื่องหมายตลาด | ข่าวแจ้งเตือน/ความเสี่ยง |

**การรวมกลุ่ม** (`group.js`)
- DR: หัวข้อแม่แบบเดียวกัน ≥ `GROUP_MIN` (5) → 1 กลุ่ม, อ่านเนื้อหาจริง `GROUP_SAMPLE` (3), แสดงชื่อทุกตัว
- **สรุปแบบ 59**: ทุกข่าว `แบบ 59` / `สรุปแบบ 59` (รายงานการเปลี่ยนแปลงการถือหลักทรัพย์ของผู้บริหาร) รวมเป็น **1 กลุ่มเดียว** เมื่อมี ≥ `SEC59_MIN` (2) — ลดความยาวรายงานและประหยัดโควตา AI
- หุ้น/ETF แยกรายตัว

**เอาต์พุต**
- รายงานเต็ม `reports/YYYY-MM-DD.md` + `.html` (dry-run → `reports/dry-run/`)
- LINE: Flex carousel ≤5 bubbles, การ์ดละ ≤4,200 ตัวอักษร, `altText` ≤400 — การ์ดสุดท้าย = "รายงานฉบับเต็ม" พร้อมปุ่ม `uri` ไป branch `data`
- แจ้งเตือน/วันไม่มีข่าว = ข้อความ text ธรรมดา (`pushLine`)

Workflows: `.github/workflows/dry-run.yml` (สั่งมือ ไม่ส่ง LINE; เขียนที่ `reports/dry-run/`), `daily-digest.yml` (cron **`23 0 * * 1-5`** = 07:23 น. เวลาไทย เลี่ยงคิว :30; รันเมื่อ repo variable `DIGEST_ENABLED == 'true'`; สั่งมือได้เสมอ; GitHub รัน schedule จาก default branch เท่านั้น; ตั้ง `SEND_WHEN_EMPTY=false`)
รัน/ทดสอบ: `npm ci && npm test` (Node 22); `node src/main.js --dry-run [--capture] [--no-ai]`

## 6. การตัดสินใจหลัก
- รันบน GitHub Actions (เข้า SET ได้; sandbox ของ agent เข้าไม่ได้); ส่ง LINE ผ่าน Messaging API; "วันนี้" = ข่าวตั้งแต่ปิดตลาดวันทำการก่อนหน้า 16:30 ถึงเวลารัน; ข่าวทั้งหมดไม่ตัดทิ้ง
- **AI: Gemini `gemini-3.5-flash-lite`** (free tier) ทั้ง `MODEL_DEFAULT` และ `MODEL_TEMPLATE`; `thinkingLevel: low` (`GEMINI_THINKING` ปรับได้, `''` = ปิด); `MAX_OUTPUT_TOKENS` 8192; ส่งคีย์ทาง header `x-goog-api-key` (ไม่ใส่ใน query string); retry เองใน `summarize.js` (client ยิงครั้งเดียวต่อ attempt)
- ถ้าโมเดลปฏิเสธ `thinkingConfig` (400) → client ลองใหม่โดยไม่ส่งฟิลด์นั้นแล้วจำไว้ตลอดรอบ
- **Prompt injection**: เนื้อข่าวอยู่ใน `<news_text>` และ metadata อยู่ใน `<news_meta>`; ค่าใดๆ ที่มีแท็กตัวคั่นจะถูกแทนด้วยวงเล็บเต็มความกว้าง `＜news_text＞` และตัดขึ้นบรรทัดใหม่/จำกัด 300 ตัวอักษร — กันการปิดแท็กก่อนกำหนด
- ล้มแล้วเป็นอย่างไร: รายการข่าวดึงไม่ได้/รูปแบบวันที่เปลี่ยน → แจ้ง LINE + exit 1; อ่านหน้ารายละเอียดไม่ได้เลย → ส่งสรุปเท่าที่มี exit 1 ไม่ขยับ state; LINE ล้ม → ไม่ขยับ state; รายการอ่านไม่ครบ → เตือนในการ์ดแรกและไม่ขยับจุดเริ่มช่วงเวลา
- **บันทึก state มี retry** 3 ครั้ง (backoff) — ล้มทั้ง 3 ครั้งยังส่ง LINE ได้ แต่ job exit 1
- วันไม่มีข่าวใหม่: **ไม่ส่งข้อความ** (`SEND_WHEN_EMPTY=false` ค่าเริ่มต้น)

## 7. ขั้นตอนต่อไป (ส่วนใหญ่เป็นงานของผู้ใช้)
1. สร้าง Gemini API key ที่ https://aistudio.google.com/apikey (free tier) แล้วใส่ Secret `GEMINI_API_KEY` คู่กับ `LINE_CHANNEL_ACCESS_TOKEN`, `LINE_USER_ID` (ดู `docs/setup.md`)
2. สั่ง `dry-run` 1 ครั้ง (มี key) → ตรวจรายงานใน branch `data`
3. สั่ง `daily-digest` รันมือ 1 ครั้ง → ตรวจการ์ด Flex ใน LINE, ปุ่มรายงาน, ธง "ตัวเลขยังไม่ยืนยัน" แล้วค่อยตั้ง `DIGEST_ENABLED=true`
4. ตรวจ ToS ของ SET; พิจารณาขอสิทธิ์อ่านไฟล์แนบ (ถ้าได้ ค่อยออกแบบส่วนอ่านไฟล์แนบ)
5. ตัดสินใจ: repo public/private (ลิงก์รายงานต้องล็อกอินถ้า private), วันหยุดตลาด, โควตาข้อความ LINE

## 8. Minor ที่ยังเลื่อนไว้
`loadStateText` กลืน error ทุกชนิด · เพดาน `maxSummaryItems` ไม่นับกลุ่ม · บรรทัดค่าใช้จ่ายเป็น token ยังไม่เป็นเงิน · เส้นทางสำรองใน `listing.js` กด ETF/DR โดยไม่ตรวจสถานะปุ่ม · `DetailResult.id` เก็บคีย์ ไม่ใช่ id · ไม่มี server-side fallback เมื่อโมเดลปฏิเสธ · LINE แผนฟรีจำกัด 200 ข้อความ/เดือน (ระบบใช้ 1 ข้อความ/วัน)

## 9. หมายเหตุสภาพแวดล้อม
- sandbox ของ agent เข้า `set.or.th` ไม่ได้ ทดสอบกับเว็บจริงผ่าน GitHub Actions เท่านั้น
- Node 22 ในเครื่องนี้ติดตั้งแบบ portable ที่ `/home/rakazo/node-v22.14.0-linux-x64/bin` (`export PATH=...`); ไม่มี `npm` ในระบบเดิม
- ประวัติการตัดสินใจละเอียดดูใน `git log`
