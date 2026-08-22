import TelegramBot from "node-telegram-bot-api";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { config } from "dotenv";
import User from "./models/usersSchame.js";
import Product from "./models/productsSchame.js";
import Category from "./models/categorySchame.js";
import Region from "./models/regionSchame.js";
import Payment from "./models/paymentSchame.js";
import http from "http";

config();

const PORT = process.env.PORT || 3000;


const server = http.createServer((req, res) => {
    res.writeHead(200, {
        "Content-Type": "text/plain; charset=utf-8"
    });

    res.end("Usta Top bot ishlayapti!");
});

server.listen(PORT, "0.0.0.0", () => {
    console.log(`HTTP server ${PORT}-portda ishga tushdi`);
});
mongoose
    .connect(process.env.MONGODB_URL)
    .then(() => console.log("Bot: MongoDB ulandi"))
    .catch((err) => console.log("Bot: MongoDB ulanish xatosi:", err.message));

const bot = new TelegramBot(process.env.BOT_TOKEN, { polling: true });

console.log("Usta Top boti ishga tushdi...");

// Har bir chatId uchun kirish/zakaz-yaratish jarayonining holatini xotirada saqlaymiz.
const sessions = new Map();

const STATUS_LABELS = {
    yangi: "Yangi",
    "qabul qilingan": "Jarayonda",
    bajarilgan: "Tugagan",
    "bekor qilingan": "Bekor qilingan",
};

const MONTHLY_FEE = Number(process.env.MONTHLY_FEE) || 50000;

const MENU = {
    ishchi: [
        ["🆕 Yangi zakazlar"],
        ["🔧 Jarayondagi ishlarim", "✅ Tugatilgan ishlarim"],
        ["💳 To'lov holati", "💰 To'lov qilish"],
    ],
    ishberuvchi: [
        ["➕ Yangi zakaz yaratish"],
        ["🕓 Kutilayotgan zakazlarim"],
        ["⚙️ Jarayondagi zakazlarim", "✅ Tugagan zakazlarim"],
    ],
};

