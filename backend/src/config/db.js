import dns from "node:dns";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { seedOwnerOnStartup } from "../utils/ownerBootstrap.js";
import { warmStorageCapacitySync } from "../controllers/vmController.js";

function isSrvDnsError(err) {
  const msg = String(err?.message || "");
  return /querySrv|ECONNREFUSED|ENOTFOUND|ESERVFAIL|ETIMEOUT/i.test(msg);
}

export async function connectDB() {
  const uri = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/DHS_Project";
  const opts = {
    family: 4,
    serverSelectionTimeoutMS: 10000,
  };

  let conn;
  try {
    conn = await mongoose.connect(uri, opts);
  } catch (err) {
    if (uri.startsWith("mongodb+srv://") && isSrvDnsError(err)) {
      console.warn(
        `[MongoDB] SRV DNS lookup failed (${err.message}). Retrying with public DNS (8.8.8.8, 1.1.1.1)...`
      );
      try {
        dns.setServers(["8.8.8.8", "1.1.1.1"]);
      } catch {
        // Ignore if environment restricts custom DNS servers
      }
      conn = await mongoose.connect(uri, opts);
    } else {
      throw err;
    }
  }

  console.log(`[MongoDB] Connected: ${conn.connection.host}/${conn.connection.name}`);

  try {
    const res = await mongoose.connection.db
      .collection("vmrecords")
      .updateMany(
        { "acceptance.signatureDataUrl": { $exists: true } },
        { $unset: { "acceptance.signatureDataUrl": "" } }
      );
    if (res.modifiedCount > 0) {
      console.log(
        `[MongoDB] Removed stored signature data from ${res.modifiedCount} existing record(s).`
      );
    }
  } catch {
    // Collection may not exist yet
  }

  try {
    const picRes = await mongoose.connection.db
      .collection("portalusers")
      .updateMany(
        { picture: { $exists: true } },
        { $unset: { picture: "" } }
      );
    if (picRes.modifiedCount > 0) {
      console.log(
        `[MongoDB] Cleaned stored profile pictures from ${picRes.modifiedCount} user record(s).`
      );
    }
  } catch {
    // Collection may not exist yet
  }

  try {
    await seedOwnerOnStartup((plain) => bcrypt.hash(plain, 10));
  } catch (err) {
    console.warn("[OwnerBootstrap] Startup sync warning:", err.message);
  }

  // Non-blocking initial live DB capacity sync (if Atlas API keys are configured in .env)
  warmStorageCapacitySync().catch(() => {});
}
