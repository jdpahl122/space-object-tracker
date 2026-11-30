import { applicationDefault } from "firebase-admin/app";

export async function spaceTrackCredentials() {
  let json = process.env.FIRESTORE_EMULATOR_HOST ? process.env.SPACE_TRACK_LOCAL_CREDENTIALS : undefined;
  const resource = process.env.SPACE_TRACK_SECRET_VERSION;
  if (!json && resource) {
    if (!/^projects\/[a-zA-Z0-9-]+\/secrets\/[a-zA-Z0-9_-]+\/versions\/(?:[1-9]\d*|latest)$/.test(resource)) {
      throw new Error("SPACE_TRACK_SECRET_VERSION must be a valid Secret Manager version resource.");
    }
    const token = await applicationDefault().getAccessToken();
    const response = await fetch("https://secretmanager.googleapis.com/v1/" + resource + ":access", {
      headers: { Authorization: "Bearer " + token.access_token },
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error("Unable to read the Space-Track secret. HTTP " + response.status);
    const secret = await response.json() as { payload?: { data?: string } };
    if (!secret.payload?.data) throw new Error("Space-Track secret is empty.");
    json = Buffer.from(secret.payload.data, "base64").toString("utf8");
  }
  if (!json) return null;
  try {
    const { identity, password } = JSON.parse(json);
    if (typeof identity === "string" && identity && typeof password === "string" && password) {
      return { identity, password };
    }
  } catch {
    // Keep credential contents out of import logs.
  }
  throw new Error("The Space-Track secret must contain identity and password strings.");
}
