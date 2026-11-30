import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { parse } from "csv-parse/sync";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";

const origin = "https://celestrak.org";
const hour = 3_600_000;
const groups = ["active", "last-30-days", "analyst", "fengyun-1c-debris", "iridium-33-debris", "cosmos-2251-debris"];
const feeds = [
  { name: "satcat", url: origin + "/pub/satcat.csv", interval: 24 * hour },
  ...groups.map(name => ({
    name,
    url: origin + "/NORAD/elements/gp.php?GROUP=" + name + "&FORMAT=CSV",
    interval: 2 * hour,
  })),
  { name: "gpz-plus", url: origin + "/NORAD/elements/gp.php?SPECIAL=GPZ-PLUS&FORMAT=CSV", interval: 2 * hour },
  { name: "decaying", url: origin + "/NORAD/elements/gp.php?SPECIAL=DECAYING&FORMAT=CSV", interval: 2 * hour },
];
const orbitFields = [
  "MEAN_MOTION", "ECCENTRICITY", "INCLINATION", "RA_OF_ASC_NODE",
  "ARG_OF_PERICENTER", "MEAN_ANOMALY", "BSTAR", "MEAN_MOTION_DOT", "MEAN_MOTION_DDOT",
] as const;
const classes: Record<string, string> = { PAY: "Satellite", DEB: "Debris", "R/B": "Rocket body" };
type CsvRow = Record<string, string>;
type Input = { name: string; url: string | null; content: Buffer; rawPath?: string };
type Metadata = ReturnType<typeof metadata>;
type Orbit = ReturnType<typeof orbit>;

function digest(contents: Buffer | string) {
  return createHash("sha256").update(contents).digest("hex");
}

export function services() {
  const app = getApps()[0] ?? initializeApp();
  const db = getFirestore(app);
  const bucketName = process.env.ORBITAL_ATLAS_BUCKET ??
    (process.env.FIREBASE_STORAGE_EMULATOR_HOST ? "demo-orbital-atlas.appspot.com" : app.options.storageBucket);
  if (!bucketName) throw new Error("Set ORBITAL_ATLAS_BUCKET to the Firebase Storage bucket name.");
  return { db, bucket: getStorage(app).bucket(bucketName), current: db.doc("catalog/current") };
}

function csv(contents: Buffer, required: string[]): CsvRow[] {
  let header: string[] = [];
  const rows = parse(contents, {
    bom: true,
    columns(columns: string[]) { header = columns; return columns; },
    skip_empty_lines: true,
    trim: true,
  }) as CsvRow[];
  if (!rows.length || !required.every(key => header.includes(key))) {
    throw new Error("Expected a nonempty CSV with " + required.join(", "));
  }
  return rows;
}

function norad(row: CsvRow) {
  if (!/^[1-9]\d{0,8}$/.test(row.NORAD_CAT_ID)) {
    throw new Error("Invalid NORAD catalog ID: " + row.NORAD_CAT_ID);
  }
  return row.NORAD_CAT_ID;
}

function metadata(row: CsvRow) {
  return {
    id: norad(row),
    name: row.OBJECT_NAME || row.NORAD_CAT_ID,
    type: Object.hasOwn(classes, row.OBJECT_TYPE) ? classes[row.OBJECT_TYPE] : "Unknown",
    owner: row.OWNER || null,
    internationalDesignator: row.OBJECT_ID || null,
    operationStatus: row.OPS_STATUS_CODE || null,
    decayDate: row.DECAY_DATE || null,
    orbitCenter: row.ORBIT_CENTER || null,
    size: null,
  };
}

function satelliteStatus(code: string | null) {
  if (code && ["+", "P", "B", "S", "X"].includes(code)) return "Active";
  if (code === "-") return "Inactive";
  return "Unknown";
}

function orbit(row: CsvRow) {
  const id = norad(row);
  const rawEpoch = /(?:Z|[+-]\d\d:\d\d)$/.test(row.EPOCH) ? row.EPOCH : row.EPOCH + "Z";
  const epoch = Date.parse(rawEpoch);
  const fields = Object.fromEntries(orbitFields.map(key => [key, row[key] === "" ? NaN : Number(row[key])])) as
    Record<typeof orbitFields[number], number>;
  if (!Number.isFinite(epoch) || !Object.values(fields).every(Number.isFinite) ||
      fields.MEAN_MOTION <= 0 || fields.ECCENTRICITY < 0 || fields.ECCENTRICITY >= 1 ||
      fields.INCLINATION < 0 || fields.INCLINATION > 180) {
    throw new Error("Invalid GP elements for NORAD " + id);
  }
  return { id, name: row.OBJECT_NAME || id, elements: { NORAD_CAT_ID: Number(id), EPOCH: new Date(epoch).toISOString(), ...fields } };
}

