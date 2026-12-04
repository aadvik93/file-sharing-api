import mongoose from "mongoose";

const fileSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  originalName: { type: String, required: true, maxlength: 255 },
  mimeType: { type: String, required: true, maxlength: 127 },
  sizeBytes: { type: Number, required: true, min: 1 },
  storageKey: { type: String, required: true, unique: true },
  deletedAt: { type: Date, default: null, index: true }
}, { timestamps: true });

fileSchema.index({ owner: 1, deletedAt: 1, createdAt: -1 });

export default mongoose.model("File", fileSchema);
