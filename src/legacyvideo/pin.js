export const PACK_NAME = "munchkit-legacy-video-v1.zip";
export const SOURCE_NAME = "munchkit-legacy-video-v1-source.zip";
// Keep a single replaceable pin so the supplied offline relinker can swap
// libraries in a new, local copy without changing the published page.
const [, hash, size] =
  "mklv1:5d8656d00d34ea94d5e27961424189a78e894dd84e63cd3b3d0ad889519e0a15:517413".split(
    ":",
  );
export const PACK_HASH = hash;
export const PACK_SIZE = Number(size);
export const SOURCE_HASH =
  "bfcc4fb41b82cf89920a22d3be36771cb00918afe59925cc216e65863f2f5617";
