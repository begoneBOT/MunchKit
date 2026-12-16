import { readFileSync as read } from "node:fs";
import { createHash, createPublicKey, createVerify } from "node:crypto";
import assert from "node:assert/strict";
const raw = (name) =>
  Buffer.from(
    read(name, "ascii")
      .split("\n")
      .filter((s) => s[0] != "-" && s[0] != "=")
      .join(""),
    "base64",
  );
const key = raw("ffmpeg-devel.asc");
assert.equal(key[0], 0x99);
const p = key.subarray(0, 3 + key.readUInt16BE(1));
assert.equal(
  createHash("sha1").update(p).digest("hex"),
  "fcf986ea15e6e293a5644f10b4322f04d67658d8",
);
assert.equal(p[3], 4);
assert.equal(p[8], 1);
function mpi(p, start) {
  const n = Math.ceil(p.readUInt16BE(start) / 8);
  return p.subarray(start + 2, start + 2 + n);
}
const n = mpi(p, 9),
  e = mpi(p, 11 + n.length);
const publicKey = createPublicKey({
  key: { kty: "RSA", n: n.toString("base64url"), e: e.toString("base64url") },
  format: "jwk",
});
const detached = raw("ffmpeg-9.1.tar.xz.asc");
assert.equal(detached[0], 0x89);
const sig = detached.subarray(3);
assert.deepEqual([...sig.subarray(0, 4)], [4, 0, 1, 10]);
const len = 6 + sig.readUInt16BE(4);
const trailers = Buffer.from([4, 255, 0, 0, 0, 0]);
trailers.writeUInt32BE(len, 2);
const signature = mpi(sig, len + 2 + sig.readUInt16BE(len) + 2);
const digest = createVerify("RSA-SHA512")
  .update(read("ffmpeg-9.1.tar.xz"))
  .update(sig.subarray(0, len))
  .update(trailers);
assert(digest.verify(publicKey, signature));
console.log(
  "FFmpeg release key fingerprint + detached RSA/SHA512 signature matched",
);
