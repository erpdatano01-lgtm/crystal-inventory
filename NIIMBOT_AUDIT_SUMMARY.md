# สรุปผลการตรวจสอบระบบพิมพ์ NIIMBOT และการสร้างฉลากบาร์โค้ด

เอกสารสรุปจุดบกพร่องและแนวทางแก้ไขสำหรับการส่งต่อ (อ้างอิงจากซอร์สโค้ดปัจจุบัน ยังไม่มีการแก้ไขโค้ด)

## ข้อมูลพื้นฐานของโปรเจกต์
- **เฟรมเวิร์ก / ภาษา:** Next.js 14 (App Router, `^14.2.15`) + React 18 + TypeScript + Tailwind CSS (`package.json`)
- **การเชื่อมต่อเครื่องพิมพ์ NIIMBOT:** เขียนโปรโตคอล NIIMBOT (V4/V5/V6) เองในฝั่งเบราว์เซอร์ผ่าน **Web Bluetooth API** (`navigator.bluetooth`) และ **Web Serial API** (`navigator.serial` สำหรับ USB) ไม่ได้ใช้ไลบรารีสำเร็จรูป (`src/lib/niimbotDirectPrint.ts`)
- **ฐานข้อมูล / หลังบ้าน:** Next.js API Routes + Supabase (PostgreSQL) + Cloudflare R2 (เก็บรูป/สลิป) และใช้ `localStorage` เป็นทั้ง fallback และเก็บค่าตั้งค่าเครื่องพิมพ์/รูปแบบบาร์โค้ด

---

## 1. `src/lib/niimbotDirectPrint.ts`

### ก. สาเหตุการพิมพ์ขอบล่างขาด/แหว่ง (Bottom Cutoff) และโปรโตคอล
1. **DPI ของเครื่อง 203 DPI ไม่ถูกบังคับอัปเดตหลัง Handshake (`L485-L490`)**
   - **ปัญหา:** ตอน query printhead (`0xDC [0x03]` → `0xDE`) ถ้า `dpiFlag === 0x03` โค้ดอัปเดตทั้ง `detectedDpi = 300` และ `currentDpi = 300` แต่ถ้า `dpiFlag === 0x02` (203 DPI) โค้ดอัปเดตแค่ `detectedDpi = 203` โดยไม่เปลี่ยน `currentDpi` (ค่าเริ่มต้นคือ `300`) ทำให้ส่งบิตแมป 300 DPI (เช่น 354 dots สำหรับ 30 mm) เข้าหัวพิมพ์ 203 DPI (`8 dots/mm`) ซึ่งพิมพ์ยาวจริง ~44.25 mm จนชน Gap Sensor ที่ 30 mm และขอบล่างขาด
   - **วิธีแก้:** อัปเดต `currentDpi = 203` เมื่อ `dpiFlag === 0x02` และส่งค่า `detectedDpi` ให้ UI ซิงก์ตามฮาร์ดแวร์จริง

2. **`SetPageSize (0x13)` ส่ง `heightDots` เต็มแผ่น แต่ส่งแพ็กเก็ตแถวภาพแค่ `effectiveHeight` (`L964-L981`, `L996-L1019`, `L1063-L1130`)**
   - **ปัญหา:** โค้ดตัดแถวขาวท้ายสุดออกเหลือ `effectiveHeight` แถว และสร้างแพ็กเก็ต `0x84`/`0x85` เฉพาะช่วง `0 .. effectiveHeight - 1` แต่คำสั่ง `0x13` กลับส่ง `reportedPageHeight = Math.max(heightDots, effectiveHeight)` โดยไม่ส่งแพ็กเก็ตแถวว่าง `0x84` เติมช่วงที่เหลือ
   - **วิธีแก้:** ส่งความสูงใน `0x13` ให้ตรงกับจำนวนแถวที่ส่งจริง (ใช้ `effectiveHeight` หรือส่ง `0x84` เติมให้ครบ `reportedPageHeight`)

