import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { initializeApp } from "firebase-admin/app";
import { publishCatalog } from "./catalog";

async function main() {
  process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
  process.env.FIREBASE_STORAGE_EMULATOR_HOST = "127.0.0.1:9199";
  initializeApp({ projectId: "demo-orbital-atlas", storageBucket: "demo-orbital-atlas.appspot.com" });
  const args = process.argv.slice(2);
  if (args[0] === "--flybys") {
    const { publishFlybys } = await import("./flybys.js");
    const manifest = await publishFlybys();
    console.log("Published %d JPL close approaches.", manifest.events.length);
    return;
  }
  if (args.length === 1) throw new Error("Pass SATCAT CSV followed by at least one OMM CSV, or omit both to download CelesTrak.");
  const inputRoot = process.env.INIT_CWD ?? process.cwd();
  const files = args.length ? await Promise.all(args.map(async file => ({
    name: basename(file), url: null, content: await readFile(resolve(inputRoot, file)),
  }))) : undefined;
  const manifest = await publishCatalog(files);
  console.log("Published %d Earth-orbit objects with %d metadata records (%d compressed bytes).",
    manifest.count, manifest.metadataCount, manifest.compressedBytes);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