export function normalize(inputs: Input[]) {
  const [satcat, ...gp] = inputs;
  const objects = new Map<string, Metadata>();
  for (const row of csv(satcat.content, ["NORAD_CAT_ID", "OBJECT_NAME", "OBJECT_TYPE", "OWNER"])) {
    const object = metadata(row);
    objects.set(object.id, object);
  }
  const latest = new Map<string, Orbit>();
  for (const input of gp) {
    for (const row of csv(input.content, ["NORAD_CAT_ID", "EPOCH", ...orbitFields])) {
      const entry = orbit(row);
      if (entry.elements.EPOCH > (latest.get(entry.id)?.elements.EPOCH ?? "")) latest.set(entry.id, entry);
    }
  }
  const tracked = [];
  for (const entry of latest.values()) {
    const object = objects.get(entry.id);
    if (object?.decayDate || object?.operationStatus === "D" || (object?.orbitCenter && object.orbitCenter !== "EA")) continue;
    const type = object?.type ?? "Unknown";
    tracked.push({
      id: entry.id, name: object?.name ?? entry.name, type,
      status: type === "Satellite" ? satelliteStatus(object?.operationStatus ?? null) : null,
      owner: object?.owner ?? null, size: object?.size ?? null, elements: entry.elements,
    });
  }
  if (!tracked.length) throw new Error("No usable Earth-orbit elements in the selected inputs.");
  tracked.sort((left, right) => Number(left.id) - Number(right.id));
  return { objects, tracked };
}

type Bucket = ReturnType<typeof services>["bucket"];
type Database = ReturnType<typeof services>["db"];

async function writeMetadata(db: Database, changed: Metadata[]) {
  const collection = db.collection("objects");
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    // Use atomic batches locally so WSL wall-clock changes cannot interrupt BulkWriter's rate limiter.
    const batchSize = 400;
    for (let offset = 0; offset < changed.length; offset += 4 * batchSize) {
      const commits = [];
      for (let start = offset; start < Math.min(offset + 4 * batchSize, changed.length); start += batchSize) {
        const batch = db.batch();
        for (const object of changed.slice(start, start + batchSize)) batch.set(collection.doc(object.id), object);
        commits.push(batch.commit());
      }
      await Promise.all(commits);
    }
    return;
  }
  const writer = db.bulkWriter();
  const writes = changed.map(object => writer.set(collection.doc(object.id), object));
  await Promise.all([writer.close(), ...writes]);
}

export async function saveImmutable(bucket: Bucket, path: string, content: Buffer, contentType: string, cacheControl?: string) {
  try {
    await bucket.file(path).save(content, {
      contentType, resumable: false, preconditionOpts: { ifGenerationMatch: 0 },
      metadata: cacheControl ? { cacheControl } : undefined,
    });
  } catch (error) {
    if ((error as { code?: number }).code !== 412) throw error;
  }
}

const spaceTrackUrl = "https://www.space-track.org/basicspacedata/query/class/gp/decay_date/null-val/epoch/%3Enow-10/format/csv";

async function spaceTrackDownload() {
  const { spaceTrackCredentials } = await import("./space-track.js");
  const credentials = await spaceTrackCredentials();
  if (!credentials) throw new Error("Space-Track is not configured.");
  const session = await fetch("https://www.space-track.org/ajaxauth/login", {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(25_000),
    body: new URLSearchParams(credentials),
  });
  const cookie = session.headers.getSetCookie().map(value => value.split(";", 1)[0]).join("; ");
  if ((!session.ok && session.status !== 302 && session.status !== 303) || !cookie) {
    throw new Error("Space-Track login failed with HTTP " + session.status);
  }
  await session.body?.cancel();
  return fetch(spaceTrackUrl, { headers: { cookie }, signal: AbortSignal.timeout(60_000), redirect: "manual" });
}

