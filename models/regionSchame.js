import mongoose from "mongoose";

let regionSchame = mongoose.Schema({
    title: {
        type: String,
    },
});

let Region = mongoose.model("Regions", regionSchame);

export default Region;
