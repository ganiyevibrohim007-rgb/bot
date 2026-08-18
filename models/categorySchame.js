import mongoose from "mongoose";

let categorySchame = mongoose.Schema({
    title: {
        type: String,
    },
});

let Category = mongoose.model("Categorys", categorySchame);

export default Category;
