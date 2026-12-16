import { gunzipSync } from "fflate";
import { from64 } from "../bench/crypto.js";
import { maxInput, validate } from "./engine.js";

function bundle(name) {
  const el = document.getElementById("pack-" + name);
  if (el?.type !== "application/octet-stream")
    throw Error("Missing PDF engine. Save a fresh offline copy.");
  return gunzipSync(from64(el.textContent));
}

function secure(bytes, options, signal) {
  const source = bundle("pdfsecure"),
    wasm = bundle("pdfsecure-wasm");
  const url = URL.createObjectURL(
    new Blob([source], { type: "text/javascript" }),
  );
  return new Promise((resolve, reject) => {
    let worker, timer;
    function done(error, result) {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      worker?.terminate();
      URL.revokeObjectURL(url);
      if (error) reject(Error(error));
      else resolve(result);
    }
    const abort = () => done("Closed.");
    const fail = () =>
      done(
        "The PDF worker could not run. Use an updated browser with WebAssembly.",
      );
    try {
      worker = new Worker(url);
      worker.onmessage = ({ data }) => done(data.message, data.result);
      worker.onerror = worker.onmessageerror = fail;
      signal.addEventListener("abort", abort, { once: true });
      timer = setTimeout(
        () => done("Processing took too long. Try a smaller PDF."),
        45000,
      );
      worker.postMessage({ bytes, options, wasm }, [bytes.buffer, wasm.buffer]);
    } catch {
      fail();
    }
  });
}

export function registerPDFSecure(kit) {
  const {
    tool,
    files,
    field,
    node,
    button,
    status,
    selected,
    onClose,
    download,
  } = kit;
  for (const change of [false, true]) {
    tool(
      change ? "Change PDF password" : "Protect PDF",
      "PDF",
      "lock-keyhole",
      change
        ? "Change or remove a known password on your PDF."
        : "Require a password to open a new AES-256 copy.",
      () => {
        const picker = files("application/pdf,.pdf");
        const mode = change
          ? field("Action", ["Change password", "Remove password"])
          : field("Permissions", [
              "Allow editing, copying and printing",
              "No edits",
              "No edits or copying",
              "No edits, copying or printing",
            ]);
        const current = change
          ? field("Current PDF password", "password")
          : null;
        const password = field("New password", "password"),
          confirm = field("Confirm new password", "password");
        const owner = change ? null : field("Owner password", "password");
        const confirmOwner = change
          ? null
          : field("Confirm owner password", "password");
        const newFields = [password, confirm, owner, confirmOwner].filter(
          Boolean,
        );
        for (const el of newFields) el.autocomplete = "new-password";
        const fields = [current, ...newFields].filter(Boolean);
        const controller = new AbortController(),
          alive = kit.active();
        const clear = () => fields.forEach((el) => (el.value = ""));
        onClose(() => {
          controller.abort();
          clear();
        });
        picker.onchange = () => {
          clear();
          status();
        };
        node(
          "p",
          "Choose a long, unique password up to 127 UTF-8 bytes. Save it somewhere private. MunchKit cannot recover it.",
        );
        node(
          "p",
          change
            ? "Use only files you’re authorized to change. The current password is required. Files with permission restrictions are unsupported."
            : "Choose an unencrypted PDF you’re authorized to protect.",
        );
        node(
          "p",
          "Trusted, unsigned PDFs up to 16 MiB. Rewriting invalidates signatures. The original file stays unchanged.",
        );
        const note = node("p");
        const run = button("Download protected PDF", async () => {
          const [file] = selected(picker);
          if (!file.size || file.size > maxInput)
            throw Error("Choose a PDF up to 16 MiB.");
          const options = {
            change,
            remove: change && mode.selectedIndex === 1,
            restrictions: change ? 0 : mode.selectedIndex,
            owner: owner?.value,
            confirmOwner: confirmOwner?.value,
            current: current?.value,
            password: password.value,
            confirm: confirm.value,
          };
          validate(options);
          const controls = [picker, mode, ...fields];
          controls.forEach((el) => (el.disabled = true));
          try {
            status("Preparing and verifying PDF…");
            const bytes = new Uint8Array(await file.arrayBuffer());
            if (!alive() || controller.signal.aborted) return;
            const result = await secure(bytes, options, controller.signal);
            if (!alive() || controller.signal.aborted) return;
            download(
              options.remove ? "MunchKit-open.pdf" : "MunchKit-protected.pdf",
              new Blob([result], { type: "application/pdf" }),
            );
            clear();
            status(
              options.remove
                ? "Verified the copy opens without a password. Store it privately."
                : "Verified the new password. Open the saved copy before putting away your original.",
            );
          } finally {
            controls.forEach((el) => (el.disabled = false));
          }
        });
        mode.onchange = () => {
          const remove = change && mode.selectedIndex === 1;
          const restricted = !change && mode.selectedIndex > 0;
          for (const el of newFields) {
            el.parentElement.hidden =
              el === owner || el === confirmOwner ? !restricted : remove;
            if (el.parentElement.hidden) el.value = "";
          }
          run.textContent = remove
            ? "Download password-free PDF"
            : "Download protected PDF";
          note.textContent = remove
            ? "This copy will open without a password. Only remove protection from your own unrestricted file."
            : restricted
              ? "Keep the separate owner password private. PDF permissions depend on reader support and cannot prevent screenshots. Accessible reading stays enabled. Keep the original to change permissions later."
              : "The protected copy uses AES-256 and allows editing, copying and printing after opening.";
        };
        mode.onchange();
      },
      change
        ? "change pdf password update replace rekey unlock pdf remove password"
        : "password protect pdf encrypt lock aes 256",
    );
  }
}
