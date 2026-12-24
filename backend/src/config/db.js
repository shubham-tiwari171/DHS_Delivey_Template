import mongoose from "mongoose";

export async function connectDB() {
  const uri = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/DHS_Project";
  const conn = await mongoose.connect(uri, {
    family: 4,
    serverSelectionTimeoutMS: 10000,
  });
  console.log(`[MongoDB] Connected: ${conn.connection.host}/${conn.connection.name}`);
  try {
    const res = await mongoose.connection.db
      .collection("vmrecords")
      .updateMany(
        { "acceptance.signatureDataUrl": { $exists: true } },
        { $unset: { "acceptance.signatureDataUrl": "" } }
      );
    if (res.modifiedCount > 0) {
      console.log(`[MongoDB] Removed stored signature data from ${res.modifiedCount} existing record(s).`);
    }
  } catch {
    // Collection may not exist yet
  }
}