async function downloadFeeds(bucket: Bucket, now: number) {
  const useSpaceTrack = Boolean(process.env.SPACE_TRACK_SECRET_VERSION ||
    (process.env.FIRESTORE_EMULATOR_HOST && process.env.SPACE_TRACK_LOCAL_CREDENTIALS));
  const selectedFeeds = useSpaceTrack
    ? [feeds[0], { name: "space-track", url: spaceTrackUrl, interval: 2 * hour }]
    : feeds;
  const inputs: Input[] = [];
  for (const feed of selectedFeeds) {
    // Use only a successful cached response for this refresh window.
    const key = "upstream/" + feed.name + "/" + Math.floor(now / feed.interval) + ".json";
    const file = bucket.file(key);
    let content: Buffer;
    let rawPath: string;
    if ((await file.exists())[0]) {
      ({ rawPath } = JSON.parse((await file.download())[0].toString("utf8")));
      content = gunzipSync((await bucket.file(rawPath).download())[0]);
    } else {
      const response = feed.name === "space-track" ? await spaceTrackDownload()
        : await fetch(feed.url, { signal: AbortSignal.timeout(60_000), redirect: "manual" });
      if (response.status !== 200) throw new Error(feed.name + " returned HTTP " + response.status + "; import stopped.");
      content = Buffer.from(await response.arrayBuffer());
      csv(content, feed.name === "satcat" ? ["NORAD_CAT_ID", "OBJECT_TYPE"] : ["NORAD_CAT_ID", "EPOCH", ...orbitFields]);
      rawPath = await archiveRaw(bucket, content);
      await saveImmutable(bucket, key, Buffer.from(JSON.stringify({ rawPath })), "application/json");
    }
    inputs.push({ name: feed.name, url: feed.url, content, rawPath });
  }
  return inputs;
}

async function archiveRaw(bucket: Bucket, content: Buffer) {
  const path = "raw/" + digest(content) + ".csv.gz";
  await saveImmutable(bucket, path, gzipSync(content), "application/gzip");
  return path;
}

export async function publishCatalog(files?: Input[], now = Date.now()) {
  const { db, bucket, current } = services();
  const inputs = files ?? await downloadFeeds(bucket, now);
  const { objects, tracked } = normalize(inputs);
  const rawSources = await Promise.all(inputs.map(async input => {
    const path = input.rawPath ?? await archiveRaw(bucket, input.content);
    return { name: input.name, url: input.url, path };
  }));
  const snapshot = Buffer.from(JSON.stringify({ schema: 1, objects: tracked }));
  const id = digest(snapshot);
  const zipped = gzipSync(snapshot);
  await saveImmutable(bucket, "snapshots/" + id + ".json.gz", zipped, "application/gzip", "public, max-age=604800, immutable, no-transform");

  const fingerprints = Object.fromEntries(Array.from(objects, ([id, object]) => [id, digest(JSON.stringify(object))]));
  const serialized = JSON.stringify(fingerprints);
  const fingerprintPath = "metadata/" + digest(serialized) + ".json.gz";
  const previous = (await current.get()).data();
  if (previous && previous.publishedAt >= now) return previous;
  if (previous?.fingerprintPath !== fingerprintPath) {
    const prior: Record<string, string> = previous?.fingerprintPath
      ? JSON.parse(await downloadJson(bucket, previous.fingerprintPath))
      : {};
    const changed = [...objects.values()].filter(object => prior[object.id] !== fingerprints[object.id]);
    await writeMetadata(db, changed);
    await saveImmutable(bucket, fingerprintPath, gzipSync(serialized), "application/gzip");
  }
  const source = files ? "Imported catalog files"
    : inputs.some(input => input.name === "space-track") ? "CelesTrak SATCAT · USSPACECOM / Space-Track GP" : "CelesTrak";
  const manifest = {
    id, count: tracked.length, metadataCount: objects.size, compressedBytes: zipped.length,
    publishedAt: now, source,
    groups: inputs.slice(1).map(input => input.name),
    newestEpoch: tracked.reduce((latest, { elements }) => elements.EPOCH > latest ? elements.EPOCH : latest, ""),
    rawSources, fingerprintPath,
  };
  return db.runTransaction(async transaction => {
    const active = (await transaction.get(current)).data();
    if (active && active.publishedAt >= now) return active;
    transaction.set(current, manifest);
    return manifest;
  });
}

async function downloadJson(bucket: Bucket, path: string) {
  return gunzipSync((await bucket.file(path).download())[0]).toString("utf8");
}