function escapeHtml(str = "") {
    return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function showMainMenu(chatId, role, text = "Asosiy menyu:") {
    bot.sendMessage(chatId, text, {
        reply_markup: { keyboard: MENU[role], resize_keyboard: true },
    });
}

// Telefon raqamni turli formatlardan bazadagi Number formatiga moslashtirish
function phoneCandidates(rawPhone) {
    let digits = rawPhone.replace(/\D/g, "");
    let last9 = digits.slice(-9);
    return [Number(digits), Number(last9), Number("998" + last9)].filter((n) => !Number.isNaN(n) && n > 0);
}

async function requireLinkedUser(chatId) {
    let user = await User.findOne({ telegramChatId: String(chatId) });
    if (!user) {
        bot.sendMessage(chatId, "Hisobingiz ulanmagan. Avval /start ni bosing.");
        return null;
    }
    return user;
}

// showContact=false bolsa telefon va aniq manzil KORSATILMAYDI (faqat viloyat/categoriya koinadi)
function formatOrderText(product, showContact) {
    let lines = [];
    lines.push(`<b>${escapeHtml(product.title)}</b>`);
    lines.push(`💰 ${Number(product.price).toLocaleString("uz-UZ")} so'm`);
    lines.push(`🛠 ${product.category?.title || "-"}`);
    lines.push(`📍 ${product.region?.title || "-"}`);
    if (product.desc) lines.push(`📝 ${escapeHtml(product.desc)}`);
    lines.push(`Holat: ${STATUS_LABELS[product.status] || product.status}`);

    if (showContact && product.location) {
        lines.push("");
        lines.push(`☎ ${product.phone}`);
        lines.push(`🗺 ${escapeHtml(product.location.address)}`);
        lines.push(`https://www.google.com/maps?q=${product.location.lat},${product.location.lng}`);
    }

    return lines.join("\n");
}

// Manzilni aniqlash uchun ikkita xizmatdan foydalanamiz: birinchi BigDataCloud
// (API kalitisiz, tez va ishonchli), ishlamasa OpenStreetMap Nominatim zaxira sifatida.
async function reverseGeocode(lat, lng) {
    try {
        let res = await fetch(
            `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=uz`
        );
        if (res.ok) {
            let data = await res.json();
            let parts = [data.locality, data.city, data.principalSubdivision, data.countryName].filter(
                (p, i, arr) => p && arr.indexOf(p) === i
            );
            if (parts.length > 0) return parts.join(", ");
        }
    } catch (err) {
        console.log("BigDataCloud manzil xatosi:", err.message);
    }

    try {
        let res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&accept-language=uz`,
            { headers: { "User-Agent": "usta-top-bot/1.0 (contact: usta-top)" } }
        );
        if (res.ok) {
            let data = await res.json();
            if (data?.display_name) return data.display_name;
        }
    } catch (err) {
        console.log("Nominatim manzil xatosi:", err.message);
    }

    return null;
}

// --- Bildirishnomalar ---

async function notifyEmployerAccepted(product, worker) {
    let employer = await User.findById(product.user);
    if (!employer?.telegramChatId) return;
    bot.sendMessage(
        employer.telegramChatId,
        `✅ <b>Zakazingiz qabul qilindi</b>\n\n${escapeHtml(product.title)}\nIshchi: ${worker.name} (${worker.tel})`,
        { parse_mode: "HTML" }
    ).catch(() => {});
}

async function notifyEmployerCompleted(product) {
    let employer = await User.findById(product.user);
    if (!employer?.telegramChatId) return;
    bot.sendMessage(employer.telegramChatId, `🏁 <b>Zakaz bajarildi</b>\n\n${escapeHtml(product.title)}`, {
        parse_mode: "HTML",
    }).catch(() => {});
}

async function notifyWorkersAboutNewOrder(product) {
    let category = await Category.findById(product.category);
    let region = await Region.findById(product.region);
    let workers = await User.find({ role: "ishchi", category: product.category, telegramChatId: { $ne: null } });

    let text =
        `🆕 <b>Yangi zakaz</b>\n\n${escapeHtml(product.title)}\n` +
        `💰 ${Number(product.price).toLocaleString("uz-UZ")} so'm\n` +
        `🛠 ${category?.title || ""}\n📍 ${region?.title || ""}\n\n` +
        `Pastdagi tugma orqali qabul qilishingiz mumkin.`;

    for (let worker of workers) {
        bot.sendMessage(worker.telegramChatId, text, {
            parse_mode: "HTML",
            reply_markup: {
                inline_keyboard: [[{ text: "✅ Qabul qilish", callback_data: `accept:${product._id}` }]],
            },
        }).catch(() => {});
    }
}

// --- Zakazlar royxati (ishchi) ---

async function sendAvailableOrders(chatId, worker) {
    if (!worker.category) {
        bot.sendMessage(chatId, "Sizning categoriyangiz belgilanmagan. Ilovada profilingizda categoriya tanlang.");
        return;
    }

    let orders = await Product.find({ category: worker.category, status: "yangi" })
        .populate("category")
        .populate("region")
        .sort({ createdAt: -1 })
        .limit(15);

    if (orders.length === 0) {
        bot.sendMessage(chatId, "Hozircha sizning categoriyangizda yangi zakazlar yo'q.");
        return;
    }

    for (let order of orders) {
        // showContact = false -> telefon va aniq manzil korinmaydi, faqat viloyat koinadi
        bot.sendMessage(chatId, formatOrderText(order, false), {
            parse_mode: "HTML",
            reply_markup: {
                inline_keyboard: [[{ text: "✅ Qabul qilish", callback_data: `accept:${order._id}` }]],
            },
        });
    }
}

async function sendInProgressOrders(chatId, worker) {
    let orders = await Product.find({ worker: worker._id, status: "qabul qilingan" })
        .populate("category")
        .populate("region")
        .sort({ createdAt: -1 });

    if (orders.length === 0) {
        bot.sendMessage(chatId, "Hozircha jarayondagi ishingiz yo'q.");
        return;
    }

    for (let order of orders) {
        // showContact = true -> qabul qilingan, telefon va aniq manzil koinadi
        bot.sendMessage(chatId, formatOrderText(order, true), {
            parse_mode: "HTML",
            reply_markup: {
                inline_keyboard: [[{ text: "🏁 Ish tugadi", callback_data: `complete:${order._id}` }]],
            },
        });
    }
}

async function sendCompletedOrders(chatId, worker) {
    let orders = await Product.find({ worker: worker._id, status: "bajarilgan" })
        .populate("category")
        .populate("region")
        .sort({ updatedAt: -1 });

    if (orders.length === 0) {
        bot.sendMessage(chatId, "Siz hali birorta ham zakazni tugatmagansiz.");
        return;
    }

    for (let order of orders) {
        bot.sendMessage(chatId, formatOrderText(order, true), { parse_mode: "HTML" });
    }
}

async function sendPaymentStatus(chatId, worker) {
    let text = worker.isPaid
        ? `✅ Oylik to'lov faol.\nMuddati: ${
              worker.paymentExpireDate ? new Date(worker.paymentExpireDate).toLocaleDateString("uz-UZ") : "-"
          } gacha`
        : "❌ Oylik to'lov faol emas. Zakaz qabul qilish uchun avval ilovada to'lov qiling.";
    bot.sendMessage(chatId, text);
}

async function askPayConfirm(chatId) {
    bot.sendMessage(
        chatId,
        `Oylik to'lov summasi: <b>${MONTHLY_FEE.toLocaleString("uz-UZ")} so'm</b>\n\nTasdiqlaysizmi?`,
        {
            parse_mode: "HTML",
            reply_markup: {
                inline_keyboard: [
                    [
                        { text: "✅ Ha, to'lash", callback_data: "pay_confirm" },
                        { text: "❌ Yo'q", callback_data: "pay_cancel" },
                    ],
                ],
            },
        }
    );
}

async function handlePay(chatId, worker) {
    let now = new Date();
    let baseDate = worker.paymentExpireDate && worker.paymentExpireDate > now ? worker.paymentExpireDate : now;
    let expireAt = new Date(baseDate);
    expireAt.setDate(expireAt.getDate() + 30);

    await Payment.create({ user: worker._id, amount: MONTHLY_FEE, expireAt });

    worker.isPaid = true;
    worker.paymentExpireDate = expireAt;
    await worker.save();

    bot.sendMessage(
        chatId,
        `✅ Oylik to'lov muvaffaqiyatli amalga oshirildi!\nAmal qilish muddati: ${expireAt.toLocaleDateString("uz-UZ")} gacha`
    );
}

// --- Zakazlar royxati (ish beruvchi) ---

async function sendEmployerOrders(chatId, employer, status) {
    let orders = await Product.find({ user: employer._id, status })
        .populate("category")
        .populate("region")
        .populate("worker", "name tel")
        .sort({ createdAt: -1 });

    if (orders.length === 0) {
        bot.sendMessage(chatId, "Bu bolimda hozircha zakaz yo'q.");
        return;
    }

    for (let order of orders) {
        // ozining zakazi bolgani uchun telefon/manzil doim koinadi
        let text = formatOrderText(order, true);
        if (order.worker) {
            text += `\n\n👷 Ishchi: ${order.worker.name} (${order.worker.tel})`;
        }
        bot.sendMessage(chatId, text, { parse_mode: "HTML" });
    }
}

// --- Yangi zakaz yaratish (ish beruvchi) ---

async function sendCategoryChoices(chatId, prefix = "newcat") {
    let categorys = await Category.find();
    if (categorys.length === 0) {
        bot.sendMessage(chatId, "Hozircha categoriyalar mavjud emas.");
        return;
    }
    bot.sendMessage(chatId, "Categoriyani tanlang:", {
        reply_markup: { inline_keyboard: categorys.map((c) => [{ text: c.title, callback_data: `${prefix}:${c._id}` }]) },
    });
}

async function sendRegionChoices(chatId) {
    let regions = await Region.find();
    if (regions.length === 0) {
        bot.sendMessage(chatId, "Hozircha viloyat/shaharlar mavjud emas.");
        return;
    }
    bot.sendMessage(chatId, "Viloyat yoki shaharni tanlang:", {
        reply_markup: { inline_keyboard: regions.map((r) => [{ text: r.title, callback_data: `newreg:${r._id}` }]) },
    });
}

async function buildNewOrderSummary(o) {
    let category = await Category.findById(o.category);
    let region = await Region.findById(o.region);
    return (
        `<b>Yangi zakazni tasdiqlang:</b>\n\n${escapeHtml(o.title)}\n` +
        `💰 ${Number(o.price).toLocaleString("uz-UZ")} so'm\n` +
        `🛠 ${category?.title || "-"}\n📍 ${region?.title || "-"}\n` +
        (o.desc ? `📝 ${escapeHtml(o.desc)}\n` : "") +
        `☎ ${o.phone}\n🗺 ${escapeHtml(o.address)}`
    );
}

async function handleLocationMessage(chatId, location) {
    let session = sessions.get(chatId);
    if (!session || session.step !== "order_location") return;

    let { latitude, longitude } = location;
    session.newOrder.lat = latitude;
    session.newOrder.lng = longitude;

    let address = await reverseGeocode(latitude, longitude);
    session.newOrder.address = address || `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
    session.step = "order_confirm";

    bot.sendMessage(chatId, "Joylashuv qabul qilindi ✅", { reply_markup: { remove_keyboard: true } });

    let summary = await buildNewOrderSummary(session.newOrder);
    bot.sendMessage(chatId, summary, {
        parse_mode: "HTML",
        reply_markup: {
            inline_keyboard: [
                [
                    { text: "✅ Tasdiqlash", callback_data: "neworder_confirm" },
                    { text: "❌ Bekor qilish", callback_data: "neworder_cancel" },
                ],
            ],
        },
    });
}

// --- /start va boshqa buyruqlar ---

bot.onText(/\/start/, async (msg) => {
    const chatId = msg.chat.id;

    let existing = await User.findOne({ telegramChatId: String(chatId) });
    if (existing) {
        showMainMenu(chatId, existing.role, `Xush kelibsiz, ${existing.name}!`);
        return;
    }

    sessions.delete(chatId);

    bot.sendMessage(
        chatId,
        "Assalomu alaykum! 👋\n\n<b>Usta Top</b> botiga xush kelibsiz.\n\nDavom etish uchun tanlang:",
        {
            parse_mode: "HTML",
            reply_markup: {
                inline_keyboard: [
                    [{ text: "🔑 Profilga kirish", callback_data: "auth_login" }],
                    [{ text: "🆕 Ro'yxatdan o'tish", callback_data: "auth_register" }],
                ],
            },
        }
    );
});

bot.onText(/\/yordam/, (msg) => {
    bot.sendMessage(
        msg.chat.id,
        "<b>Mavjud buyruqlar:</b>\n\n/start — hisobni ulash yoki asosiy menyuni ochish\n" +
            "/holat — oylik to'lov holatini korish (ishchi)\n/yordam — shu royxatni korsatish\n\n" +
            "Boshqa barcha amallar pastdagi menyu tugmalari orqali bajariladi.",
        { parse_mode: "HTML" }
    );
});

bot.onText(/\/holat/, async (msg) => {
    const chatId = String(msg.chat.id);
    let user = await requireLinkedUser(chatId);
    if (!user) return;
    if (user.role !== "ishchi") {
        bot.sendMessage(chatId, "Bu buyruq faqat ishchilar uchun mavjud.");
        return;
    }
    await sendPaymentStatus(chatId, user);
});

// --- Matn va joylashuv xabarlarini qayta ishlash ---

bot.on("message", async (msg) => {
    const chatId = msg.chat.id;

    if (msg.location) {
        await handleLocationMessage(chatId, msg.location);
        return;
    }

    const text = msg.text;
    if (!text || text.startsWith("/")) return;

    const session = sessions.get(chatId);

    // LOGIN OQIMI: telefon
    if (session?.step === "phone" || session?.step === "phone_register") {
        let isRegisterIntent = session.step === "phone_register";
        let candidates = phoneCandidates(text);
        if (candidates.length === 0) {
            bot.sendMessage(chatId, "Telefon raqam notogri formatda. Qaytadan kiriting (masalan: 901234567):");
            return;
        }
        try {
            let user = await User.findOne({ tel: { $in: candidates } });

            if (isRegisterIntent) {
                if (user) {
                    // Bu raqam bilan hisob allaqachon bor - kirish oqimiga yonaltiramiz
                    session.step = "password";
                    session.userId = user._id;
                    session.attempts = 0;
                    bot.sendMessage(
                        chatId,
                        `Bu raqam bilan hisob allaqachon mavjud: ${user.name}.\n\nParolingizni kiriting:`
                    );
                    return;
                }
                // Royxatdan otish davom etadi
                session.step = "register_name";
                session.regPhoneDigits = text.replace(/\D/g, "");
                bot.sendMessage(chatId, "Ismingizni kiriting:");
                return;
            }

            if (!user) {
                session.step = "awaiting_register_choice";
                session.regPhoneDigits = text.replace(/\D/g, "");
                bot.sendMessage(
                    chatId,
                    "❌ Bu raqam bilan ro'yxatdan o'tilmagan.\n\nSaytda hisobingiz yo'q bo'lsa, shu yerdan ro'yxatdan o'tishingiz mumkin.",
                    {
                        reply_markup: {
                            inline_keyboard: [
                                [{ text: "🆕 Shu raqam bilan ro'yxatdan o'tish", callback_data: "register_start" }],
                                [{ text: "🔁 Boshqa raqam kiritish", callback_data: "register_retry_phone" }],
                            ],
                        },
                    }
                );
                return;
            }
            session.step = "password";
            session.userId = user._id;
            session.attempts = 0;
            bot.sendMessage(chatId, `Foydalanuvchi topildi: ${user.name}\n\nEndi parolingizni kiriting:`);
        } catch (err) {
            console.log("Telefon tekshirish xatosi:", err.message);
            bot.sendMessage(chatId, "Xatolik yuz berdi, /start bilan qaytadan urinib koring.");
            sessions.delete(chatId);
        }
        return;
    }

    // LOGIN OQIMI: parol
    if (session?.step === "password") {
        try {
            let user = await User.findById(session.userId);
            if (!user) {
                bot.sendMessage(chatId, "Xatolik yuz berdi, /start bilan qaytadan urinib koring.");
                sessions.delete(chatId);
                return;
            }
            let isMatch = await bcrypt.compare(text, user.password);
            if (!isMatch) {
                session.attempts += 1;
                if (session.attempts >= 3) {
                    bot.sendMessage(chatId, "❌ Parol 3 marta xato kiritildi. Qaytadan boshlash uchun /start ni bosing.");
                    sessions.delete(chatId);
                    return;
                }
                bot.sendMessage(chatId, `❌ Parol noto'g'ri. Qaytadan kiriting (${session.attempts}/3):`);
                return;
            }
            user.telegramChatId = String(chatId);
            await user.save();
            sessions.delete(chatId);
            showMainMenu(chatId, user.role, `✅ Hisobingiz ulandi: ${user.name} (${user.role})`);
        } catch (err) {
            console.log("Parol tekshirish xatosi:", err.message);
            bot.sendMessage(chatId, "Xatolik yuz berdi, /start bilan qaytadan urinib koring.");
            sessions.delete(chatId);
        }
        return;
    }

    // YANGI ZAKAZ YARATISH OQIMI (ish beruvchi)
    if (session?.step === "order_title") {
        if (!text.trim()) {
            bot.sendMessage(chatId, "Nomi bosh bolmasligi kerak. Qaytadan kiriting:");
            return;
        }
        session.newOrder.title = text.trim();
        session.step = "order_price";
        bot.sendMessage(chatId, "Narxini kiriting (faqat raqam, som):");
        return;
    }

    if (session?.step === "order_price") {
        let price = Number(text.replace(/\D/g, ""));
        if (!price || price <= 0) {
            bot.sendMessage(chatId, "Narx notogri. Faqat raqam kiriting (masalan: 150000):");
            return;
        }
        session.newOrder.price = price;
        session.step = "order_desc";
        bot.sendMessage(chatId, "Tavsif kiriting (yoki 'yoq' deb yozing):");
        return;
    }

    if (session?.step === "order_desc") {
        session.newOrder.desc = text.trim().toLowerCase() === "yoq" ? "" : text.trim();
        session.step = "order_category";
        await sendCategoryChoices(chatId);
        return;
    }

    if (session?.step === "order_category") {
        bot.sendMessage(chatId, "Iltimos, categoriyani yuqoridagi tugmalar orqali tanlang.");
        return;
    }

    if (session?.step === "order_region") {
        bot.sendMessage(chatId, "Iltimos, viloyat/shaharni yuqoridagi tugmalar orqali tanlang.");
        return;
    }

    if (session?.step === "order_phone") {
        if (!text.trim()) {
            bot.sendMessage(chatId, "Telefon raqam bosh bolmasligi kerak. Qaytadan kiriting:");
            return;
        }
        session.newOrder.phone = text.trim();
        session.step = "order_location";
        bot.sendMessage(chatId, "Endi joylashuvni yuboring:", {
            reply_markup: {
                keyboard: [[{ text: "📍 Joylashuvni yuborish", request_location: true }]],
                resize_keyboard: true,
                one_time_keyboard: true,
            },
        });
        return;
    }

    if (session?.step === "order_location") {
        bot.sendMessage(chatId, "Iltimos, pastdagi 📍 tugmani bosib joylashuvingizni yuboring.");
        return;
    }

    // ROYXATDAN OTISH OQIMI (yangi foydalanuvchi)
    if (session?.step === "awaiting_register_choice") {
        bot.sendMessage(chatId, "Iltimos, yuqoridagi tugmalardan birini tanlang.");
        return;
    }

    if (session?.step === "register_name") {
        if (!text.trim()) {
            bot.sendMessage(chatId, "Ism bosh bolmasligi kerak. Qaytadan kiriting:");
            return;
        }
        session.regName = text.trim();
        session.step = "register_role";
        bot.sendMessage(chatId, "Kim sifatida ro'yxatdan o'tyapsiz?", {
            reply_markup: {
                inline_keyboard: [
                    [{ text: "👷 Ishchi (usta)", callback_data: "regrole:ishchi" }],
                    [{ text: "🧑‍💼 Ish beruvchi", callback_data: "regrole:ishberuvchi" }],
                ],
            },
        });
        return;
    }

    if (session?.step === "register_role" || session?.step === "register_category") {
        bot.sendMessage(chatId, "Iltimos, yuqoridagi tugmalardan birini tanlang.");
        return;
    }

    if (session?.step === "register_password") {
        if (text.trim().length < 6) {
            bot.sendMessage(chatId, "Parol kamida 6 belgidan iborat bolishi kerak. Qaytadan kiriting:");
            return;
        }
        session.regPasswordTemp = text.trim();
        session.step = "register_password_confirm";
        bot.sendMessage(chatId, "Parolni tasdiqlash uchun yana bir marta kiriting:");
        return;
    }

    if (session?.step === "register_password_confirm") {
        if (text.trim() !== session.regPasswordTemp) {
            session.step = "register_password";
            bot.sendMessage(chatId, "❌ Parollar mos kelmadi. Parolni qaytadan kiriting (kamida 6 belgi):");
            return;
        }

        try {
            let telNumber = Number(session.regPhoneDigits);
            let already = await User.findOne({ tel: telNumber });
            if (already) {
                bot.sendMessage(chatId, "Bu raqam bilan aslida ro'yxatdan o'tilgan ekan. /start bilan qaytadan kiring.");
                sessions.delete(chatId);
                return;
            }

            let salt = await bcrypt.genSalt(10);
            let hashPassword = await bcrypt.hash(text.trim(), salt);

            let user = await User.create({
                name: session.regName,
                tel: telNumber,
                password: hashPassword,
                role: session.regRole,
                category: session.regRole === "ishchi" ? session.regCategory : undefined,
                telegramChatId: String(chatId),
            });

            sessions.delete(chatId);
            showMainMenu(chatId, user.role, `✅ Ro'yxatdan o'tdingiz va hisobingiz ulandi: ${user.name}`);
        } catch (err) {
            console.log("Royxatdan otish xatosi:", err.message);
            bot.sendMessage(chatId, "Xatolik yuz berdi, /start bilan qaytadan urinib koring.");
            sessions.delete(chatId);
        }
        return;
    }

    // Faol jarayon yoq - asosiy menyu tugmalarini tekshiramiz
    if (!session || !session.step) {
        await handleMenuButton(chatId, text);
    }
});

async function handleMenuButton(chatId, text) {
    let user = await User.findOne({ telegramChatId: String(chatId) });
    if (!user) {
        bot.sendMessage(chatId, "Hisobingiz ulanmagan. Avval /start ni bosing.");
        return;
    }

    if (user.role === "ishchi") {
        if (text === "🆕 Yangi zakazlar") return sendAvailableOrders(chatId, user);
        if (text === "🔧 Jarayondagi ishlarim") return sendInProgressOrders(chatId, user);
        if (text === "✅ Tugatilgan ishlarim") return sendCompletedOrders(chatId, user);
        if (text === "💳 To'lov holati") return sendPaymentStatus(chatId, user);
        if (text === "💰 To'lov qilish") return askPayConfirm(chatId);
    }

    if (user.role === "ishberuvchi") {
        if (text === "➕ Yangi zakaz yaratish") {
            sessions.set(chatId, { step: "order_title", newOrder: {} });
            bot.sendMessage(chatId, "Zakaz nomini kiriting:", { reply_markup: { remove_keyboard: true } });
            return;
        }
        if (text === "🕓 Kutilayotgan zakazlarim") return sendEmployerOrders(chatId, user, "yangi");
        if (text === "⚙️ Jarayondagi zakazlarim") return sendEmployerOrders(chatId, user, "qabul qilingan");
        if (text === "✅ Tugagan zakazlarim") return sendEmployerOrders(chatId, user, "bajarilgan");
    }
}

// --- Inline tugmalar (callback_query) ---

bot.on("callback_query", async (query) => {
    const chatId = query.message.chat.id;
    const data = query.data;

    try {
        // ISHCHI: zakazni qabul qilish
        if (data.startsWith("accept:")) {
            let productId = data.split(":")[1];
            let worker = await User.findOne({ telegramChatId: String(chatId) });

            if (!worker || worker.role !== "ishchi") {
                await bot.answerCallbackQuery(query.id, { text: "Ruxsat yo'q" });
                return;
            }

            let product = await Product.findById(productId);
            if (!product) {
                await bot.answerCallbackQuery(query.id, { text: "Zakaz topilmadi" });
                return;
            }

            if (product.status !== "yangi") {
                await bot.answerCallbackQuery(query.id, { text: "Bu zakaz allaqachon band", show_alert: true });
                return;
            }

            // OYLIK TOLOVNI TEKSHIRISH (backenddagi qoida bilan bir xil)
            let now = new Date();
            if (worker.isPaid && worker.paymentExpireDate && worker.paymentExpireDate < now) {
                worker.isPaid = false;
                await worker.save();
            }
            if (!worker.isPaid) {
                await bot.answerCallbackQuery(query.id, {
                    text: "Oylik to'lov qilinmagan. Avval ilovada to'lov qiling.",
                    show_alert: true,
                });
                return;
            }

            if (!worker.category || String(worker.category) !== String(product.category)) {
                await bot.answerCallbackQuery(query.id, {
                    text: "Bu zakaz sizning categoriyangizga mos emas",
                    show_alert: true,
                });
                return;
            }

            product.worker = worker._id;
            product.status = "qabul qilingan";
            await product.save();
            await product.populate("category");
            await product.populate("region");

            await bot.answerCallbackQuery(query.id, { text: "Qabul qilindi!" });
            await bot.editMessageText(formatOrderText(product, true) + "\n\n✅ Siz qabul qildingiz", {
                chat_id: chatId,
                message_id: query.message.message_id,
                parse_mode: "HTML",
                reply_markup: { inline_keyboard: [] },
            });

            notifyEmployerAccepted(product, worker).catch(() => {});
            return;
        }

        // ISHCHI: ishni tugatish
        if (data.startsWith("complete:")) {
            let productId = data.split(":")[1];
            let worker = await User.findOne({ telegramChatId: String(chatId) });

            if (!worker) {
                await bot.answerCallbackQuery(query.id, { text: "Ruxsat yo'q" });
                return;
            }

            let product = await Product.findOne({ _id: productId, worker: worker._id });
            if (!product) {
                await bot.answerCallbackQuery(query.id, { text: "Zakaz topilmadi" });
                return;
            }

            if (product.status !== "qabul qilingan") {
                await bot.answerCallbackQuery(query.id, {
                    text: "Faqat jarayondagi zakazni tugatish mumkin",
                    show_alert: true,
                });
                return;
            }

            product.status = "bajarilgan";
            await product.save();
            await product.populate("category");
            await product.populate("region");

            await bot.answerCallbackQuery(query.id, { text: "Ish tugadi deb belgilandi!" });
            await bot.editMessageText(formatOrderText(product, true) + "\n\n🏁 Siz tugatdingiz", {
                chat_id: chatId,
                message_id: query.message.message_id,
                parse_mode: "HTML",
                reply_markup: { inline_keyboard: [] },
            });

            notifyEmployerCompleted(product).catch(() => {});
            return;
        }

        // ISH BERUVCHI: yangi zakaz - categoriya tanlash
        if (data.startsWith("newcat:")) {
            let session = sessions.get(chatId);
            if (!session || session.step !== "order_category") {
                await bot.answerCallbackQuery(query.id, { text: "Jarayon eskirgan, /start bosing" });
                return;
            }
            session.newOrder.category = data.split(":")[1];
            session.step = "order_region";
            await bot.answerCallbackQuery(query.id);
            await bot.editMessageReplyMarkup({ inline_keyboard: [] }, { chat_id: chatId, message_id: query.message.message_id });
            await sendRegionChoices(chatId);
            return;
        }

        // ISH BERUVCHI: yangi zakaz - viloyat tanlash
        if (data.startsWith("newreg:")) {
            let session = sessions.get(chatId);
            if (!session || session.step !== "order_region") {
                await bot.answerCallbackQuery(query.id, { text: "Jarayon eskirgan, /start bosing" });
                return;
            }
            session.newOrder.region = data.split(":")[1];
            session.step = "order_phone";
            await bot.answerCallbackQuery(query.id);
            await bot.editMessageReplyMarkup({ inline_keyboard: [] }, { chat_id: chatId, message_id: query.message.message_id });
            bot.sendMessage(chatId, "Aloqa uchun telefon raqam kiriting:");
            return;
        }

        // ISH BERUVCHI: yangi zakazni tasdiqlash
        if (data === "neworder_confirm") {
            let session = sessions.get(chatId);
            let employer = await User.findOne({ telegramChatId: String(chatId) });

            if (!session?.newOrder || !employer || employer.role !== "ishberuvchi") {
                await bot.answerCallbackQuery(query.id, { text: "Jarayon eskirgan, /start bosing" });
                return;
            }

            let o = session.newOrder;
            let product = await Product.create({
                title: o.title,
                price: o.price,
                desc: o.desc,
                category: o.category,
                region: o.region,
                user: employer._id,
                phone: o.phone,
                location: { lat: o.lat, lng: o.lng, address: o.address },
            });

            sessions.delete(chatId);
            await bot.answerCallbackQuery(query.id, { text: "Zakaz yaratildi!" });
            await bot.editMessageReplyMarkup({ inline_keyboard: [] }, { chat_id: chatId, message_id: query.message.message_id });
            showMainMenu(chatId, "ishberuvchi", "✅ Zakaz muvaffaqiyatli yaratildi!");

            notifyWorkersAboutNewOrder(product).catch(() => {});
            return;
        }

        // ISH BERUVCHI: yangi zakazni bekor qilish
        if (data === "neworder_cancel") {
            sessions.delete(chatId);
            await bot.answerCallbackQuery(query.id, { text: "Bekor qilindi" });
            await bot.editMessageReplyMarkup({ inline_keyboard: [] }, { chat_id: chatId, message_id: query.message.message_id });
            let employer = await User.findOne({ telegramChatId: String(chatId) });
            if (employer) showMainMenu(chatId, "ishberuvchi", "Zakaz yaratish bekor qilindi.");
            return;
        }

        // /start dan keyingi tanlov: Profilga kirish
        if (data === "auth_login") {
            sessions.set(chatId, { step: "phone", attempts: 0 });
            await bot.answerCallbackQuery(query.id);
            await bot.editMessageReplyMarkup({ inline_keyboard: [] }, { chat_id: chatId, message_id: query.message.message_id });
            bot.sendMessage(chatId, "Telefon raqamingizni kiriting (masalan: 901234567):");
            return;
        }

        // /start dan keyingi tanlov: Royxatdan otish
        if (data === "auth_register") {
            sessions.set(chatId, { step: "phone_register" });
            await bot.answerCallbackQuery(query.id);
            await bot.editMessageReplyMarkup({ inline_keyboard: [] }, { chat_id: chatId, message_id: query.message.message_id });
            bot.sendMessage(chatId, "Telefon raqamingizni kiriting (masalan: 901234567):");
            return;
        }

        // ROYXATDAN OTISH: boshlash
        if (data === "register_start") {
            let session = sessions.get(chatId);
            if (!session || session.step !== "awaiting_register_choice") {
                await bot.answerCallbackQuery(query.id, { text: "Jarayon eskirgan, /start bosing" });
                return;
            }
            session.step = "register_name";
            await bot.answerCallbackQuery(query.id);
            await bot.editMessageReplyMarkup({ inline_keyboard: [] }, { chat_id: chatId, message_id: query.message.message_id });
            bot.sendMessage(chatId, "Ismingizni kiriting:");
            return;
        }

        // ROYXATDAN OTISH: boshqa raqam kiritish
        if (data === "register_retry_phone") {
            sessions.set(chatId, { step: "phone", attempts: 0 });
            await bot.answerCallbackQuery(query.id);
            await bot.editMessageReplyMarkup({ inline_keyboard: [] }, { chat_id: chatId, message_id: query.message.message_id });
            bot.sendMessage(chatId, "Telefon raqamingizni kiriting (masalan: 901234567):");
            return;
        }

        // ROYXATDAN OTISH: rol tanlash
        if (data.startsWith("regrole:")) {
            let session = sessions.get(chatId);
            if (!session || session.step !== "register_role") {
                await bot.answerCallbackQuery(query.id, { text: "Jarayon eskirgan, /start bosing" });
                return;
            }
            let role = data.split(":")[1];
            session.regRole = role;
            await bot.answerCallbackQuery(query.id);
            await bot.editMessageReplyMarkup({ inline_keyboard: [] }, { chat_id: chatId, message_id: query.message.message_id });

            if (role === "ishchi") {
                session.step = "register_category";
                await sendCategoryChoices(chatId, "regcat");
            } else {
                session.step = "register_password";
                bot.sendMessage(chatId, "Endi parol o'ylab toping (kamida 6 belgi):");
            }
            return;
        }

        // ROYXATDAN OTISH: ishchi uchun categoriya tanlash
        if (data.startsWith("regcat:")) {
            let session = sessions.get(chatId);
            if (!session || session.step !== "register_category") {
                await bot.answerCallbackQuery(query.id, { text: "Jarayon eskirgan, /start bosing" });
                return;
            }
            session.regCategory = data.split(":")[1];
            session.step = "register_password";
            await bot.answerCallbackQuery(query.id);
            await bot.editMessageReplyMarkup({ inline_keyboard: [] }, { chat_id: chatId, message_id: query.message.message_id });
            bot.sendMessage(chatId, "Endi parol o'ylab toping (kamida 6 belgi):");
            return;
        }

        // TOLOV: tasdiqlash
        if (data === "pay_confirm") {
            let worker = await User.findOne({ telegramChatId: String(chatId) });
            if (!worker || worker.role !== "ishchi") {
                await bot.answerCallbackQuery(query.id, { text: "Ruxsat yo'q" });
                return;
            }
            await bot.answerCallbackQuery(query.id, { text: "To'lov amalga oshirilmoqda..." });
            await bot.editMessageReplyMarkup({ inline_keyboard: [] }, { chat_id: chatId, message_id: query.message.message_id });
            await handlePay(chatId, worker);
            return;
        }

        // TOLOV: bekor qilish
        if (data === "pay_cancel") {
            await bot.answerCallbackQuery(query.id, { text: "Bekor qilindi" });
            await bot.editMessageReplyMarkup({ inline_keyboard: [] }, { chat_id: chatId, message_id: query.message.message_id });
            return;
        }
    } catch (err) {
        console.log("callback_query xatosi:", err.message);
        try {
            await bot.answerCallbackQuery(query.id, { text: "Xatolik yuz berdi" });
        } catch {}
    }
});
