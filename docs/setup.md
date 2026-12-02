# คู่มือตั้งค่า SET News Daily Digest

ระบบนี้รันบน GitHub Actions ทุกเช้าวันทำการ **07:23 น.** อ่านข่าวหุ้น/ETF/DR จากหน้า SET News and Alert ผ่านเบราว์เซอร์
สรุปด้วย **Gemini (`gemini-3.5-flash-lite`, free tier)** แล้วส่ง Flex Carousel เข้า LINE พร้อมปุ่มไปรายงานเต็มที่ branch `data`

## 0. ข้อควรรู้ก่อนใช้งาน (สำคัญ)
- **ไม่อ่านไฟล์แนบ**: `robots.txt` ของโดเมนไฟล์แนบ (`weblink.set.or.th`) ห้ามบอททุกชนิดยกเว้นที่ระบุ ระบบจึงเก็บลิงก์ไฟล์แนบเป็นข้อความเท่านั้น
  ข่าวที่เนื้อหาอยู่ในไฟล์ (เช่น งบการเงิน, ประกาศ DR, มติคณะกรรมการ) จะสรุปได้แค่หัวข้อและแจ้งว่า "เนื้อหาอยู่ในไฟล์แนบ — ไม่ได้อ่าน"
- **ตรวจข้อกำหนดการใช้งาน (ToS) ของ SET** ด้วยตัวคุณเองก่อนเปิดใช้งานจริง และแนะนำให้ติดต่อ SET ขอสิทธิ์อ่านไฟล์แนบ/ช่องทางข้อมูลทางการ
- ระบบไม่ปลอม User-Agent/header ไม่คัดลอก cookie ไม่เรียก API ตรง (มีเทสต์ `tests/compliance.test.js` คอยตรวจ)
- ระบบตรวจ `robots.txt` ทุกรอบ **ทั้งหน้ารายการข่าวและหน้ารายละเอียด** ถ้าถูกห้ามขึ้นมา ระบบจะหยุดและแจ้งเตือน

## 1. Gemini API key (ฟรี)
1. เข้า https://aistudio.google.com/apikey แล้วสร้าง API key
2. เก็บเป็น GitHub Secret ชื่อ `GEMINI_API_KEY` (ข้อ 3)
3. free tier เพียงพอสำหรับระบบนี้ (วันละไม่กี่สิบคำขอ) — ไม่มีค่าใช้จ่าย Claude API และไม่ต้องติดตั้ง SDK
4. ถ้าไม่ใส่ key ระบบยังรันได้ในโหมด `--dry-run --no-ai` (ใช้ข้อความตัดตอนจากต้นฉบับแทนบทสรุป)

## 2. สร้าง LINE Official Account และ Messaging API
LINE Notify ปิดบริการแล้ว ต้องใช้ Messaging API
1. สร้าง LINE Official Account ที่ https://manager.line.biz/
2. เปิดใช้ Messaging API ที่ Settings > Messaging API (เลือก Provider)
3. ที่ https://developers.line.biz/console/ เปิด Channel ของคุณ แท็บ **Messaging API** > ออก **Channel access token (long-lived)** → นี่คือ `LINE_CHANNEL_ACCESS_TOKEN`
4. แท็บ **Basic settings** เลื่อนลงหา **Your user ID** → นี่คือ `LINE_USER_ID`
5. สแกน QR code ของบัญชี OA เพื่อเพิ่มเป็นเพื่อนด้วยบัญชี LINE ของคุณเอง (ไม่เช่นนั้น push ไม่ถึง)
6. ตรวจโควตาข้อความของแผนที่ใช้อยู่ใน OA Manager (แผนฟรีจำกัดจำนวนข้อความต่อเดือน; ระบบนี้ส่ง **1 ข้อความ/วัน** เพราะใช้ Flex Carousel)

## 3. ตั้งค่า GitHub
Settings > Secrets and variables > Actions
- Secrets: `GEMINI_API_KEY`, `LINE_CHANNEL_ACCESS_TOKEN`, `LINE_USER_ID`
- Variable (เมื่อพร้อมเปิดใช้งานจริง): `DIGEST_ENABLED` = `true`

หมายเหตุ: GitHub รัน `schedule` จาก **default branch** เท่านั้น ต้อง merge โค้ดเข้า default branch ก่อนจึงจะรันอัตโนมัติ
ตารางเวลา: `23 0 * * 1-5` (UTC) = **07:23 น. เวลาไทย** วันจันทร์–ศุกร์ (เลี่ยงคิวหนาแน่นที่ :00/:30)

