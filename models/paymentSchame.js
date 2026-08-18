import mongoose from "mongoose";

let paymentSchema = mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Users",
        required: true,
    },
    amount: {
        type: Number,
        required: true,
    },
    paidAt: {
        type: Date,
        default: Date.now,
    },
    expireAt: {
        type: Date,
        required: true,
    },
}, { timestamps: true });

let Payment = mongoose.model("Payments", paymentSchema);

export default Payment;
