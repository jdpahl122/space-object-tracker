# Orbital Atlas

The Firebase app serves the globe through Hosting. A scheduled TypeScript function reads CelesTrak's SATCAT and selected GP feeds, joins them by NORAD ID, stores the metadata in Firestore, and publishes a compressed snapshot. The browser downloads that snapshot once and runs SGP4 locally for playback, filtering, and UTC jumps.

## Run in WSL

Use Node.js 22 and Java 21. Keep the preview checkout and its npm dependencies under the WSL home directory if Functions cold starts time out on a mounted Windows drive. From the project directory:

```bash
npm ci
npm --prefix functions ci
npm run emulate
```

Open [Orbital Atlas](http://localhost:4173). The emulators use the demo project and export their data to `.firebase-data` on a graceful shutdown. Run import commands from a second terminal in the same project directory.

## Data sources

| Source | Data used by Orbital Atlas |
| --- | --- |
| [CelesTrak SATCAT CSV](https://celestrak.org/pub/satcat.csv) | Object names, NORAD IDs, types, ownership codes, operational status, and decay dates. [Field definitions](https://celestrak.org/satcat/satcat-format.php) · [Status codes](https://celestrak.org/satcat/status.php) |
| [CelesTrak GP feeds](https://celestrak.org/NORAD/elements/index.php?FORMAT=csv) | Current orbital elements in OMM-compatible CSV. Default groups cover active objects, recent launches, analyst objects, the Fengyun-1C, Iridium 33, and Cosmos 2251 debris groups, GEO Protected Zone Plus, and potential decays. [Query formats](https://celestrak.org/NORAD/documentation/gp-data-formats.php) · [Usage policy](https://celestrak.org/usage-policy.php) |
| [USSPACECOM / Space-Track GP](https://www.space-track.org/documentation) | Optional authenticated bulk feed for broader Earth-orbit coverage. The query selects on-orbit objects with an element epoch newer than 10 days. CelesTrak SATCAT still supplies the metadata. [Bulk GP CSV query](https://www.space-track.org/basicspacedata/query/class/gp/decay_date/null-val/epoch/%3Enow-10/format/csv) |
| [NASA/JPL CNEOS Close-Approach Data](https://ssd-api.jpl.nasa.gov/doc/cad.html) | Earth flybys within 0.05 AU over the next 60 days, up to 500 results. The view uses JPL's TDB time, closest distance, relative speed, and diameter where available. [Fair use policy](https://ssd-api.jpl.nasa.gov/doc/) |

## Pull and upsert locally

### CelesTrak

Run the default importer to pull SATCAT and the configured GP feeds, archive the source files, upsert metadata, and publish a globe snapshot.

```bash
npm run import:local
```

It reuses GP downloads within each two-hour UTC window and SATCAT within each UTC day. For an offline import or a custom selection of GP groups, pass a SATCAT CSV first, followed by every GP file you want in the snapshot. The following commands download and import the active group.

```bash
mkdir -p /tmp/orbital-atlas-catalog &&
  curl -fsS --compressed 'https://celestrak.org/pub/satcat.csv' \
    -o /tmp/orbital-atlas-catalog/satcat.csv &&
  curl -fsS --compressed 'https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=CSV' \
    -o /tmp/orbital-atlas-catalog/active.csv &&
  npm run import:local -- /tmp/orbital-atlas-catalog/satcat.csv /tmp/orbital-atlas-catalog/active.csv
```

For routine refreshes, use the automatic importer so it can reuse its download cache.

### Space-Track

Run the following commands in WSL to use a registered Space-Track account for one local import. The password prompt hides what you type.

```bash
read -r -p 'Space-Track account: ' atlas_identity
read -rs -p 'Space-Track password: ' atlas_password
printf '\n'
SPACE_TRACK_LOCAL_CREDENTIALS="$(
  printf '%s\n%s\n' "$atlas_identity" "$atlas_password" |
    node -e 'const [identity, password] = require("node:fs").readFileSync(0, "utf8").split("\n"); process.stdout.write(JSON.stringify({ identity, password }));'
)" npm run import:local
unset atlas_identity atlas_password
```

If you already have a Space-Track GP CSV export, pass it to the same file import with a CelesTrak SATCAT CSV first.

### NASA/JPL close approaches

Replace the example contact with your public project email or HTTPS contact URL. The importer includes it in the User-Agent header and reuses a successful import for the rest of the UTC day.

```bash
ORBITAL_ATLAS_CATALOG_CONTACT='contact@example.com' npm run import:flybys
```

### How upserts and publishing work

1. The Earth-orbit importer joins SATCAT and GP rows by NORAD catalog ID. When several feeds include the same object, it keeps the GP row with the newest element epoch.
2. Firestore stores SATCAT metadata at `objects/{noradId}`. The importer fingerprints normalized records and writes only new or changed documents. Records absent from later input remain in Firestore. The globe snapshot includes Earth-orbit objects with usable elements in the selected GP feeds and excludes objects marked as decayed.
3. Cloud Storage keeps compressed raw inputs under `raw/` and versioned globe snapshots under `snapshots/`. After the archive and metadata writes succeed, the importer updates `catalog/current`. The browser reads that manifest through `/api/catalog`. A UTC jump far from the element epoch extrapolates from the available elements.
4. The flyby importer archives the original JPL response and replaces the rolling `catalog/flybys` Firestore document. The browser reads it through `/api/flybys`.

Refresh the app to load the results. You can also check the two published catalogs from your terminal.

```bash
curl -fsS http://localhost:4173/api/catalog
curl -fsS http://localhost:4173/api/flybys
```

## Firebase deployment

Use a Blaze project with a Firestore database and a Firebase Storage bucket. The Functions runtime account needs Firestore and Storage access. The importer uses the project's configured bucket, with an optional `ORBITAL_ATLAS_BUCKET` override in the Functions environment. Schedule execution uses Cloud Scheduler. Current snapshots are readable by their versioned URLs, and browser access to raw imports and Firestore is denied by the included rules.

Configure [bucket CORS](https://firebase.google.com/docs/storage/web/download-files#cors_configuration) to allow GET from your deployed Hosting origin and any custom domains. Deploy when the target project and billing are ready:

```bash
npx firebase deploy --project YOUR_PROJECT_ID
```

In production, `refreshCatalog` runs every two hours at minute 37 UTC. To enable Space-Track, store the credentials as a JSON object with `identity` and `password` in Secret Manager, grant the function's runtime service account access, and set `SPACE_TRACK_SECRET_VERSION` to the full resource name `projects/PROJECT/secrets/SECRET/versions/VERSION`. `refreshFlybys` runs daily at 05:23 UTC and uses `ORBITAL_ATLAS_CATALOG_CONTACT` from the Functions environment.

Historical backfill and an Earth–Moon view are separate milestones.
