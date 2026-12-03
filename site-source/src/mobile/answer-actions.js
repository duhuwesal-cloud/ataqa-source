// قوائم الإجراءات مشتركة؛ الحفظ داخل تطبيق أندرويد فقط.
const android = location.hostname === "appassets.androidplatform.net";
const key = "ataqa-saved-answers";
function saved() {
  try {
    const x = JSON.parse(localStorage.getItem(key) || "{}");
    return x && typeof x === "object" && !Array.isArray(x) ? x : {};
  } catch {
    return {};
  }
}
const notice = document.createElement("div");
notice.className = "answer-action-notice";
notice.setAttribute("role", "status");
notice.hidden = true;
document.body.append(notice);
let timer;
function tell(text, undo) {
  clearTimeout(timer);
  notice.textContent = text;
  notice.hidden = false;
  if (undo) {
    const b = document.createElement("button");
    b.textContent = "تراجع";
    b.onclick = undo;
    notice.append(b);
  }
  timer = setTimeout(() => (notice.hidden = true), 7000);
}
function save(id, value) {
  const data = saved();
  const previous = data[id];
  if (value) data[id] = value;
  else delete data[id];
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    tell("تعذّر حفظ التغيير.");
    return;
  }
  window.dispatchEvent(new Event("ataqa:saved-changed"));
  tell(
    value ? "تم حفظ الجواب." : "تمت إزالة الجواب.",
    value ? null : () => save(id, previous || Date.now()),
  );
}
function star(id) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "icon-button answer-save";
  b.dataset.savedId = id;
  b.onclick = () => save(id, Object.hasOwn(saved(), id) ? null : Date.now());
  updateStar(b);
  return b;
}
function updateStar(b) {
  const yes = Object.hasOwn(saved(), b.dataset.savedId);
  b.textContent = yes ? "★" : "☆";
  b.setAttribute("aria-pressed", String(yes));
  b.title = yes ? "إزالة من الأجوبة المحفوظة" : "حفظ الجواب";
  b.setAttribute("aria-label", b.title);
}
window.addEventListener("ataqa:saved-changed", () =>
  document.querySelectorAll("[data-saved-id]").forEach(updateStar),
);
const actions = [
  ["copy-answer-link", "🔗 نسخ الرابط"],
  ["share-answer-link", "↗️ مشاركة الرابط"],
  ["copy-answer-text", "📋 نسخ النص كاملًا"],
  ["download-answer-pdf", "📄 تنزيل PDF"],
];
function controls(id, run) {
  const bar = document.createElement("div");
  bar.className = "answer-card-actions";
  if (android) bar.append(star(id));
  const menu = document.createElement("details");
  menu.className = "answer-menu";
  const summary = document.createElement("summary");
  summary.textContent = "⋮";
  summary.setAttribute("aria-label", "خيارات الجواب");
  const items = document.createElement("div");
  items.className = "answer-menu-items";
  for (const [action, label] of actions) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.onclick = () => {
      menu.open = false;
      run(action);
    };
    items.append(b);
  }
  menu.append(summary, items);
  menu.addEventListener("toggle", () => {
    if (menu.open)
      document.querySelectorAll(".answer-menu[open]").forEach((x) => {
        if (x !== menu) x.open = false;
      });
  });
  bar.append(menu);
  return bar;
}
function scan() {
  document.querySelectorAll(".card[data-id]").forEach((card) => {
    const item = card.parentElement;
    if (item.dataset.answerActions) return;
    item.dataset.answerActions = "true";
    item.classList.add("answer-action-card");
    item.append(
      controls(card.dataset.id, (action) => {
        if (card.href) {
          const url = new URL(card.href);
          url.searchParams.set("action", action);
          location.href = url;
        } else {
          card.click();
          document.getElementById(action)?.click();
        }
      }),
    );
  });
  document
    .querySelectorAll(
      ".related-answers a[href], a.passage-title[href], a.reference-title[href]",
    )
    .forEach((link) => {
      const id = /\/answer\/(\d+)\//.exec(link.getAttribute("href"))?.[1];
      if (!id || link.parentElement.dataset.answerActions) return;
      link.parentElement.dataset.answerActions = "true";
      link.parentElement.append(
        controls(id, (action) => {
          const url = new URL(link.href);
          url.searchParams.set("action", action);
          location.href = url;
        }),
      );
    });
}
if (android) {
  const nav = document.getElementById("archive-nav");
  if (nav) {
    const link = document.createElement("a");
    link.href = "/?saved=1";
    link.className = "side-button";
    link.textContent = "☆ الأجوبة المحفوظة";
    nav.querySelector(".sidebar-head")?.after(link);
  }
  const reader = document.getElementById("reader");
  if (reader) {
    new MutationObserver(() => {
      if (!reader.open) return;
      const id =
        typeof readingAnswer !== "undefined" ? readingAnswer?.id : null;
      const tools = reader.querySelector(".reader-tools");
      tools?.querySelector(".answer-save")?.remove();
      if (id) tools?.prepend(star(id));
    }).observe(reader, { attributes: true, attributeFilter: ["open"] });
  } else {
    try {
      const answer = JSON.parse(
        document.getElementById("reading-data")?.textContent || "{}",
      );
      if (answer.id)
        document.querySelector(".reader-head")?.append(star(answer.id));
    } catch {}
  }
  if (new URLSearchParams(location.search).has("saved")) {
    const scope = document.getElementById("scope-text");
    if (scope) scope.textContent = "الأجوبة المحفوظة";
    const input = document.getElementById("query");
    if (input) input.placeholder = "ابحث في الأجوبة المحفوظة";
  }
}
scan();
new MutationObserver(scan).observe(document.body, {
  childList: true,
  subtree: true,
});
document.addEventListener("click", (e) => {
  if (!e.target.closest(".answer-menu"))
    document
      .querySelectorAll(".answer-menu[open]")
      .forEach((x) => (x.open = false));
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape")
    document.querySelectorAll(".answer-menu[open]").forEach((x) => {
      x.open = false;
      x.querySelector("summary").focus();
    });
});
const requested = new URLSearchParams(location.search).get("action");
if (actions.some(([id]) => id === requested)) {
  const run = () => document.getElementById(requested)?.click();
  if (document.readyState === "complete") run();
  else window.addEventListener("load", run, { once: true });
}
