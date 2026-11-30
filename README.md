# Orbital Atlas

The Firebase app serves the globe through Hosting. A scheduled TypeScript function reads CelesTrak's SATCAT and selected GP feeds, joins them by NORAD ID, stores the metadata in Firestore, and publishes a compressed snapshot. The browser downloads that snapshot once and runs SGP4 locally for playback, filtering, and UTC jumps.

## Run in WSL

Use Node.js 22 and Java 21. Keep the preview checkout and its npm dependencies under the WSL home directory if Functions cold starts time out on a mounted Windows drive. From the project directory:

```bash
npm ci
npm --prefix functions ci
npm run emulate
```

Open [Orbital Atlas](http://localhost:4173). With the emulators running, open a second terminal in the project directory and run:

```bash
npm run import:local
```

Refresh the browser after the import completes. The emulators use the demo project and export their data to `.firebase-data` on a graceful shutdown. To reuse downloaded files, pass a SATCAT CSV followed by one or more OMM-compatible GP CSV files:

```bash
npm run import:local -- /path/to/satcat.csv /path/to/gp.csv
```

The default feeds include active satellites, recent launches, analyst objects, the Fengyun-1C, Iridium 33, and Cosmos 2251 debris groups, GEO Protected Zone Plus, and potential decays. Firestore retains the wider SATCAT metadata. The globe draws Earth-orbit objects with usable elements in the selected feeds. Satellite activity comes from [CelesTrak's operational status codes](https://celestrak.org/satcat/status.php). A jump far from the current element epoch is an extrapolation.

For broader coverage, the importer supports the registered [Space-Track GP catalog](https://www.space-track.org/documentation). In a local emulator session, provide `SPACE_TRACK_LOCAL_CREDENTIALS` as a JSON object with `identity` and `password`, through the process environment. For a deployed function, store the same JSON in Secret Manager, grant the refresh function's service account access to that secret, and set `SPACE_TRACK_SECRET_VERSION` to its version resource name. This switches the orbital data feed to Space-Track while retaining CelesTrak SATCAT for metadata. An exported Space-Track GP CSV also works with file import.

To load the **Flybys** view in the emulators, set `ORBITAL_ATLAS_CATALOG_CONTACT` to your public project email or HTTPS contact URL and run:

```bash
npm run import:flybys
```

The daily importer uses the same contact setting in Firebase Functions. [NASA/JPL CNEOS](https://ssd-api.jpl.nasa.gov/doc/cad.html) supplies Earth encounters within 0.05 AU over the next 60 days. The view displays JPL's time in TDB and shows closest distance on a schematic. The browser reads the cached catalog from Firebase.

## Firebase deployment

Use a Blaze project with a Firestore database and a Firebase Storage bucket. The Functions runtime account needs Firestore and Storage access. The importer uses the project's configured bucket, with an optional `ORBITAL_ATLAS_BUCKET` override in the Functions environment. Schedule execution uses Cloud Scheduler. Current snapshots are readable by their versioned URLs, and browser access to raw imports and Firestore is denied by the included rules.

Configure [bucket CORS](https://firebase.google.com/docs/storage/web/download-files#cors_configuration) to allow GET from your deployed Hosting origin and any custom domains. Deploy when the target project and billing are ready:

```bash
npx firebase deploy --project YOUR_PROJECT_ID
```

The first scheduled imports publish the Earth-orbit and close-approach catalogs. Historical backfill and an Earth–Moon view are separate milestones.

Data sources: [CelesTrak SATCAT](https://celestrak.org/satcat/), [GP data](https://celestrak.org/NORAD/elements/), and [usage policy](https://celestrak.org/usage-policy.php).
