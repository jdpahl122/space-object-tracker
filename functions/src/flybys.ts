import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { saveImmutable, services } from "./catalog";

const sourceUrl = "https://ssd-api.jpl.nasa.gov/cad.api?date-min=now&date-max=%2B60&dist-max=0.05&diameter=true&fullname=true&limit=500";
const source = "NASA/JPL CNEOS";
const auKm = 149_597_870.7;
const expectedFields = ["des", "orbit_id", "jd", "cd", "dist", "dist_min", "dist_max", "v_rel", "diameter", "fullname"];

type ApproachResponse = {
  signature?: { version?: string };
  count?: number;
  total?: number;
  fields?: string[];
  data?: (string | number | null)[][];
};

export function parseApproaches(json: ApproachResponse) {
  if (json.signature?.version !== "1.5") throw new Error("Unexpected JPL Close Approach API version.");
  const count = json.count;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 0 || count > 500) {
    throw new Error("Unexpected JPL close-approach count.");
  }
  if (count === 0) return [];
  const fields = json.fields;
  const rows = json.data;
  if (!Array.isArray(fields) || !expectedFields.every(key => fields.includes(key)) ||
      !Array.isArray(rows) || rows.length !== count) {
    throw new Error("Unexpected JPL close-approach fields.");
  }
  const column = (key: string) => fields.indexOf(key);
  return rows.map(row => {
    const text = (key: string) => String(row[column(key)] ?? "").trim();
    const number = (key: string) => {
      const value = text(key);
      return value && Number.isFinite(Number(value)) ? Number(value) : null;
    };
    const designation = text("des");
    const dateTdb = text("cd");
    const julianDate = number("jd");
    const distance = number("dist");
    const distanceMin = number("dist_min");
    const distanceMax = number("dist_max");
    const relativeSpeed = number("v_rel");
    const diameter = number("diameter");
    if (!designation || !/^\d{4}-[A-Z][a-z]{2}-\d{2} \d{2}:\d{2}$/.test(dateTdb) ||
        julianDate == null || distance == null || distance <= 0 || relativeSpeed == null || relativeSpeed < 0) {
      throw new Error("Invalid JPL close-approach data.");
    }
    return {
      id: designation + ":" + julianDate,
      designation, name: text("fullname") || designation, dateTdb, julianDate,
      distanceKm: distance * auKm,
      distanceMinKm: distanceMin == null ? null : distanceMin * auKm,
      distanceMaxKm: distanceMax == null ? null : distanceMax * auKm,
      relativeSpeed,
      diameterM: diameter == null ? null : diameter * 1000,
    };
  }).sort((a, b) => a.julianDate - b.julianDate);
}

export async function publishFlybys() {
  const { db, bucket } = services();
  const current = db.doc("catalog/flybys");
  const now = Date.now();
  const previous = (await current.get()).data();
  if (previous && Math.floor(previous.publishedAt / 86_400_000) === Math.floor(now / 86_400_000)) return previous;

  const contact = process.env.ORBITAL_ATLAS_CATALOG_CONTACT?.trim();
  if (!contact) throw new Error("Set ORBITAL_ATLAS_CATALOG_CONTACT before requesting JPL data.");
  if (!/^https:\/\/[^\s<>]+$/.test(contact) && !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(contact)) {
    throw new Error("The JPL contact must be an email address or a public HTTPS contact URL.");
  }
  const userAgentContact = contact.startsWith("https://") ? contact : "mailto:" + contact;
  const response = await fetch(sourceUrl, {
    headers: { "User-Agent": "OrbitalAtlas/1.0 (" + userAgentContact + ")", Accept: "application/json" },
    redirect: "error", signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error("JPL close approaches returned HTTP " + response.status);
  const body = Buffer.from(await response.arrayBuffer());
  const json = JSON.parse(body.toString("utf8")) as ApproachResponse;
  const events = parseApproaches(json);
  const digest = createHash("sha256").update(body).digest("hex");
  const archive = "raw/jpl-" + digest + ".json.gz";
  await saveImmutable(bucket, archive, gzipSync(body), "application/gzip");
  const total = Number(json.total);
  const manifest = {
    source, publishedAt: now, events,
    total: Number.isInteger(total) && total >= events.length ? total : events.length,
    archive,
  };
  await current.set(manifest);
  return manifest;
}
