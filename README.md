# SET News Daily Digest

สรุปข่าวตลาดหลักทรัพย์ไทย (หุ้น / ETF / DR) จากหน้า **SET News and Alert** แล้วส่งเป็น **LINE Flex Carousel** ทุกเช้าวันจันทร์–ศุกร์ (เริ่มรัน 07:20 น. ข้อความมักถึงราว 07:25–07:45 น. ตามจำนวนข่าว) พร้อมปุ่มไปรายงานฉบับเต็มที่ branch `data`

- AI: **Gemini `gemini-3.5-flash-lite`** (free tier) ผ่าน REST API — ไม่ต้องใช้ Claude API และไม่มี SDK ให้ติดตั้ง
- ธีมสี: **Modern Financial Theme** — navy `#1B365D`, teal `#006D77`, green `#2E7D32`, red `#C62828`
- ตั้งเวลาด้วย **cron-job.org** ยิง `workflow_dispatch` (ไม่ใช้ `schedule:` ของ GitHub เพราะยิงช้าหรือไม่ยิง)
- ทดสอบ: `npm test` (Node 22)

## ทำอะไร

1. อ่านรายการข่าว**ทุกหน้า**ของ SET News and Alert (หน้าละ 100 แถว) ตั้งแต่รอบสำเร็จล่าสุด ด้วย Playwright ในนามผู้เข้าชมปกติ (ไม่ปลอม header, ไม่เรียก API ตรง)
2. รวมกลุ่มประกาศซ้ำ: DR ตามแม่แบบหัวข้อ และ **สรุปแบบ 59** (รายงานการเปลี่ยนแปลงการถือหลักทรัพย์ของผู้บริหาร) เป็นกลุ่มเดียว
3. เปิดหน้ารายละเอียดข่าวเพื่อดึงเนื้อหา (ไม่แตะไฟล์แนบ — robots.txt ห้ามไว้)
4. สรุปด้วย Gemini ครั้งละหลายข่าว (6 ข่าว/คำขอ, ไม่เกิน 10 คำขอ/นาที) โดยบังคับกติกา: ภาษาไทย กระชับ ข้อเท็จจริงจากต้นฉบับเท่านั้น ตัวเลขต้องตรง และกัน prompt injection
5. ตรวจตัวเลขทุกตัวในบทสรุปเทียบกับต้นฉบับ ตัวที่ไม่พบ → ติดธง "ตัวเลขยังไม่ยืนยัน"
6. เขียนรายงานเต็ม (Markdown + HTML) ลง branch `data` แล้วส่ง LINE เป็น Flex Carousel ≤5 การ์ด การ์ดละ ≤4,200 ตัวอักษร พร้อมปุ่มรายงานเต็ม

ข่าวที่เนื้อหาอยู่ในไฟล์แนบเท่านั้น จะแสดงแค่หัวข้อกับลิงก์ — ถ้าอ่านรายการข่าวได้ไม่ครบ ระบบยังส่งพร้อมคำเตือนบนการ์ด และรอบถัดไปอ่านช่วงเดิมซ้ำโดยไม่ส่งข่าวเดิมซ้ำ

## สีของการ์ด LINE

| สี | หมวด |
|---|---|
| navy `#1B365D` | ภาพรวมข่าว SET และหุ้นสามัญ (งบการเงิน, ประชุมผู้ถือหุ้น, ฝ่ายบริหาร, อื่นๆ) |
| teal `#006D77` | DR และ ETF ต่างประเทศ (NAV ETF, DR แบบฟอร์ม) |
| green `#2E7D32` | สิทธิประโยชน์ / ประกาศจ่ายปันผล (XD) / ข่าวเชิงบวก |
| red `#C62828` | แจ้งเตือนความเสี่ยง / เครื่องหมายตลาดหลักทรัพย์ / สรุปแบบ 59 |

การ์ดสุดท้ายคือรายงานฉบับเต็ม (branch `data`) และมีปุ่มกดเปิดลิงก์

## เริ่มใช้

```bash
npm ci
npx playwright install chromium
npm test
node src/main.js --dry-run --no-ai   # ลองทั้งท่อโดยไม่ใช้ AI และไม่ส่ง LINE
```

ตั้งค่า Secrets (`GEMINI_API_KEY`, `LINE_CHANNEL_ACCESS_TOKEN`, `LINE_USER_ID`) และตั้ง repo variable `DIGEST_ENABLED=true` ตาม **`docs/setup.md`**
`DIGEST_ENABLED` เป็นสวิตช์หลัก: ค่าอื่นที่ไม่ใช่ `true` จะหยุด `daily-digest` ทั้งจาก cron และการกดรันเอง
บริบทการพัฒนาและข้อค้นพบจากเว็บจริงอยู่ใน **`NOTES.md`**

## โครงสร้าง

```
src/
  main.js        orchestrator: robots → listing → details → summaries → report → LINE → state
  config.js      env → config (ค่าเริ่มต้นทั้งหมดอยู่ที่นี่)
  robots.js      ตรวจ robots.txt ของ news + newsdetails
  guards.js      อนุญาตเฉพาะหน้า newsdetails ของ www.set.or.th
  listing.js     อ่านรายการข่าวผ่านเบราว์เซอร์จริง (Playwright)
  news.js        หน้าต่างเวลา, คีย์ id|symbol, dedup
  group.js       หมวดข่าว + รวมกลุ่ม DR และสรุปแบบ 59
  detail.js      อ่านหน้ารายละเอียด (ไม่ดาวน์โหลดไฟล์แนบ)
  summarize.js   prompt + กติกา + retry (Gemini)
  gemini.js      REST client ของ Gemini API
  numbers.js     ตรวจตัวเลขในบทสรุปเทียบต้นฉบับ
  compose.js     รายงาน MD/HTML + การ์ด LINE ตามกลุ่มสี
  line.js        Flex carousel + push (≤5 การ์ด, ≤4,200 ตัวอักษร/การ์ด)
  publish.js     commit ไฟล์ไป branch data
  state.js       คีย์ข่าวที่ส่งแล้ว + เวลาสำเร็จล่าสุด
  retry.js       exponential backoff + retry-after
  no-ai.js       โหมดไม่มี AI (ตัดตอนต้นฉบับ)
.github/workflows/  daily-digest.yml (cron-job.org จ.–ศ. 07:20 น.), dry-run.yml (กดเอง ไม่ส่ง LINE)
tests/              node:test + fixture HTML จริง
```

## ความเป็นส่วนตัว

repo นี้และรายงานใน branch `data` เป็น **สาธารณะ** — ห้ามใส่รายชื่อหุ้นที่ถือ ต้นทุน หรือจำนวนลงในไฟล์ใดๆ รวมถึงรายงานและ log ของ Actions (แผนการเน้นข่าวของหุ้นที่ถืออยู่ใน `NOTES.md` §7)
