import { useState } from "react";
import { Camera, FileText } from "lucide-react";
import { api, message, type Session } from "./notebook";
import { beforeLogin, useRecovery } from "./recovery";

// Re-encode a single frame locally so camera metadata never enters the upload.
async function prepare(file: File) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 16 * 1024 * 1024
  )
    throw Error("Choose a JPEG, PNG or WebP up to 16 MB.");
  const photo = await createImageBitmap(file).catch(() => {
    throw Error("Unable to open this image. Try a JPEG or PNG.");
  });
  try {
    const ratio = Math.min(1, 2048 / Math.max(photo.width, photo.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(photo.width * ratio));
    canvas.height = Math.max(1, Math.round(photo.height * ratio));
    const context = canvas.getContext("2d")!;
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(photo, 0, 0, canvas.width, canvas.height);
    const image = canvas.toDataURL("image/jpeg", 0.88);
    if (image.length > 4000000)
      throw Error("Crop this photo to just the recipe and try again.");
    return image;
  } finally {
    photo.close();
  }
}
export function Capture({
  session,
  onResult,
}: {
  session: Session;
  onResult: (json: string, errors: string[]) => void;
}) {
  const text = useRecovery(session, "", "/import/source");
  const [image, setImage] = useState<File>();
  const [useText, choose] = useState(!!text.value);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  if (!session.hosted)
    return (
      <p>
        Hosted imports are off. Use Paste recipe JSON with your own ChatGPT, or
        enter the recipe manually.
      </p>
    );
  if (!session.signedIn)
    return (
      <a
        className="primary wide"
        href="/auth/login?returnTo=%2Fimport"
        onClick={beforeLogin}
      >
        Sign in to scan
      </a>
    );
  async function scan() {
    if (busy || (!useText && !image)) return;
    wait(true);
    fail("");
    try {
      const source = useText
        ? { text: text.value.trim() }
        : { image: await prepare(image!) };
      const data = await api<{ json: string; errors: string[] }>("capture", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(source),
      });
      onResult(data.json, data.errors);
      if (useText) text.discard();
    } catch (e) {
      fail(message(e));
    } finally {
      wait(false);
    }
  }
  return (
    <fieldset className="capture" disabled={busy}>
      <div className="capture-source">
        <button
          aria-pressed={!useText}
          onClick={() => {
            choose(false);
            fail("");
          }}
        >
          <Camera />
          Photo
        </button>
        <button
          aria-pressed={useText}
          onClick={() => {
            setImage(undefined);
            choose(true);
            fail("");
          }}
        >
          <FileText />
          Text
        </button>
      </div>
      {useText ? (
        <>
          <label>
            Recipe text
            <textarea
              value={text.value}
              maxLength={12000}
              placeholder="Paste ingredients and method…"
              onChange={(e) => text.set(e.target.value)}
            />
          </label>
          {text.notice(() => fail(""))}
        </>
      ) : (
        <label>
          Recipe photo
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              setImage(e.target.files?.[0]);
              fail("");
            }}
          />
          <small>JPEG, PNG or WebP · Up to 16 MB</small>
        </label>
      )}
      <p className="fine">
        Scanning sends this {useText ? "text" : "photo"} to OpenAI. Mise keeps
        no source photo. Review the result before saving. Up to three attempts
        per day.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button
        className="primary wide"
        disabled={busy || (useText ? !text.value.trim() : !image)}
        onClick={scan}
      >
        {busy ? "Reading recipe…" : "Send to OpenAI"}
      </button>
    </fieldset>
  );
}
