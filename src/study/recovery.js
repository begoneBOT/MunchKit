import { metadata, restoreState } from "./storage.js";
import { MAX_DECK_CHARS } from "./engine.js";

// Recovery is opt-in. Ordinary study files deliberately omit unsubmitted answers,
// partial cards and clipboard drafts. Never serialize library IDs or other sets.
const format = "munchkit-recovery";
const invalid = "Choose a valid MunchRecall recovery file.";
export function packRecovery(state) {
  const progress = metadata(state);
  if (!progress) throw Error("There is no unfinished work to recover.");
  const clean = restoreState({ progress, cards: state.deck?.cards });
  const blob = new Blob(
    [
      JSON.stringify({
        format,
        version: 1,
        cards: clean.deck?.cards,
        progress: metadata(clean),
      }),
    ],
    { type: "application/json" },
  );
  if (blob.size > MAX_DECK_CHARS)
    throw Error(
      "Recovery is over 32 MiB. Copy your text separately and save completed cards with Save set.",
    );
  return blob;
}

export function readRecovery(data) {
  const { version, progress, cards } = data || {};
  if (
    data?.format !== format ||
    version !== 1 ||
    !progress ||
    !!progress.deck !== Array.isArray(cards) ||
    (!progress.deck && cards != null) ||
    (progress.paste != null &&
      (typeof progress.paste !== "string" ||
        progress.paste.length > 8 * 1024 ** 2)) ||
    (progress.deck && progress.paste) ||
    (progress.deck?.round?.pendingAnswer != null &&
      (typeof progress.deck.round.pendingAnswer !== "string" ||
        progress.deck.round.pendingAnswer.length > 4000))
  )
    throw Error(invalid);
  try {
    const clean = restoreState({ progress, cards });
    if (!clean.deck && !clean.draft && !clean.paste) throw Error();
    return clean;
  } catch {
    throw Error(invalid);
  }
}
