import { validateDeck } from "./engine.js";

// Store screenshots once per card edit. A grade only changes the progress
// record. The revision and both records commit together, even on quota errors.
export const conflict =
  "Another tab saved newer work. Your changes here are unsaved.";
export const unavailable =
  "Autosave unavailable. Changes in this tab may be lost when you leave.";

export function restoreState({ cards, progress }) {
  if (!progress) return {};
  const { deck, draft, paste, prefs } = progress;
  const state = {
    subject:
      typeof progress.subject === "string" ? progress.subject.slice(0, 80) : "",
  };
  const config = progress.settings;
  state.settings = { quizlet: config?.quizlet === true };
  for (const k of ["side", "row", "sideText", "rowText"])
    if (typeof config?.[k] === "string")
      state.settings[k] = config[k].slice(0, 20);
  if (deck) state.deck = validateDeck({ ...deck, cards });
  const round = state.deck?.round;
  if (
    round?.mode === "write" &&
    round.answers.length < round.order.length &&
    typeof deck.round.pendingAnswer === "string"
  )
    round.pendingAnswer = deck.round.pendingAnswer.slice(0, 4000);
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
export function metadata({ deck, draft, paste, prefs, subject, settings }) {
  if (!deck && !draft && !paste) return null;
  const { cards, ...info } = deck || {};
  if (info.round)
    info.round = { ...info.round, answers: info.round.answers.slice() };
  return {
    deck: deck ? info : null,
    draft: draft && { index: draft.index, card: { ...draft.card } },
    paste,
    prefs: { ...prefs },
    subject,
    settings: { ...settings },
  };
}

// The first library entry keeps the v1 record keys. No images are copied during
// upgrade. A version change closes older tabs before they can change the set.
const key = (id, name) => (id === "legacy" ? name : name + ":" + id);
export function describe(id, { deck, draft, paste, subject }) {
  const round = deck?.round;
  return {
    id,
    subject: subject?.trim() || "",
    title:
      deck?.title ||
      (draft ? "Card draft" : paste ? "List draft" : "Untitled set"),
    size: deck?.cards.length || 0,
    draft: !!(draft || paste),
    graded: round?.answers.length,
    total: round?.order.length,
    reviewOn: deck?.reviewOn,
  };
}

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("munchkit-recall", 2);
    request.onupgradeneeded = (event) => {
      if (!event.oldVersion) request.result.createObjectStore("active");
      else request.transaction.objectStore("active").put("legacy", "current");
    };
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
  // Each transaction checks the library revision before publishing the new
  // pointer. Reading a different set never loads the rest of the collection.
  function transact(run, initial = false) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction("active", "readwrite");
      const store = tx.objectStore("active");
      let reason = unavailable,
        result,
        version;
      const get = (k, cb) => {
        const req = store.get(k);
        req.onsuccess = () => {
          try {
            cb(req.result);
          } catch {
            tx.abort();
          }
        };
      };
      get("revision", (v) => {
        if (!initial && v !== revision) {
          reason = conflict;
          tx.abort();
          return;
        }
        version = v;
        if (!initial) {
          version = (v || 0) + 1;
          store.put(version, "revision");
        }
        run(store, get, (data) => (result = data));
      });
      tx.onabort = () => reject(Error(reason));
      tx.oncomplete = () => {
        revision = version;
        resolve(result);
      };
    });
  }
  const library = new Map();
  async function select(id, initial = false) {
    const data = await transact((store, get, finish) => {
      if (initial)
        get("library", (items) => {
          for (const item of items || []) library.set(item.id, item);
        });
      const read = (active) => {
        if (!active) return finish({ state: {}, id: null });
        get(key(active, "progress"), (progress) => {
          if (!progress && active === "legacy" && !library.has(active))
            return finish({ state: {}, id: null });
          get(key(active, "cards"), (cards) => {
            const state = restoreState({ cards, progress });
            if (!progress) throw Error("Set missing");
            if (!library.has(active)) {
              library.set(active, describe(active, state));
              store.put([...library.values()], "library");
            }
            finish({ state, id: active });
          });
        });
      };
      if (initial) get("current", read);
      else {
        store.put(id, "current");
        read(id);
      }
    }, initial);
    savedCards = data.state.deck?.cards;
    return data;
  }
  async function write(snapshot) {
    const { id, deck } = snapshot;
    const cards = deck?.cards;
    const progress = metadata(snapshot);
    const next = new Map(library);
    if (progress) next.set(id, describe(id, snapshot));
    else next.delete(id);
    await transact((store) => {
      if (cards !== savedCards)
        cards
          ? store.put(cards, key(id, "cards"))
          : store.delete(key(id, "cards"));
      progress
        ? store.put(progress, key(id, "progress"))
        : store.delete(key(id, "progress"));
      store.put(progress ? id : null, "current");
      store.put([...next.values()], "library");
    });
    library.clear();
    for (const [k, v] of next) library.set(k, v);
    savedCards = cards;
  }
  try {
    return {
      initial: await select(null, true),
      write,
      select,
      library,
      close: () => db.close(),
    };
  } catch (error) {
    db.close();
    throw error;
  }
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