3. **ค่าเริ่มต้น `detectedProtocolVersion = 400` และ `currentDpi = 300` ทำให้ `isV4Protocol()` เป็น `true` ตลอด (`L75-L78`, `L94-L108`, `L551-L581`)**
   - **ปัญหา:** ตัวแปรระดับโมดูล (`detectedProtocolVersion`, `detectedModelId`, `detectedDpi`, `detectedPrintheadDots`) ถูกตั้งค่าเริ่มต้นเป็นโปรไฟล์ B21 Pro และไม่ถูก reset ใน `disconnectNiimbot()` หรือก่อน handshake ใหม่ รวมถึง `isV4Protocol()` เช็ก `currentDpi === 300` ด้วย ทำให้หาก handshake ล้มเหลวหรือสลับไปใช้เครื่อง V3/203 DPI จะยังส่งโปรโตคอล V4
   - **วิธีแก้:** Reset ค่าที่ detect ได้ใน `disconnectNiimbot()` และก่อน handshake ใหม่ทุกครั้ง และไม่ใช้ `currentDpi === 300` เพียงอย่างเดียวในการตัดสิน `isV4Protocol()`

4. **โหมดแบ่ง 2 ดวง (`slotCount === 2`) Hardcode ตำแหน่งดวงล่างไว้ที่ `1.50 cm` และเผื่อขอบล่างน้อย (`L846-L862`, `L678-L679`, `L1323`)**
   - **ปัญหา:**
     - `L854` hardcode `Math.round(1.50 * dotsPerCm)` สำหรับดวงล่าง หากใช้กับขนาดแผ่นอื่นที่ไม่ใช่ `3.0 cm` ดวงล่างจะทับหรือล้นแผ่น
     - ดวงล่างเริ่มที่ `15.0 mm` สูง `14.8 mm` ไปจบที่ `29.8 mm` และ `bottomMarginDots` เผื่อไว้เพียง `4 dots` (~0.34 mm @ 300 DPI / 0.50 mm @ 203 DPI) ทำให้หากฟีดกระดาษคลาดเคลื่อนหรือตั้ง `offsetYMm > 0` เพียง 1–2 mm บรรทัดล่างสุดจะเข้าโซนตัด/เซ็นเซอร์ทันที
     - `printNiimbotRulerTest` (`L1323`) วาดเส้นแบ่งกลางที่ `14.5 mm` ไม่ตรงกับจุดเริ่มดวงล่างจริงที่ `15.0 mm`
   - **วิธีแก้:** คำนวณ `slotTopY` แบบไดนามิกเป็น `Math.round((hCm / 2) * dotsPerCm)`, เพิ่มระยะเผื่อขอบล่าง ~1.0–1.5 mm, และปรับเส้น `midY` บนไม้บรรทัดให้ตรงกับระยะจริง

5. **บาร์โค้ดบังคับความสูงขั้นต่ำโดยไม่คำนวณ `skuY`/`bottomY` ใหม่ (`L698-L720`, `L778-L781`)**
   - **ปัญหา:** เมื่อพื้นที่เหลือน้อย (ป้ายเตี้ย 1.5 cm, เปิด `showStoreName`, `fontScale = 'lg'`, หรือที่ 203 DPI) `availableBarcodeH` อาจต่ำกว่า 25 แต่ `L703`/`L714` บังคับ `barcodeH = 25` (หรือ `30`) แล้วคำนวณ `skuY = barcodeY + barcodeH + barcodeGapDots` (`L709`) ทำให้ข้อความ SKU ไหลลงไปชนเส้นคั่น/บรรทัดล่างหรือถูก `ctx.clip()` ตัด นอกจากนี้ `bottomY` (`L699`) จองความสูงฟอนต์แค่ `1.0 * fontPx` ทั้งที่ตัวอักษรรวมหางล่าง/สระล่างสูง ~`1.15–1.2 * fontPx`
   - **วิธีแก้:** ปรับขนาดฟอนต์ลงแบบ proportional เมื่อพื้นที่จำกัด จองความสูงบรรทัดล่าง ~`1.2 * bottomRowFontH` และจำกัด `barcodeH` ไม่ให้ดัน `skuY` เกิน `dividerY - dividerGap - skuLineH`

