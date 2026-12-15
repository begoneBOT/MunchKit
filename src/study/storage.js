import { validateDeck } from "./engine.js";

// Store screenshots once per card edit. A grade only changes the progress
// record. The revision and both records commit together, even on quota errors.
const conflict =
  "Another tab saved a newer version. Use Save set to keep your changes, then reload.";
export const unavailable =
  "Autosave unavailable. Use Save set before leaving. Unsaved edits may be lost.";

export function restoreState({ cards, progress }) {
  if (!progress) return {};
  const { deck, draft, paste, prefs } = progress;
  const state = {};
  if (deck) state.deck = validateDeck({ ...deck, cards });
  if (typeof paste === "string" && paste.length <= 8 * 1024 ** 2)
    state.paste = paste;
  if (draft) {
    const { index, card } = draft;
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index > (cards?.length || 0) ||
      index >= 500
    )
      throw Error();
    // Incomplete cards can have blank sides. Validate restored images exactly
    // like imports before allowing them into an image element.
    const copy = { ...card };
    for (const key of ["front", "back"]) if (!copy[key].trim()) copy[key] = "?";
    const clean = validateDeck({ title: "", cards: [copy] }).cards[0];
    state.draft = {
      index,
      card: { ...clean, front: card.front, back: card.back },
    };
    for (const key of ["front", "back"])
      if (card[key].length > 4000) throw Error();
  }
  if (["flip", "choice", "write"].includes(prefs?.mode))
    state.prefs = {
      mode: prefs.mode,
      reverse: !!prefs.reverse,
      shuffle: !!prefs.shuffle,
    };
  return state;
}

// Answers are mutated in place. Capture them before waiting for the revision
// check so a later grade cannot leave an earlier checkpoint half-complete.
export function metadata({ deck, draft, paste, prefs }) {
  if (!deck && !draft && !paste) return null;
  const { cards, ...info } = deck || {};
  if (info.round)
    info.round = { ...info.round, answers: info.round.answers.slice() };
  return {
    deck: deck ? info : null,
    draft: draft && { index: draft.index, card: { ...draft.card } },
    paste,
    prefs: { ...prefs },
  };
}

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("munchkit-recall", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("active");
    request.onerror = request.onblocked = () => reject(Error());
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

export async function openStore() {
  const db = await openDB();
  let revision, savedCards;
  const data = await new Promise((resolve, reject) => {
    const tx = db.transaction("active");
    const store = tx.objectStore("active");
    const requests = ["revision", "cards", "progress"].map((k) => store.get(k));
    tx.onabort = () => reject(Error());
    tx.oncomplete = () => {
      const [version, cards, progress] = requests.map((r) => r.result);
      revision = version;
      resolve({ cards, progress });
    };
  });
  const state = restoreState(data);
  savedCards = state.deck?.cards;
  function write(snapshot) {
    const cards = snapshot.deck?.cards;
    const progress = metadata(snapshot);
    return new Promise((resolve, reject) => {
      const tx = db.transaction("active", "readwrite");
      const store = tx.objectStore("active");
      let stale = false;
      const guard = store.get("revision");
      guard.onsuccess = () => {
        if (guard.result !== revision) {
          stale = true;
          tx.abort();
          return;
        }
        if (cards !== savedCards)
          cards ? store.put(cards, "cards") : store.delete("cards");
        progress ? store.put(progress, "progress") : store.delete("progress");
        store.put((revision || 0) + 1, "revision");
      };
      tx.onabort = () => reject(Error(stale ? conflict : unavailable));
      tx.oncomplete = () => {
        revision = (revision || 0) + 1;
        savedCards = cards;
        resolve();
      };
    });
  }
  return { state, write };
}

// Coalesce rapid edits while a transaction is pending. Never show a success
// state until the last requested change has committed.
export function writer(write, report) {
  let pending,
    busy = false;
  return async (snapshot) => {
    pending = snapshot;
    report("Saving…");
    if (busy) return;
    busy = true;
    while (pending) {
      const item = pending;
      pending = null;
      try {
        await write(item);
        if (!pending)
          report(
            item.deck || item.draft || item.paste
              ? "Saved in this browser"
              : "Autosave ready in this browser",
          );
      } catch (error) {
        if (!pending)
          report(error.message === conflict ? conflict : unavailable, true);
      }
    }
    busy = false;
  };
}
