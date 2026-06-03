# Digi Club Bot

Qarsildoq Jujachalar loyihasi uchun Telegram CRM + Kupon + Referal + Rozigrish MVP bot.

## Funksiyalar

### Mijoz
- Kontakt yuboradi
- Ism familiya yozadi
- Kuponlarini ko'radi
- Referal link oladi
- Rozigrish ma'lumotlarini ko'radi

### Admin
- Sotuv kiritadi
- Bot avtomatik kupon hisoblaydi
- Statistika ko'radi
- Mijozlar bazasini ko'radi
- Barcha mijozlarga xabar yuboradi

## Kupon qoidasi

3 800 000 so'm = 1 kupon

Formula:

Math.floor(summa / 3800000)

Misol:

15 150 000 so'm = 3 kupon
15 199 000 so'm = 3 kupon
15 200 000 so'm = 4 kupon

## O'rnatish

```bash
npm install
npm start