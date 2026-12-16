// Opt-in, test-only recording. Uses only offline test profiles with synthetic
// input. Observe changes as well as clicks so we can see which actions were
// offered but never tried, even if a suite tests several views in one tool.
import { appendFileSync } from "node:fs";

export async function trace(page) {
  const prefix = "__MKAUDIT__: ";
  page.on("console", (message) => {
    const text = message.text();
    if (text.startsWith(prefix))
      appendFileSync(process.env.AUDIT_TRACE, text.slice(prefix.length) + "\n");
  });
  await page.addInitScript((prefix) => {
    if (window.top !== window.self) return;
    const seen = new Set();
    const selector =
      "button, [role=button], a[download], input[type=button],input[type=submit],summary";
    const tool = () =>
      document.querySelector("dialog[open] #title")?.textContent || "Home";
    const label = (el) =>
      (
        el.getAttribute("aria-label") ||
        el.title ||
        el.textContent ||
        el.value ||
        el.className ||
        el.tagName
      )
        .trim()
        .replace(/\s+/g, " ")
        .slice(0, 90);
    function control(el) {
      if (tool() !== "MunchRecall") return;
      // Keep the changing label in the trace. Group only the repeated study
      // controls, and distinguish the active set from a switch to another set.
      if (el.matches(".set-link"))
        return el.getAttribute("aria-current") === "true"
          ? "current set"
          : "switch set";
      if (el.matches(".sr-choices > .sr-pick"))
        return "choice " + el.querySelector("span").textContent;
    }
    function send(kind, name, control) {
      const key = JSON.stringify([tool(), kind, name, control]);
      if (kind === "offered" && seen.has(key)) return;
      if (kind === "offered") seen.add(key);
      console.debug(
        prefix +
          JSON.stringify({
            tool: tool(),
            kind,
            name,
            control,
            width: innerWidth,
            height: innerHeight,
          }),
      );
    }
    function scan() {
      const dialog = document.querySelector("dialog[open]");
      if (!dialog) return;
      for (const el of dialog.querySelectorAll(selector)) {
        if (
          el.disabled ||
          el.matches("[aria-disabled=true]") ||
          el.closest("[hidden],[inert],details:not([open]) > :not(summary)") ||
          !el.getClientRects().length ||
          getComputedStyle(el).visibility !== "visible"
        )
          continue;
        send("offered", label(el), control(el));
      }
      for (const box of [dialog, dialog.querySelector("#work")]) {
        if (box && box.scrollWidth > box.clientWidth + 2)
          send(
            "overflow",
            (box.id || "dialog") + " " + (box.scrollWidth - box.clientWidth),
          );
      }
    }
    let queued = false;
    function schedule() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        scan();
      });
    }
    document.addEventListener("DOMContentLoaded", () => {
      const dialog = document.querySelector("dialog");
      if (!dialog) return;
      new MutationObserver(schedule).observe(dialog, {
        childList: true,
        attributes: true,
        attributeFilter: [
          "open",
          "hidden",
          "disabled",
          "aria-disabled",
          "aria-label",
        ],
        subtree: true,
      });
      window.addEventListener("resize", schedule);
      schedule();
    });
    document.addEventListener(
      "click",
      (event) => {
        const el = event.target.closest?.(selector);
        if (!el) return;
        if (event.isTrusted) send("click", label(el), control(el));
        else if (el.hasAttribute("download")) send("auto", el.download);
      },
      true,
    );
  }, prefix);
}