6. **การส่งแพ็กเก็ต BLE (`maxChunk = 150`) ไม่มี Flow Control และรอจังหวะจบงานสั้นเกินเมื่อหลายก๊อปปี้ (`L594-L609`, `L1136-L1160`, `L1209-L1210`)**
   - **ปัญหา:**
     - `0x84`/`0x85` ส่งผ่าน `writeValueWithoutResponse` ที่ดีเลย์คงที่ 10 ms โดยไม่เช็กสถานะ buffer (`0xA3`) ระหว่างส่ง ทำให้แพ็กเก็ตช่วงท้ายอาจหล่นได้เมื่อบัฟเฟอร์เต็ม และ `maxChunk = 150` อาจเกิน MTU ของบางอุปกรณ์/OS
     - ลูปรอพิมพ์จบ (`L1150-L1160`) จำกัด `maxWaitIterations = Math.min(30, 8 * copies)` ถ้าสั่งพิมพ์หลายดวงจนเกินลูปจะส่ง `PrintEnd (0xF3)` ก่อนพิมพ์ครบ
     - คำสั่งตั้งค่า `0x21`/`0x23` (`L1209-L1210`) ไม่ได้ดัก `0xDB` (NACK/Error)
   - **วิธีแก้:** เช็กสถานะ `0xA3` เป็นระยะระหว่างส่งข้อมูลจำนวนมาก, ปรับ chunk size หรือ fallback เมื่อ write ไม่ผ่าน, เพิ่มเวลา/เงื่อนไขรอตามจำนวนก๊อปปี้จริง, และดัก `0xDB` ในทุกคำสั่ง

7. **ความกว้าง Canvas ถูกจำกัดที่ 48 mm แต่ส่ง `wCm = 5.0` เข้าฟังก์ชันวาด (`L810-L819`, `L868`)**
   - **ปัญหา:** `labelWidthMm` ถูก clamp ที่ `48 mm` แต่ส่ง `wCm` เดิมเข้า `drawNiimbotLabelRegion`
   - **วิธีแก้:** ส่ง `labelWidthMm / 10` แทน `wCm`

---

### ข. การเชื่อมต่อ Web Bluetooth & Web Serial
1. **ไม่ปิดการเชื่อมต่อเดิมก่อนเชื่อมใหม่ และไม่ Cleanup เมื่อหา Characteristic ไม่เจอ/เปิดพอร์ตพัง (`L318-L390`, `L509-L545`)**
   - **ปัญหา:** หากเชื่อมต่อ GATT แล้วไม่พบ `foundWriteChar` โค้ดโยน error ทันทีโดยไม่สั่ง `server.disconnect()` ทิ้ง connection ค้างไว้; ฝั่ง Web Serial หากเปิดพอร์ตแล้วล้มเหลวระหว่าง handshake ก็ไม่ release lock และไม่ `close()` พอร์ต รวมถึงไม่เรียก `disconnectNiimbot()` ก่อนเชื่อมช่องทางใหม่
   - **วิธีแก้:** เรียก `await disconnectNiimbot()` ก่อนเริ่มเชื่อมใหม่ และใส่ `try/catch` cleanup GATT/Serial เสมอเมื่อขั้นตอนเชื่อมล้มเหลว

2. **สาย USB หลุดกลางคัน (Web Serial) ไม่เคลียร์ `activeSerial` (`L520-L536`, `L256-L276`)**
   - **ปัญหา:** ลูป `reader.read()` เมื่อสายหลุดจะจับ error แล้วจบเงียบ ๆ โดยไม่ล้าง `activeSerial` และ `currentTransport` ทำให้ `getNiimbotConnectionInfo()` ยังรายงาน `connected: true`
   - **วิธีแก้:** ล้าง state ใน `finally` ของ reader loop และผูก event `navigator.serial.addEventListener('disconnect', ...)`

3. **ไม่มี Callback แจ้งเตือน UI เมื่อเครื่องหลุดการเชื่อมต่อ (`L311-L316`)**
   - **ปัญหา:** `gattserverdisconnected` ล้างแค่ตัวแปรภายในไฟล์ ไม่ได้แจ้ง React state ใน `BarcodePrintModal.tsx` และไม่ถอด listener `characteristicvaluechanged`
   - **วิธีแก้:** เพิ่มระบบ listener/callback แจ้งสถานะการเชื่อมต่อไปยัง UI และ cleanup event listeners ตอนตัดการเชื่อมต่อ

