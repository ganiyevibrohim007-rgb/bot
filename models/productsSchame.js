import mongoose from "mongoose";

let productShcame = mongoose.Schema({
    title: {
        type: String,
        required: true,
    },
    price: {
        type: Number,
        required: true,
    },
    desc: String,
    phone: {
        type: String,
        required: true,
    },
    location: {
        lat: { type: Number, required: true },
        lng: { type: Number, required: true },
        address: { type: String, required: true },
    },
    category: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Categorys",
        required: true,
    },
    region: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Regions",
        required: true,
    },
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Users",
    },
    worker: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Users",
        default: null,
    },
    status: {
        type: String,
        enum: ["yangi", "qabul qilingan", "bajarilgan", "bekor qilingan"],
        default: "yangi",
    },
}, { timestamps: true });

let Product = mongoose.model("Products", productShcame);

export default Product;
