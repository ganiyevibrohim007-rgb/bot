import mongoose from "mongoose";

// MUHIM: bu sxema backenddagi models/usersSchame.js bilan bir xil "Users"
// kolleksiyasiga ulanadi. Bot faqat telegramChatId maydonini yozadi.
let userSchema = mongoose.Schema({
    name: {
        type: String,
        required: true,
        trim: true,
    },
    tel: {
        type: Number,
        required: true,
        trim: true,
    },
    password: {
        type: String,
        required: true,
        trim: true,
    },
    role: {
        type: String,
        enum: ["ishchi", "ishberuvchi"],
        default: "ishberuvchi"
    },
    rol: {
        type: String,
        enum: ["off", "on"],
        default: "off"
    },
    category: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Categorys",
        default: null,
    },
    isPaid: {
        type: Boolean,
        default: false,
    },
    paymentExpireDate: {
        type: Date,
        default: null,
    },
    telegramChatId: {
        type: String,
        default: null,
    },
});

let User = mongoose.model("Users", userSchema);

export default User;