4. **การ Match Characteristic UUID ด้วย `.includes(u.slice(4, 8))` และ fallback เร็วเกิน (`L348`, `L365-L369`)**
   - **ปัญหา:** ใช้ substring 4 ตัวอักษรในการเทียบ UUID และรับ write characteristic ตัวแรกใน service ก่อนตรวจว่ามี UUID หลักของ NIIMBOT ใน service เดียวกันหรือไม่
   - **วิธีแก้:** ตรวจหา UUID ในรายการที่รู้จักให้ครบทั้ง service ก่อน แล้วค่อย fallback ไป generic write characteristic

5. **Auto-reconnect ล็อกไว้แค่ Bluetooth และยังขาดข้อความ Error ภาษาไทยสำหรับ `DOMException` (`L1180-L1183`, `L1261-L1264`, `L288-L305`)**
   - **ปัญหา:**
     - มีข้อความภาษาไทยรองรับกรณีเบราว์เซอร์ไม่รองรับ `!nav.bluetooth` / `!nav.serial` และ `!foundWriteChar` แล้ว
     - **ยังขาด** การแปล `DOMException` เช่น `NotFoundError` (ผู้ใช้กดปิดหน้าต่างเลือกเครื่อง), `NotAllowedError` / `SecurityError` (ไม่ได้อนุญาตสิทธิ์หรือไม่ได้เปิดผ่าน HTTPS/localhost), `NetworkError` (แอป NIIMBOT เดิมยึดการเชื่อมต่ออยู่/GATT หลุด)
   - **วิธีแก้:** เพิ่มฟังก์ชันแปลง `DOMException` ของ Web Bluetooth / Web Serial เป็นข้อความภาษาไทยที่แนะนำวิธีแก้ไขชัดเจน

---

## 2. `src/components/BarcodePrintModal.tsx`

1. **Stale State ของการเชื่อมต่อ & ไม่มี `isConnecting` Lock (`L80-L82`, `L137`, `L313-L346`, `L1349-L1377`)**
   - **ปัญหา:** `niimbotConn` อัปเดตเฉพาะตอนเปิด Modal, กดปุ่ม Connect/Disconnect หรือพิมพ์เสร็จ ถ้าเครื่องดับ/สายหลุดระหว่างเปิดหน้าต่าง สถานะสีเขียวยังค้างอยู่ และปุ่ม Connect ไม่มี `isConnecting` ป้องกันการกดซ้ำระหว่างเลือกอุปกรณ์
   - **วิธีแก้:** Subscribe สถานะการเชื่อมต่อจาก `niimbotDirectPrint.ts` ใน `useEffect` และเพิ่ม state `isConnecting`

2. **การซิงก์ `niimbotDpiState` กับฮาร์ดแวร์และปุ่ม "พิมพ์เทส 203 DPI" (`L319`, `L333`, `L381-L448`)**
   - **ปัญหา:** หลังเชื่อมต่อสำเร็จ โค้ดเรียก `setNiimbotDpi(niimbotDpiState)` ทับค่า DPI ที่ฮาร์ดแวร์ตรวจเจอทันทีโดยไม่อัปเดต `niimbotConn` ใหม่ และปุ่มเทส 203 DPI (`handleTestPrintNiimbot(203)`) ส่ง `dpi: 203` เฉพาะใน `options` โดยไม่เปลี่ยน `currentDpi` ภายในโมดูล
   - **วิธีแก้:** ซิงก์ DPI จากฮาร์ดแวร์เข้า UI หรือแจ้งเตือนเมื่อค่าไม่ตรงกัน และอัปเดต `setNiimbotConn(getNiimbotConnectionInfo())` หลังเปลี่ยน DPI

