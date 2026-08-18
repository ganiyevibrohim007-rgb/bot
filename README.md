# Usta Top — Telegram Bot

Ishchi va ish beruvchi zakazlarni **to'liq botdan turib** boshqarishi mumkin bo'lgan Telegram bot. Node.js >= 18 talab qilinadi (global `fetch` ishlatiladi).

## Ishga tushirish

```bash
npm install
npm run dev
```

`.env`: `BOT_TOKEN` va `MONGODB_URL` (backend bilan bir xil baza) allaqachon sozlangan.

## Kirish yoki ro'yxatdan o'tish

`/start` bosilganda (agar hisob hali ulanmagan bo'lsa) ikkita tugma chiqadi:

- **🔑 Profilga kirish** — telefon + parol orqali mavjud hisobni ulash
- **🆕 Ro'yxatdan o'tish** — yangi hisob yaratish (telefon → ism → rol → (ishchi bo'lsa) categoriya → parol → tasdiqlash)

Agar "Ro'yxatdan o'tish" bosilib, kiritilgan raqam bilan hisob allaqachon mavjud bo'lsa, bot avtomatik kirish (parol so'rash) oqimiga o'tkazadi.

Kirishda: parol saytdagi (bcrypt) parol bilan solishtiriladi — to'g'ri bo'lsa hisob ulanadi va rolga mos **asosiy menyu** ochiladi. 3 marta xato parol — jarayon bekor bo'ladi, qaytadan `/start` kerak. Agar hisob allaqachon ulangan bo'lsa, `/start` shunchaki asosiy menyuni qayta ochadi.

## Ishchi uchun menyu

- **🆕 Yangi zakazlar** — o'z categoriyasidagi hali olinmagan zakazlar. Har biri ostida **"✅ Qabul qilish"** tugmasi bor. Bu yerda **telefon va aniq manzil ko'rinmaydi**, faqat categoriya va **viloyat/shahar** ko'rinadi.
- **🔧 Jarayondagi ishlarim** — o'zi qabul qilgan, hali tugallanmagan zakazlar. Bu yerda **telefon va aniq manzil (xarita havolasi bilan) to'liq ko'rinadi**. Har biri ostida **"🏁 Ish tugadi"** tugmasi bor.
- **✅ Tugatilgan ishlarim** — tugatilgan zakazlar tarixi, to'liq ma'lumot bilan.
- **💳 To'lov holati** — oylik to'lov faolmi va muddati.
- **💰 To'lov qilish** — oylik to'lovni to'g'ridan-to'g'ri botdan amalga oshirish (tasdiqlash so'raladi, keyin 30 kunga uzaytiriladi).

Zakazni qabul qilishda bot **backenddagi bilan bir xil qoidani** tekshiradi: oylik to'lov faol bo'lishi va categoriya mos kelishi shart — aks holda rad javobi (`show_alert`) chiqadi.

Yangi zakaz yaratilganda, mos categoriyadagi ulangan ishchilarga xabar **to'g'ridan-to'g'ri "✅ Qabul qilish" tugmasi bilan** keladi — alohida "Yangi zakazlar" bo'limiga kirmasdan ham qabul qilish mumkin.

## Ish beruvchi uchun menyu

- **➕ Yangi zakaz yaratish** — bosqichma-bosqich so'raladi: nomi → narxi → tavsif → categoriya (tugmalar) → viloyat/shahar (tugmalar) → telefon → joylashuv (📍 tugma orqali, GPS avtomatik manzilga aylantiriladi) → tasdiqlash. Tasdiqlangach zakaz yaratiladi va mos categoriyadagi ishchilarga avtomatik xabar boradi.
- **🕓 Kutilayotgan zakazlarim** / **⚙️ Jarayondagi zakazlarim** / **✅ Tugagan zakazlarim** — o'z zakazlari, holati bo'yicha bo'lingan. Qabul qilingan bo'lsa qaysi ishchi olganini ham ko'rsatadi.

## Bildirishnomalar

- 🆕 Yangi zakaz yaratilganda → mos categoriyadagi ulangan ishchilarga (qabul qilish tugmasi bilan)
- ✅ Zakaz qabul qilinganda → ish beruvchiga
- 🏁 Zakaz bajarilganda → ish beruvchiga

Bu bildirishnomalar zakaz **botdan yoki saytdan** yaratilgan/qabul qilingan/tugatilganidan qat'i nazar ishlaydi (ikkalasi ham bir xil bazaga yozadi).

## Muhim

- Bot va backend **bir xil MongoDB bazasiga** ulanishi shart
- Bot va backend **alohida process** sifatida parallel ishga tushirilishi kerak
- Parol vaqtincha faqat xotirada (RAM) saqlanadi, tekshirilgach darhol o'chiriladi
- Joylashuv (manzil matni) avval BigDataCloud, ishlamasa OpenStreetMap Nominatim orqali avtomatik aniqlanadi — internet aloqasi kerak. Ikkalasi ham ishlamasa, koordinatalar raqam sifatida saqlanadi.
