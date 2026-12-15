function localDay(date) {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function nextReview(now = new Date()) {
  const tomorrow = new Date(now);
  tomorrow.setHours(12, 0, 0, 0);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return localDay(tomorrow);
}

export function reviewLabel(due, now = new Date()) {
  if (typeof due !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(due)) return "";
  const date = new Date(due + "T12:00:00");
  if (localDay(date) !== due) return "";

  const today = localDay(now);
  if (due < today) return "Review overdue";
  if (due === today) return "Review today";
  if (due === nextReview(now)) return "Review tomorrow";
  return "Review " + date.toLocaleDateString("en-US", { dateStyle: "medium" });
}