3. **ฟังก์ชัน Export PNG (`handleExport300DpiImage`) Hardcode `1.50 * pxPerCm` (`L946-L956`)**
   - **ปัญหา:** เหมือนฝั่ง Direct Print คือ hardcode ตำแหน่งดวงล่างไว้ที่ `1.50 cm` เมื่อ `splitSheet` เปิดอยู่
   - **วิธีแก้:** เปลี่ยนเป็น `Math.round((config.heightCm / 2) * pxPerCm)`

4. **LocalStorage (`vivida_niimbot_density`, `vivida_niimbot_dpi`) และ Side-effect ใน `useState` (`L83-L139`)**
   - **ปัญหา:**
     - `niimbotDensity` ตรวจ `val >= 1 && val <= 5` แต่ยังไม่ตรวจ `Number.isInteger(val)` (ค่าเสีย/ค่าว่างมี `try/catch` fallback เป็น `1` แล้ว)
     - `niimbotDpiState` ตรวจเฉพาะ `'203' | '300'` (ปลอดภัย) แต่เรียก `setNiimbotDpi(...)` ตรง ๆ ใน `useState` initializer (`L101`, `L106`) ซึ่งเป็น side-effect ระหว่าง render
     - `useEffect` ตอนเปิด Modal (`L133-L139`) โหลดเฉพาะ `config` ใหม่ แต่ไม่ re-sync `niimbotDensity` / `niimbotDpiState`
   - **วิธีแก้:** ย้าย `setNiimbotDpi(...)` ไปไว้ใน `useEffect` และเช็ก `Number.isInteger(val)` สำหรับ density

5. **ช่องกรอก `widthCm` / `heightCm` บังคับ Clamp ทันทีขณะพิมพ์ (`L1611-L1615`, `L1660-L1664`)**
   - **ปัญหา:** เมื่อลบเลขจนว่าง ค่า `Number(e.target.value)` เป็น `0` แล้วถูก clamp ทันทีเป็น `1` ทำให้พิมพ์แก้ไขตัวเลขลำบาก
   - **วิธีแก้:** ข้ามการ clamp ขณะค่าว่าง/ยังไม่สมบูรณ์ และค่อย validate/clamp ตอน `onBlur`

---

## 3. `src/lib/barcodeGenerator.ts`

1. **`getSavedBarcodeConfig()` ตรวจค่าจาก `vivida_barcode_config_v2` ไม่ครบทุกฟิลด์ (`L279-L299`)**
   - **ปัญหา:** มี `try/catch` กัน JSON เสีย และตรวจ `widthCm`, `heightCm`, `columnsPerRow`, `splitSheet`, `splitMode` แล้ว แต่**ยังไม่ตรวจ**:
     - `printerProfile` (`'niimbot_b21_pro' | 'easyprint_es9920ew' | 'a4_sheet'`)
     - `paperMode` (`'roll' | 'a4'`) และ `fontScale` (`'sm' | 'md' | 'lg'`)
     - ขอบเขตบน/ล่างของ `widthCm`, `heightCm`, `offsetXMm`, `offsetYMm`, `columnGapCm` (ถ้าเป็น `NaN` หรือค่าหลุดขอบ เช่น `999` จะดัน Canvas หลุดเฟรม)
     - ชนิดข้อมูล `boolean` ของ flag ต่าง ๆ และกรณี JSON parse ได้เป็น Array (`[]`) หรือ primitive
   - **วิธีแก้:** ตรวจว่าเป็น plain object (`typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)`), validate union types ทุกตัว, แปลง boolean ให้ชัดเจน และ clamp ตัวเลขทุกตัวให้อยู่ในช่วงที่รองรับ

2. **`getLabelSlotHeightCm()` ไม่หักระยะ Gap ตรงกลางเหมือน Direct Print (`L143-L146`)**
   - **ปัญหา:** Preview และ HTML/CSS print ใช้ `heightCm / 2` (`1.5 cm` สำหรับแผ่น `4×3 cm`) ขณะที่ `niimbotDirectPrint.ts` หัก `0.02 cm` เหลือ `1.48 cm` ทำให้ขอบล่างใน Preview กับงานพิมพ์จริงต่างกันเล็กน้อย
   - **วิธีแก้:** ปรับระยะปลอดภัยใน Preview และ Direct Print ให้สอดคล้องกัน
