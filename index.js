require("dotenv").config();

const { Telegraf, Markup, session } = require("telegraf");
const { google } = require("googleapis");

const BOT_TOKEN = process.env.BOT_TOKEN;
const ADMIN_IDS = (process.env.ADMIN_IDS || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

const SHEET_ID = process.env.GOOGLE_SHEET_ID;
const COUPON_PRICE = Number(process.env.COUPON_PRICE || 3800000);

if (!BOT_TOKEN) throw new Error("BOT_TOKEN yo'q");
if (!SHEET_ID) throw new Error("GOOGLE_SHEET_ID yo'q");

const bot = new Telegraf(BOT_TOKEN);

bot.use(session());

const auth = new google.auth.JWT({
    email: process.env.GOOGLE_CLIENT_EMAIL,
    key: (process.env.GOOGLE_PRIVATE_KEY || "").replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
});

const sheets = google.sheets({ version: "v4", auth });

const SHEETS = {
    customers: "Customers",
    purchases: "Purchases",
    coupons: "Coupons",
    referrals: "Referrals",
    broadcasts: "Broadcasts",
};

const HEADERS = {
    Customers: [
        "createdAt",
        "telegramId",
        "fullName",
        "phone",
        "refCode",
        "invitedByCode",
        "invitedByTelegramId",
        "totalPurchase",
        "totalCoupons",
        "referralRewardGiven"
    ],
    Purchases: [
        "createdAt",
        "customerTelegramId",
        "phone",
        "amount",
        "coupons",
        "adminTelegramId"
    ],
    Coupons: [
        "createdAt",
        "customerTelegramId",
        "phone",
        "coupons",
        "reason",
        "adminTelegramId"
    ],
    Referrals: [
        "createdAt",
        "referrerTelegramId",
        "newCustomerTelegramId",
        "newCustomerPhone",
        "rewardCoupons"
    ],
    Broadcasts: [
        "createdAt",
        "adminTelegramId",
        "text",
        "sent",
        "failed"
    ],
};

function isAdmin(ctx) {
    return ADMIN_IDS.includes(String(ctx.from.id));
}

function now() {
    return new Date().toLocaleString("uz-UZ", {
        timeZone: "Asia/Tashkent",
    });
}

function normalizePhone(phone) {
    if (!phone) return "";
    let p = String(phone).replace(/\D/g, "");
    if (p.startsWith("998")) return p;
    if (p.length === 9) return "998" + p;
    return p;
}

function formatMoney(num) {
    return Number(num || 0).toLocaleString("ru-RU") + " so'm";
}

function calcCoupons(amount) {
    return Math.floor(Number(amount || 0) / COUPON_PRICE);
}

function mainMenu(isAdminUser = false) {
    if (isAdminUser) {
        return Markup.keyboard([
            ["➕ Sotuv kiritish", "📊 Statistika"],
            ["👥 Mijozlar", "📢 Xabar yuborish"],
            ["🎁 Rozigrish"],
        ]).resize();
    }

    return Markup.keyboard([
        ["🎟 Mening kuponlarim", "👥 Referal linkim"],
        ["🎁 Rozigrishlar", "📢 Aksiyalar"],
        ["📞 Aloqa"],
    ]).resize();
}

async function getRows(sheetName) {
    const res = await sheets.spreadsheets.values.get({
        spreadsheetId: SHEET_ID,
        range: `${sheetName}!A:Z`,
    });

    return res.data.values || [];
}

async function appendRow(sheetName, row) {
    await sheets.spreadsheets.values.append({
        spreadsheetId: SHEET_ID,
        range: `${sheetName}!A:Z`,
        valueInputOption: "USER_ENTERED",
        requestBody: {
            values: [row],
        },
    });
}

async function updateRow(sheetName, rowIndex, row) {
    await sheets.spreadsheets.values.update({
        spreadsheetId: SHEET_ID,
        range: `${sheetName}!A${rowIndex}:Z${rowIndex}`,
        valueInputOption: "USER_ENTERED",
        requestBody: {
            values: [row],
        },
    });
}

async function ensureSheets() {
    const meta = await sheets.spreadsheets.get({
        spreadsheetId: SHEET_ID,
    });

    const existing = meta.data.sheets.map((s) => s.properties.title);

    for (const name of Object.keys(HEADERS)) {
        if (!existing.includes(name)) {
            await sheets.spreadsheets.batchUpdate({
                spreadsheetId: SHEET_ID,
                requestBody: {
                    requests: [
                        {
                            addSheet: {
                                properties: {
                                    title: name,
                                },
                            },
                        },
                    ],
                },
            });
        }

        const rows = await getRows(name);
        if (!rows.length) {
            await appendRow(name, HEADERS[name]);
        }
    }
}

function rowToCustomer(row, index) {
    return {
        rowIndex: index + 1,
        createdAt: row[0] || "",
        telegramId: row[1] || "",
        fullName: row[2] || "",
        phone: row[3] || "",
        refCode: row[4] || "",
        invitedByCode: row[5] || "",
        invitedByTelegramId: row[6] || "",
        totalPurchase: Number(row[7] || 0),
        totalCoupons: Number(row[8] || 0),
        referralRewardGiven: row[9] || "NO",
        raw: row,
    };
}

async function getAllCustomers() {
    const rows = await getRows(SHEETS.customers);
    return rows.slice(1).map((row, i) => rowToCustomer(row, i + 1));
}

async function findCustomerByTelegramId(telegramId) {
    const customers = await getAllCustomers();
    return customers.find((c) => String(c.telegramId) === String(telegramId));
}

async function findCustomerByPhone(phone) {
    const normalized = normalizePhone(phone);
    const customers = await getAllCustomers();
    return customers.find((c) => normalizePhone(c.phone) === normalized);
}

async function findCustomerByRefCode(refCode) {
    const customers = await getAllCustomers();
    return customers.find((c) => String(c.refCode) === String(refCode));
}

function makeRefCode(telegramId) {
    return `DIGI${String(telegramId).slice(-6)}`;
}

async function saveNewCustomer({ telegramId, fullName, phone, invitedByCode, invitedByTelegramId }) {
    const refCode = makeRefCode(telegramId);

    await appendRow(SHEETS.customers, [
        now(),
        telegramId,
        fullName,
        phone,
        refCode,
        invitedByCode || "",
        invitedByTelegramId || "",
        0,
        0,
        "NO",
    ]);
}

async function updateCustomerTotals(customer, addPurchase, addCoupons) {
    const updated = [
        customer.createdAt,
        customer.telegramId,
        customer.fullName,
        customer.phone,
        customer.refCode,
        customer.invitedByCode,
        customer.invitedByTelegramId,
        Number(customer.totalPurchase || 0) + Number(addPurchase || 0),
        Number(customer.totalCoupons || 0) + Number(addCoupons || 0),
        customer.referralRewardGiven || "NO",
    ];

    await updateRow(SHEETS.customers, customer.rowIndex, updated);
}

async function markReferralRewardGiven(customer) {
    const updated = [
        customer.createdAt,
        customer.telegramId,
        customer.fullName,
        customer.phone,
        customer.refCode,
        customer.invitedByCode,
        customer.invitedByTelegramId,
        customer.totalPurchase,
        customer.totalCoupons,
        "YES",
    ];

    await updateRow(SHEETS.customers, customer.rowIndex, updated);
}

async function addCouponsToCustomer(customer, coupons, reason, adminId = "") {
    if (coupons <= 0) return;

    await appendRow(SHEETS.coupons, [
        now(),
        customer.telegramId,
        customer.phone,
        coupons,
        reason,
        adminId,
    ]);

    await updateCustomerTotals(customer, 0, coupons);
}

async function addPurchase({ customer, amount, adminId }) {
    const coupons = calcCoupons(amount);

    await appendRow(SHEETS.purchases, [
        now(),
        customer.telegramId,
        customer.phone,
        amount,
        coupons,
        adminId,
    ]);

    await appendRow(SHEETS.coupons, [
        now(),
        customer.telegramId,
        customer.phone,
        coupons,
        "Xarid uchun kupon",
        adminId,
    ]);

    await updateCustomerTotals(customer, amount, coupons);

    const freshCustomer = await findCustomerByTelegramId(customer.telegramId);

    if (
        freshCustomer &&
        freshCustomer.invitedByTelegramId &&
        freshCustomer.referralRewardGiven !== "YES"
    ) {
        const referrer = await findCustomerByTelegramId(freshCustomer.invitedByTelegramId);

        if (referrer) {
            await addCouponsToCustomer(referrer, 1, "Referal orqali yangi mijoz", adminId);

            const freshNewCustomer = await findCustomerByTelegramId(customer.telegramId);
            await addCouponsToCustomer(freshNewCustomer, 1, "Referal orqali birinchi xarid", adminId);

            await appendRow(SHEETS.referrals, [
                now(),
                referrer.telegramId,
                freshNewCustomer.telegramId,
                freshNewCustomer.phone,
                1,
            ]);

            await markReferralRewardGiven(freshNewCustomer);

            try {
                await bot.telegram.sendMessage(
                    referrer.telegramId,
                    `🎉 Tabriklaymiz!\n\nSiz taklif qilgan mijoz birinchi xarid qildi.\nSizga +1 kupon qo'shildi.`
                );
            } catch (e) { }

            try {
                await bot.telegram.sendMessage(
                    freshNewCustomer.telegramId,
                    `🎉 Tabriklaymiz!\n\nReferal orqali birinchi xaridingiz uchun sizga +1 qo'shimcha kupon berildi.`
                );
            } catch (e) { }
        }
    }

    return coupons;
}

async function requireRegistered(ctx) {
    const customer = await findCustomerByTelegramId(ctx.from.id);

    if (!customer) {
        await ctx.reply(
            "Digi Club'ga kirish uchun avval ro'yxatdan o'ting.",
            Markup.keyboard([
                [Markup.button.contactRequest("📞 Kontakt yuborish")],
            ]).resize()
        );
        return null;
    }

    return customer;
}

bot.start(async (ctx) => {
    const payload = ctx.startPayload || "";
    const exists = await findCustomerByTelegramId(ctx.from.id);

    if (exists) {
        return ctx.reply(
            `Assalomu alaykum, ${exists.fullName}!\n\nDigi Club panelingiz tayyor.`,
            mainMenu(isAdmin(ctx))
        );
    }

    ctx.session = ctx.session || {};
    ctx.session.invitedByCode = payload || "";

    let invitedByTelegramId = "";

    if (payload) {
        const referrer = await findCustomerByRefCode(payload);
        if (referrer && String(referrer.telegramId) !== String(ctx.from.id)) {
            invitedByTelegramId = referrer.telegramId;
        }
    }

    ctx.session.invitedByTelegramId = invitedByTelegramId;

    await ctx.reply(
        "Assalomu alaykum! 👋\n\nDigi Club'ga xush kelibsiz.\n\nRo'yxatdan o'tish uchun telefon raqamingizni yuboring.",
        Markup.keyboard([
            [Markup.button.contactRequest("📞 Kontakt yuborish")],
        ]).resize()
    );
});

bot.on("contact", async (ctx) => {
    const phone = normalizePhone(ctx.message.contact.phone_number);

    if (String(ctx.message.contact.user_id) !== String(ctx.from.id)) {
        return ctx.reply("Iltimos, faqat o'zingizning kontaktingizni yuboring.");
    }

    const existsByPhone = await findCustomerByPhone(phone);
    if (existsByPhone) {
        return ctx.reply(
            "Bu telefon raqam allaqachon ro'yxatdan o'tgan.",
            mainMenu(isAdmin(ctx))
        );
    }

    ctx.session = ctx.session || {};
    ctx.session.registrationPhone = phone;
    ctx.session.step = "WAIT_FULL_NAME";

    await ctx.reply(
        "Yaxshi. Endi ism familiyangizni yozing.\n\nMasalan: Aziz Shavkatov",
        Markup.removeKeyboard()
    );
});

bot.hears("🎟 Mening kuponlarim", async (ctx) => {
    const customer = await requireRegistered(ctx);
    if (!customer) return;

    await ctx.reply(
        `🎟 Sizning kuponlaringiz: ${customer.totalCoupons} ta\n\n🛒 Jami xarid: ${formatMoney(customer.totalPurchase)}`
    );
});

bot.hears("👥 Referal linkim", async (ctx) => {
    const customer = await requireRegistered(ctx);
    if (!customer) return;

    const me = await bot.telegram.getMe();
    const link = `https://t.me/${me.username}?start=${customer.refCode}`;

    await ctx.reply(
        `👥 Sizning referal havolangiz:\n\n${link}\n\nDo'stingiz shu link orqali kirib birinchi xarid qilsa:\n\n🎟 Sizga +1 kupon\n🎟 Do'stingizga +1 kupon`
    );
});

bot.hears("🎁 Rozigrishlar", async (ctx) => {
    await ctx.reply(
        `🎁 Qarsildoq Jujachalar rozigrishi\n\nHar 3 800 000 so'm xarid = 1 kupon\n\nOyiga 3 ta rozigrish:\n\n1️⃣ 300$ sovrin\n2️⃣ 500$ sovrin\n3️⃣ 700$ sovrin`
    );
});

bot.hears("📢 Aksiyalar", async (ctx) => {
    await ctx.reply("📢 Yangi aksiyalar shu yerda e'lon qilinadi.");
});

bot.hears("📞 Aloqa", async (ctx) => {
    await ctx.reply("📞 Digi World aloqa: +998 XX XXX XX XX\n📍 Manzil: Buxoro");
});

bot.hears("➕ Sotuv kiritish", async (ctx) => {
    if (!isAdmin(ctx)) return;

    ctx.session = {};
    ctx.session.step = "ADMIN_WAIT_PHONE";

    await ctx.reply("Mijoz telefon raqamini kiriting:\n\nMasalan: 998901234567");
});

bot.hears("📊 Statistika", async (ctx) => {
    if (!isAdmin(ctx)) return;

    const customers = await getAllCustomers();
    const purchasesRows = await getRows(SHEETS.purchases);
    const purchases = purchasesRows.slice(1);

    const totalSales = purchases.reduce((sum, row) => sum + Number(row[3] || 0), 0);
    const totalCoupons = customers.reduce((sum, c) => sum + Number(c.totalCoupons || 0), 0);

    await ctx.reply(
        `📊 Statistika\n\n👥 Mijozlar: ${customers.length} ta\n🛒 Sotuvlar: ${purchases.length} ta\n💵 Jami savdo: ${formatMoney(totalSales)}\n🎟 Jami kuponlar: ${totalCoupons} ta`
    );
});

bot.hears("👥 Mijozlar", async (ctx) => {
    if (!isAdmin(ctx)) return;

    const customers = await getAllCustomers();
    const top = customers
        .sort((a, b) => Number(b.totalPurchase) - Number(a.totalPurchase))
        .slice(0, 10);

    if (!top.length) return ctx.reply("Hali mijozlar yo'q.");

    const text = top
        .map((c, i) => {
            return `${i + 1}. ${c.fullName}\n📞 ${c.phone}\n💵 ${formatMoney(c.totalPurchase)}\n🎟 ${c.totalCoupons} kupon`;
        })
        .join("\n\n");

    await ctx.reply(`👥 TOP mijozlar:\n\n${text}`);
});

bot.hears("📢 Xabar yuborish", async (ctx) => {
    if (!isAdmin(ctx)) return;

    ctx.session = {};
    ctx.session.step = "ADMIN_WAIT_BROADCAST";

    await ctx.reply("Yuboriladigan xabar matnini yozing:");
});

bot.action("CONFIRM_BROADCAST", async (ctx) => {
    if (!isAdmin(ctx)) return;

    const text = ctx.session?.broadcastText;
    if (!text) return ctx.reply("Xabar topilmadi.");

    await ctx.answerCbQuery();
    await ctx.editMessageText("📢 Xabar yuborish boshlandi...");

    const customers = await getAllCustomers();
    let sent = 0;
    let failed = 0;

    for (const customer of customers) {
        if (ADMIN_IDS.includes(String(customer.telegramId))) continue;

        try {
            await bot.telegram.sendMessage(customer.telegramId, text);
            sent++;
            await new Promise((r) => setTimeout(r, 40));
        } catch (e) {
            failed++;
        }
    }

    await appendRow(SHEETS.broadcasts, [
        now(),
        ctx.from.id,
        text,
        sent,
        failed,
    ]);

    ctx.session = {};

    await ctx.reply(`✅ Xabar yuborildi.\n\nYuborildi: ${sent}\nXatolik: ${failed}`);
});

bot.action("CANCEL_BROADCAST", async (ctx) => {
    if (!isAdmin(ctx)) return;

    ctx.session = {};
    await ctx.answerCbQuery();
    await ctx.editMessageText("❌ Xabar yuborish bekor qilindi.");
});

bot.on("text", async (ctx) => {
    ctx.session = ctx.session || {};

    if (ctx.session.step === "WAIT_FULL_NAME") {
        const fullName = ctx.message.text.trim();

        if (fullName.length < 3) {
            return ctx.reply("Ism familiyani to'g'ri kiriting.");
        }

        const phone = ctx.session.registrationPhone;

        await saveNewCustomer({
            telegramId: ctx.from.id,
            fullName,
            phone,
            invitedByCode: ctx.session.invitedByCode || "",
            invitedByTelegramId: ctx.session.invitedByTelegramId || "",
        });

        ctx.session = {};

        return ctx.reply(
            `✅ Ro'yxatdan o'tdingiz!\n\nIsm: ${fullName}\nTelefon: ${phone}`,
            mainMenu(isAdmin(ctx))
        );
    }

    if (isAdmin(ctx) && ctx.session.step === "ADMIN_WAIT_PHONE") {
        const phone = normalizePhone(ctx.message.text);
        const customer = await findCustomerByPhone(phone);

        if (!customer) {
            return ctx.reply(
                "Bu telefon raqam botda ro'yxatdan o'tmagan.\n\nMijoz avval QR orqali botga kirib kontakt va ism familiyasini qoldirsin."
            );
        }

        ctx.session.salePhone = phone;
        ctx.session.saleCustomerTelegramId = customer.telegramId;
        ctx.session.step = "ADMIN_WAIT_AMOUNT";

        return ctx.reply(
            `Mijoz topildi:\n\n👤 ${customer.fullName}\n📞 ${customer.phone}\n\nEndi xarid summasini kiriting:`
        );
    }

    if (isAdmin(ctx) && ctx.session.step === "ADMIN_WAIT_AMOUNT") {
        const amount = Number(ctx.message.text.replace(/\D/g, ""));

        if (!amount || amount <= 0) {
            return ctx.reply("Summani to'g'ri kiriting. Masalan: 15200000");
        }

        const coupons = calcCoupons(amount);

        ctx.session.saleAmount = amount;
        ctx.session.saleCoupons = coupons;
        ctx.session.step = "ADMIN_CONFIRM_SALE";

        return ctx.reply(
            `Tasdiqlaysizmi?\n\n📞 Telefon: ${ctx.session.salePhone}\n💵 Summa: ${formatMoney(amount)}\n🎟 Kupon: ${coupons} ta\n\nEslatma: faqat to'liq 3 800 000 so'm uchun 1 kupon beriladi.`,
            Markup.inlineKeyboard([
                [Markup.button.callback("✅ Tasdiqlash", "CONFIRM_SALE")],
                [Markup.button.callback("❌ Bekor qilish", "CANCEL_SALE")],
            ])
        );
    }

    if (isAdmin(ctx) && ctx.session.step === "ADMIN_WAIT_BROADCAST") {
        const text = ctx.message.text;

        ctx.session.broadcastText = text;

        return ctx.reply(
            `📢 Quyidagi xabar barcha mijozlarga yuboriladi:\n\n${text}\n\nTasdiqlaysizmi?`,
            Markup.inlineKeyboard([
                [Markup.button.callback("✅ Yuborish", "CONFIRM_BROADCAST")],
                [Markup.button.callback("❌ Bekor qilish", "CANCEL_BROADCAST")],
            ])
        );
    }

    await ctx.reply("Menyudan kerakli bo'limni tanlang.", mainMenu(isAdmin(ctx)));
});

bot.action("CONFIRM_SALE", async (ctx) => {
    if (!isAdmin(ctx)) return;

    const phone = ctx.session?.salePhone;
    const amount = ctx.session?.saleAmount;

    if (!phone || !amount) {
        return ctx.reply("Sotuv ma'lumotlari topilmadi.");
    }

    const customer = await findCustomerByPhone(phone);
    if (!customer) return ctx.reply("Mijoz topilmadi.");

    const coupons = await addPurchase({
        customer,
        amount,
        adminId: ctx.from.id,
    });

    await ctx.answerCbQuery();
    await ctx.editMessageText(
        `✅ Sotuv kiritildi!\n\n👤 ${customer.fullName}\n📞 ${customer.phone}\n💵 ${formatMoney(amount)}\n🎟 ${coupons} ta kupon`
    );

    try {
        await bot.telegram.sendMessage(
            customer.telegramId,
            `🎉 Digi World xaridingiz qabul qilindi!\n\n💵 Xarid summasi: ${formatMoney(amount)}\n🎟 Qo'shilgan kupon: ${coupons} ta\n\nKupon qoidasi: 3 800 000 so'm = 1 kupon.`
        );
    } catch (e) { }

    ctx.session = {};
});

bot.action("CANCEL_SALE", async (ctx) => {
    if (!isAdmin(ctx)) return;

    ctx.session = {};
    await ctx.answerCbQuery();
    await ctx.editMessageText("❌ Sotuv bekor qilindi.");
});

bot.catch((err, ctx) => {
    console.error("BOT ERROR:", err);
});

async function start() {
    await ensureSheets();

    bot.launch();

    console.log("Digi Club bot ishga tushdi");

    process.once("SIGINT", () => bot.stop("SIGINT"));
    process.once("SIGTERM", () => bot.stop("SIGTERM"));
}

start();
