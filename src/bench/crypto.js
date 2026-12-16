// MunchKit v1 is a local, versioned envelope. A new salt and IV are generated
// for every export. No key, password or original filename is stored in it.
const encoding = new TextEncoder();
const magic = encoding.encode("MK01");
export const utf8 = (s) => encoding.encode(s);
export const unutf8 = (bytes) =>
  new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
export const hex = (bytes) =>
  Array.from(new Uint8Array(bytes), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
export function fromHex(s) {
  const clean = s.replace(/\s+/gu, "");
  if (clean.length % 2 || /[^a-f0-9]/i.test(clean))
    throw Error("Use complete pairs of hexadecimal digits.");
  const out = new Uint8Array(clean.length / 2);
  for (let n = 0; n < out.length; n++)
    out[n] = parseInt(clean.slice(n * 2, n * 2 + 2), 16);
  return out;
}
export function bytes64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 16384)
    s += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return btoa(s);
}
export const from64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function subtle() {
  if (!globalThis.crypto?.subtle)
    throw Error("This browser needs Web Crypto in a secure context.");
  return crypto.subtle;
}
export async function digest(bytes, algorithm = "SHA-256", key) {
  const core = subtle();
  if (key === undefined) return hex(await core.digest(algorithm, bytes));
  if (!key.length) throw Error("Enter an HMAC key.");
  const k = await core.importKey(
    "raw",
    key,
    { name: "HMAC", hash: algorithm },
    false,
    ["sign"],
  );
  return hex(await core.sign("HMAC", k, bytes));
}
export async function envelope(bytes, password, open = false) {
  const core = subtle();
  if (!password) throw Error("Enter your passphrase.");
  if (open && (bytes.length < 48 || !magic.every((b, n) => bytes[n] === b)))
    throw Error("Choose a MunchKit v1 export.");
  const header = open
    ? bytes.slice(0, 32)
    : crypto.getRandomValues(new Uint8Array(32));
  if (!open) header.set(magic);
  const raw = await core.importKey("raw", utf8(password), "PBKDF2", false, [
    "deriveKey",
  ]);
  const key = await core.deriveKey(
    {
      name: "PBKDF2",
      salt: header.subarray(4, 20),
      iterations: 600000,
      hash: "SHA-256",
    },
    raw,
    { name: "AES-GCM", length: 256 },
    false,
    [open ? "decrypt" : "encrypt"],
  );
  const params = {
    name: "AES-GCM",
    iv: header.subarray(20),
    additionalData: header,
    tagLength: 128,
  };
  if (open) {
    try {
      return new Uint8Array(
        await core.decrypt(params, key, bytes.subarray(32)),
      );
    } catch {
      throw Error("Wrong passphrase or altered file. Nothing was decrypted.");
    }
  }
  const ciphertext = await core.encrypt(params, key, bytes);
  const out = new Uint8Array(header.length + ciphertext.byteLength);
  out.set(header);
  out.set(new Uint8Array(ciphertext), header.length);
  return out;
}
export function registerCrypto({
  tool,
  field,
  node,
  button,
  files,
  selected,
  download,
  output,
  active,
  onClose,
  status,
}) {
  for (const fileMode of [false, true]) {
    tool(
      fileMode ? "File encryption" : "Text encryption",
      fileMode ? "Files" : "Developer",
      "lock-keyhole",
      fileMode
        ? "Encrypt a local copy or reopen a MunchKit file."
        : "Protect a message with AES-GCM.",
      () => {
        const choose = field("Action", ["Encrypt", "Decrypt"]);
        const input = fileMode
          ? files("")
          : field("Message or MunchKit ciphertext", "area");
        const pw = field("Passphrase", "password"),
          again = field("Confirm passphrase", "password");
        for (const el of [pw, again]) el.autocomplete = "new-password";
        node(
          "p",
          "MunchKit v1 · AES-256-GCM with PBKDF2. Use a long, unique passphrase. Keep the original until you verify the copy. Lost passphrases cannot be recovered.",
        );
        const current = active();
        let serial = 0,
          out;
        const run = button("Encrypt" + (fileMode ? " copy" : ""), async () => {
          const v = ++serial,
            open = choose.selectedIndex === 1;
          if (out) out.value = "";
          if (!open && (pw.value.length < 12 || pw.value !== again.value))
            throw Error(
              "Match both passphrases and use at least 12 characters.",
            );
          const file = fileMode ? selected(input)[0] : null;
          if (file?.size > 64 * 1024 ** 2 + (open ? 48 : 0))
            throw Error("Choose a file under 64 MiB.");
          if (!fileMode && (!input.value || input.value.length > 4e6))
            throw Error(
              "Enter a message or ciphertext up to 4 million characters.",
            );
          const raw = fileMode
            ? new Uint8Array(await file.arrayBuffer())
            : open
              ? from64(input.value.trim())
              : utf8(input.value);
          if (v !== serial || !current()) return;
          if (!fileMode && !open && raw.length > 2999952)
            throw Error("Use file encryption for longer messages.");
          status(open ? "Opening copy…" : "Encrypting copy…");
          const data = await envelope(raw, pw.value, open);
          if (v !== serial || !current()) return;
          if (fileMode)
            download(
              open ? "MunchKit-recovered.bin" : "MunchKit.mke",
              new Blob([data], { type: "application/octet-stream" }),
            );
          else out.value = open ? unutf8(data) : bytes64(data);
          status(
            fileMode && open
              ? "Decrypted. Rename the .bin copy with its original extension."
              : "Done.",
          );
        });
        if (!fileMode) out = output("MunchKit-message.txt");
        const reset = () => {
          serial++;
          if (out) out.value = "";
          status();
          again.parentElement.hidden = !!choose.selectedIndex;
          run.textContent = choose.value + (fileMode ? " copy" : "");
        };
        for (const el of [choose, input, pw, again]) el.oninput = reset;
        if (fileMode)
          input.onchange = () => {
            if (/\.mke$/i.test(input.files?.[0]?.name)) {
              choose.value = "Decrypt";
              reset();
            }
          };
        onClose(() => {
          pw.value = again.value = "";
          serial++;
        });
      },
      "aes encrypt decrypt password passphrase gcm",
    );
  }
  for (const hmac of [false, true])
    tool(
      hmac ? "HMAC generator" : "Text hash",
      "Developer",
      hmac ? "fingerprint" : "hash",
      hmac
        ? "Sign a message with a shared key."
        : "Compute SHA-256, SHA-384 or SHA-512.",
      () => {
        const alg = field("Algorithm", ["SHA-256", "SHA-384", "SHA-512"]);
        const msg = field("Message (UTF-8)", "area");
        const key = hmac ? field("Key (UTF-8)", "password") : null;
        const current = active();
        let revision = 0;
        button(hmac ? "Calculate HMAC" : "Calculate digest", async () => {
          const id = ++revision;
          result.value = "";
          const sum = await digest(
            utf8(msg.value),
            alg.value,
            hmac ? utf8(key.value) : undefined,
          );
          if (id === revision && current()) result.value = sum;
        });
        const result = output("digest.txt");
        for (const el of [alg, msg, key].filter(Boolean))
          el.oninput = () => {
            revision++;
            result.value = "";
            status();
          };
        if (key)
          onClose(() => {
            key.value = "";
          });
      },
      "hash generator checksum sha256 sha512",
    );
}
