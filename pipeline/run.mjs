// Manual ELT pipeline: CelesTrak -> GCS raw -> BigQuery source -> gold -> app snapshot.
//
//   npm run pipeline
//
// Needs Application Default Credentials (gcloud auth application-default login).
// Nothing runs on a schedule. If any check fails, nothing is published and the
// app keeps serving the last good snapshot.

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { BigQuery } from "@google-cloud/bigquery";
import { Storage } from "@google-cloud/storage";
import { targetIds } from "../mission-data/cleanup-targets.js";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const PROJECT = process.env.ORBITAL_ATLAS_PROJECT ?? "orbital-atlas-tracker";
const LOCATION = "us-central1";
const BUCKET = process.env.ORBITAL_ATLAS_BUCKET ?? "orbital-atlas-tracker.firebasestorage.app";
const ALLOW_COUNT_DRIFT = process.env.PIPELINE_ALLOW_COUNT_DRIFT === "1";
const MAX_COUNT_DRIFT = 0.2;
const GP_REUSE_MS = 2 * 3_600_000;
const SATCAT_REUSE_MS = 12 * 3_600_000;

const ORIGIN = "https://celestrak.org";
const SATCAT = { name: "satcat", url: `${ORIGIN}/pub/satcat.csv` };
const GP_FEEDS = [
  ...["active", "last-30-days", "analyst", "fengyun-1c-debris", "iridium-33-debris", "cosmos-2251-debris"]
    .map(name => ({ name, url: `${ORIGIN}/NORAD/elements/gp.php?GROUP=${name}&FORMAT=CSV` })),
  { name: "gpz-plus", url: `${ORIGIN}/NORAD/elements/gp.php?SPECIAL=GPZ-PLUS&FORMAT=CSV` },
  { name: "decaying", url: `${ORIGIN}/NORAD/elements/gp.php?SPECIAL=DECAYING&FORMAT=CSV` },
  // The objects the cleanup contracts point at. Many are derelict stages and defunct satellites that no group above
  // carries, so each is fetched by catalog number.
  ...targetIds.map(id => ({ name: `target-${id}`, url: `${ORIGIN}/NORAD/elements/gp.php?CATNR=${id}&FORMAT=CSV` })),
];
const ORBIT_FIELDS = [
  "MEAN_MOTION", "ECCENTRICITY", "INCLINATION", "RA_OF_ASC_NODE",
  "ARG_OF_PERICENTER", "MEAN_ANOMALY", "BSTAR", "MEAN_MOTION_DOT", "MEAN_MOTION_DDOT",
];

const GOLD_SQL_PATH = fileURLToPath(new URL("./sql/gold_tracked_objects.sql", import.meta.url));

const T = (dataset, table) => "`" + PROJECT + "." + dataset + "." + table + "`";
const digest = contents => createHash("sha256").update(contents).digest("hex");

const bq = new BigQuery({ projectId: PROJECT, location: LOCATION });
const storage = new Storage({ projectId: PROJECT });
const bucket = storage.bucket(BUCKET);
const db = getFirestore(getApps()[0] ?? initializeApp({ projectId: PROJECT, storageBucket: BUCKET }));

async function run(sql) {
  const [job] = await bq.createQueryJob({ query: sql, location: LOCATION });
  const [rows] = await job.getQueryResults();
  const [metadata] = await job.getMetadata();
  return { rows, affected: Number(metadata.statistics?.query?.numDmlAffectedRows ?? 0) };
}

async function fetchCsv({ name, url }) {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000), redirect: "manual" });
  if (response.status !== 200) throw new Error(`${name} returned HTTP ${response.status}; pipeline stopped.`);
  const content = Buffer.from(await response.arrayBuffer());
  if (!content.length) throw new Error(`${name} returned an empty file; pipeline stopped.`);
  return content;
}

function csvHeader(content, name) {
  const end = content.indexOf("\n");
  const line = content.toString("utf8", 0, end === -1 ? content.length : end)
    .replace(/^\uFEFF/, "").replace(/\r$/, "");
  const columns = line.split(",").map(column => column.trim().replace(/^"|"$/g, ""));
  if (!columns.every(column => /^[A-Za-z][A-Za-z0-9_]*$/.test(column))) {
    throw new Error(`${name} has an unexpected CSV header: ${line.slice(0, 120)}`);
  }
  return columns;
}