## 4. ทดลองรัน (dry-run)
Actions > **dry-run** > Run workflow
- ไม่ส่ง LINE และไม่บันทึก state; บันทึกรายงานไปที่ branch `data` ที่ `reports/dry-run/YYYY-MM-DD.md` และ `.html` (แยกจากรายงานจริง)
- ถ้าไม่ได้ตั้ง `GEMINI_API_KEY` ระบบจะรันโดยปิด AI (ใช้ข้อความตัดตอนจากต้นฉบับแทน) เพื่อทดสอบท่อฟรี
- ใช้เวลาประมาณ 10–20 นาทีเมื่อมีข่าวเป็นร้อย (เว้นจังหวะระหว่างหน้าตามข้อกำหนด)

## 5. รันจริง
Actions > **daily-digest** > Run workflow (ครั้งแรกให้สั่งเอง) แล้วตรวจการ์ดใน LINE (สีตามหมวด, ปุ่ม "เปิดรายงานฉบับเต็ม")
หากถูกต้องจึงตั้ง `DIGEST_ENABLED=true`

## 6. รายงานเต็ม
ปุ่มในการ์ดสุดท้ายชี้ไปที่ `https://github.com/<owner>/<repo>/blob/data/reports/<วันที่>.md`
- ถ้า repo เป็น **private** ต้องล็อกอิน GitHub จึงจะเปิดได้ ถ้า **public** ใครก็อ่านรายงานได้
- ตั้งค่าอื่นได้ด้วยตัวแปร `REPORT_BASE_URL`

## 7. ปรับค่า
ตัวแปรสภาพแวดล้อม (ตั้งใน workflow ได้):
`GROUP_MIN` (5), `GROUP_SAMPLE` (3), **`SEC59_MIN` (2)** — จำนวนข่าวสรุปแบบ 59 ขั้นต่ำที่จะรวมเป็นกลุ่ม,
`MAX_DETAIL_PAGES` (150), `MAX_SUMMARY_ITEMS` (200), `MAX_INPUT_CHARS` (6000), **`MAX_OUTPUT_TOKENS` (8192)**,
`LOOKBACK_DAYS` (5), `DELAY_MS` (ขั้นต่ำ 2500), `RETRIES` (3), `DETAIL_BUDGET_MS` (20 นาที),
**`SEND_WHEN_EMPTY` (`false` = วันที่ไม่มีข่าวไม่ส่งข้อความ)**, `MODEL_DEFAULT`, `MODEL_TEMPLATE`, **`GEMINI_THINKING` (`low`; `''` = ปิด thinking)**

## 8. เมื่อมีปัญหา
- ดูล็อกที่ Actions > รันที่ล้ม > ขั้น **Send digest**
- `robots.txt now disallows …` → SET เปลี่ยนนโยบาย ระบบหยุดโดยตั้งใจ (ข้อความระบุเส้นทางที่ถูกห้าม)
- `News list did not load with the expected filters` → หน้าเว็บ SET เปลี่ยนโครงสร้าง ต้องแก้ `src/listing.js`
- `Gemini API HTTP 400 … API key not valid` → ตรวจ Secret `GEMINI_API_KEY`
- `Gemini API HTTP 429 …` → ชนเพดาน free tier ระบบ retry ให้แล้ว; ลด `MAX_SUMMARY_ITEMS` หรือรอรอบถัดไป
- LINE ส่งไม่ได้ → ตรวจ token/userId และโควตา; state จะไม่ถูกบันทึก รอบถัดไปจึงส่งซ้ำได้
- `state save attempt … failed` → git/network สะดุด ระบบลองใหม่ 3 ครั้ง; ถ้ายังไม่สำเร็จ job จะ exit 1 แต่การ์ดยังส่งออกไปแล้ว
- `อ่านรายการข่าวได้ไม่ครบ` ในการ์ดแรก → รายการบนหน้าเว็บเปลี่ยนระหว่างอ่าน ระบบจะไม่ขยับจุดเริ่มช่วงเวลา
- `รูปแบบวันที่ของข่าวบนหน้าเว็บเปลี่ยน` → SET เปลี่ยนรูปแบบวันที่ ต้องแก้ `src/news.js` ระบบหยุดแทนการส่งว่า "ไม่มีข่าวใหม่"
- รันล้มโดยอ่านหน้ารายละเอียดไม่ได้เลย → ส่งสรุปเท่าที่มีแล้ว job ล้ม state ไม่ขยับ รอบถัดไปลองใหม่
