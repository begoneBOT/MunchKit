// Pack assets are opaque until both the length and a build-time digest match.
// No remote code, filenames or model URLs are supplied by a document.
export async function verifiedBytes(file, { PACK_NAME, PACK_SIZE, PACK_HASH }) {
  const mismatch =
    "Choose the matching " +
    PACK_NAME +
    " file. This copy did not pass verification.";
  if (file?.size !== PACK_SIZE) throw Error(mismatch);
  if (!globalThis.crypto?.subtle)
    throw Error("Use a current browser with Web Crypto to verify this pack.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length !== PACK_SIZE) throw Error(mismatch);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hex = Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
  if (hex !== PACK_HASH) throw Error(mismatch);
  return bytes;
}

export function packLink(parent, { PACK_NAME, PACK_SIZE }, label) {
  const link = document.createElement("a");
  const local = location.protocol === "file:";
  link.href =
    (local ? "https://begonebot.github.io/MunchKit/" : "./") + PACK_NAME;
  if (local) {
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  } else link.download = PACK_NAME;
  link.textContent =
    (local
      ? "Get " + label + " pack from GitHub Pages"
      : "Download the " + label + " pack") +
    " · " +
    (PACK_SIZE / 1024 ** 2).toFixed(1) +
    " MiB";
  link.className = "mk-pack-link";
  parent.append(link);
  return link;
}