// Newest raw file for this feed whose batch is younger than maxAgeMs, or undefined.
async function freshRawPull(feed, maxAgeMs) {
  const [files] = await bucket.getFiles({ prefix: "raw/pipeline/" });
  const fresh = [];
  for (const file of files) {
    const match = file.name.match(/^raw\/pipeline\/(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\/(.+)\.csv$/);
    if (!match || match[7] !== feed.name) continue;
    const at = Date.parse(`${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}Z`);
    if (Number.isFinite(at) && Date.now() - at <= maxAgeMs) {
      fresh.push({ file, at, path: file.name, batch: file.name.split("/")[2] });
    }
  }
  return fresh.sort((a, b) => b.at - a.at)[0];
}

function requireColumns(columns, required, name) {
  const missing = required.filter(column => !columns.includes(column));
  if (missing.length) throw new Error(`${name} is missing columns: ${missing.join(", ")}`);
}

// One load job per landing table. BigQuery limits table update operations, so
// several files load together rather than one job each.
async function loadLanding(table, pulls) {
  const [job] = await bq.dataset("source").table(table).createLoadJob(pulls.map(pull => bucket.file(pull.path)), {
    sourceFormat: "CSV",
    skipLeadingRows: 1,
    allowQuotedNewlines: true,
    writeDisposition: "WRITE_TRUNCATE",
    schema: { fields: pulls[0].columns.map(name => ({ name, type: "STRING" })) },
  });
  await job.promise();
}

// Append only rows whose content hash is new. Same content seen again is skipped,
// so a rerun with unchanged data writes nothing.
async function ingest(target, landing, columns, batch) {
  const colList = columns.map(column => `\`${column}\``).join(", ");
  await run(`
    CREATE TABLE IF NOT EXISTS ${T("source", target)} (
      ${columns.map(column => `\`${column}\` STRING`).join(", ")},
      _row_hash STRING, _batch_id STRING, _ingested_at TIMESTAMP
    )`);
  const { affected } = await run(`
    INSERT INTO ${T("source", target)} (${colList}, _row_hash, _batch_id, _ingested_at)
    SELECT ${colList}, h, '${batch}', CURRENT_TIMESTAMP()
    FROM (
      SELECT ${colList}, TO_HEX(MD5(TO_JSON_STRING(l))) AS h
      FROM ${T("source", landing)} AS l
    )
    WHERE h NOT IN (SELECT _row_hash FROM ${T("source", target)})
    QUALIFY ROW_NUMBER() OVER (PARTITION BY h) = 1`);
  console.log(`  ${target}: ${affected} new rows appended`);
}

async function main() {
  const batch = new Date().toISOString().replace(/\.\d+Z$/, "Z").replace(/[-:]/g, "");
  console.log(`Batch ${batch}`);

  // 1. Extract: pull every feed and keep the raw file in Storage.
  console.log("Extract");
  // CelesTrak asks clients to download each update only once: GP changes every 2 hours,
  // SATCAT about daily. Reuse a fresh raw file from Storage instead of downloading again.
  const pulls = [];
  for (const feed of [SATCAT, ...GP_FEEDS]) {
    const maxAgeMs = feed === SATCAT ? SATCAT_REUSE_MS : GP_REUSE_MS;
    const fresh = await freshRawPull(feed, maxAgeMs);
    if (fresh) {
      const [head] = await fresh.file.download({ start: 0, end: 16383 });
      pulls.push({ ...feed, path: fresh.path, columns: csvHeader(head, feed.name), batch: fresh.batch, reused: true });
      console.log(`  ${feed.name}: reused raw file from ${fresh.batch}`);
      continue;
    }
    if (feed.name.startsWith("target-")) await new Promise(resolve => setTimeout(resolve, 1000)); // one request a second
    const content = await fetchCsv(feed);
    const columns = csvHeader(content, feed.name);
    const path = `raw/pipeline/${batch}/${feed.name}.csv`;
    await bucket.file(path).save(content, { contentType: "text/csv", resumable: false });
    pulls.push({ ...feed, path, columns, batch, reused: false });
    console.log(`  ${feed.name}: ${(content.length / 1e6).toFixed(2)} MB downloaded`);
  }
  const [satcat, ...gp] = pulls;
  requireColumns(satcat.columns, ["NORAD_CAT_ID", "OBJECT_TYPE"], "satcat");
  requireColumns(gp[0].columns, ["NORAD_CAT_ID", "EPOCH", ...ORBIT_FIELDS], "GP");
  for (const pull of gp) {
    if (pull.columns.join() !== gp[0].columns.join()) throw new Error(`${pull.name} has a different GP header.`);
  }

  // 2. Land: replace the landing tables with this pull.
  console.log("Land");
  await loadLanding("landing_celestrak_satcat", [satcat]);
  await loadLanding("landing_celestrak_gp", gp);

  // 3. Source: append new rows only.
  console.log("Source");
  await ingest("celestrak_satcat", "landing_celestrak_satcat", satcat.columns, batch);
  await ingest("celestrak_gp", "landing_celestrak_gp", gp[0].columns, batch);

  // 4. Gold: rebuild from this pull.
  console.log("Gold");
  const goldSql = (await readFile(GOLD_SQL_PATH, "utf8")).replaceAll("{{project}}", PROJECT);
  await run(goldSql);

  // 5. Checks. Any failure stops the run before publishing.
  console.log("Checks");
  const finiteChecks = ORBIT_FIELDS.map(field => `SAFE_CAST(${field} AS FLOAT64) IS NULL`).join(" OR ");
  const [{ invalid }] = (await run(`
    SELECT COUNT(*) AS invalid FROM ${T("source", "landing_celestrak_gp")}
    WHERE NORAD_CAT_ID IS NULL OR NOT REGEXP_CONTAINS(NORAD_CAT_ID, r'^[1-9][0-9]{0,8}$')
      OR SAFE.PARSE_TIMESTAMP('%Y-%m-%dT%H:%M:%E*S', EPOCH, 'UTC') IS NULL
      OR ${finiteChecks}
      OR SAFE_CAST(MEAN_MOTION AS FLOAT64) <= 0
      OR SAFE_CAST(ECCENTRICITY AS FLOAT64) < 0 OR SAFE_CAST(ECCENTRICITY AS FLOAT64) >= 1
      OR SAFE_CAST(INCLINATION AS FLOAT64) < 0 OR SAFE_CAST(INCLINATION AS FLOAT64) > 180`)).rows;
  if (Number(invalid) > 0) throw new Error(`${invalid} GP rows failed element checks; nothing published.`);

  const [{ total, unique_ids: uniqueIds }] = (await run(`
    SELECT COUNT(*) AS total, COUNT(DISTINCT norad_cat_id) AS unique_ids
    FROM ${T("gold", "tracked_objects")}`)).rows;
  if (Number(total) === 0) throw new Error("Gold table is empty; nothing published.");
  if (Number(total) !== Number(uniqueIds)) throw new Error("Gold table has duplicate NORAD IDs; nothing published.");

  const previous = (await db.doc("catalog/current").get()).data();
  const drift = previous?.count ? Math.abs(Number(total) - previous.count) / previous.count : 0;
  if (drift > MAX_COUNT_DRIFT && !ALLOW_COUNT_DRIFT) {
    throw new Error(
      `Object count moved ${(drift * 100).toFixed(1)}% (${previous.count} -> ${total}). ` +
      "Nothing published. Set PIPELINE_ALLOW_COUNT_DRIFT=1 to override.",
    );
  }
  console.log(`  ${total} tracked objects, ${(drift * 100).toFixed(1)}% change from last publish`);

  // 6. Publish: same snapshot format and manifest the app already reads.
  console.log("Publish");
  const { rows } = await run(`
    SELECT
      CAST(norad_cat_id AS STRING) AS id, name, type, status, owner,
      FORMAT_TIMESTAMP('%Y-%m-%dT%H:%M:%E3SZ', epoch, 'UTC') AS epoch_iso,
      mean_motion, eccentricity, inclination, raan, arg_of_pericenter,
      mean_anomaly, bstar, mean_motion_dot, mean_motion_ddot
    FROM ${T("gold", "tracked_objects")}
    ORDER BY norad_cat_id`);
  const objects = rows.map(row => ({
    id: row.id,
    name: row.name,
    type: row.type,
    status: row.status ?? null,
    owner: row.owner ?? null,
    size: null,
    elements: {
      NORAD_CAT_ID: Number(row.id),
      EPOCH: row.epoch_iso,
      MEAN_MOTION: row.mean_motion,
      ECCENTRICITY: row.eccentricity,
      INCLINATION: row.inclination,
      RA_OF_ASC_NODE: row.raan,
      ARG_OF_PERICENTER: row.arg_of_pericenter,
      MEAN_ANOMALY: row.mean_anomaly,
      BSTAR: row.bstar,
      MEAN_MOTION_DOT: row.mean_motion_dot,
      MEAN_MOTION_DDOT: row.mean_motion_ddot,
    },
  }));
  const snapshot = Buffer.from(JSON.stringify({ schema: 1, objects }));
  const id = digest(snapshot);
  const zipped = gzipSync(snapshot);
  try {
    await bucket.file(`snapshots/${id}.json.gz`).save(zipped, {
      contentType: "application/gzip", resumable: false,
      preconditionOpts: { ifGenerationMatch: 0 },
      metadata: { cacheControl: "public, max-age=604800, immutable, no-transform" },
    });
  } catch (error) {
    if (error.code !== 412) throw error;
  }

  const publishedAt = Date.now();
  const publishedIso = new Date(publishedAt).toISOString();
  // Some element sets carry epochs after publish time. Keep them out of newestEpoch.
  const futureEpochs = objects.filter(({ elements }) => elements.EPOCH > publishedIso).length;
  if (futureEpochs) console.log(`  ${futureEpochs} objects have element epochs after publish time; excluded from newestEpoch`);
  const manifest = {
    id,
    count: objects.length,
    compressedBytes: zipped.length,
    publishedAt,
    source: "CelesTrak",
    groups: GP_FEEDS.map(feed => feed.name),
    newestEpoch: objects.reduce((latest, { elements }) =>
      elements.EPOCH <= publishedIso && elements.EPOCH > latest ? elements.EPOCH : latest, ""),
    rawSources: pulls.map(pull => ({ name: pull.name, url: pull.url, path: pull.path })),
    batch,
    pipeline: "bigquery-elt",
  };
  await db.doc("catalog/current").set(manifest);
  console.log(`Published snapshot ${id} with ${objects.length} objects.`);
}

main().catch(error => {
  console.error(`Pipeline failed: ${error.message}`);
  process.exitCode = 1;
});
