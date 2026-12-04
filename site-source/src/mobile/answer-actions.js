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
  b.innerHTML = `<svg class="answer-save-icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d="m12 3.7 2.54 5.14 5.67.82-4.1 4 0.97 5.65L12 16.64l-5.08 2.67.97-5.65-4.1-4 5.67-.82L12 3.7Z"/>
  </svg>`;
  b.onclick = () => save(id, Object.hasOwn(saved(), id) ? null : Date.now());
  updateStar(b);
  return b;
}
function updateStar(b) {
  const yes = Object.hasOwn(saved(), b.dataset.savedId);
  b.classList.toggle("is-saved", yes);
  b.setAttribute("aria-pressed", String(yes));
  b.title = yes ? "إزالة من الأجوبة المحفوظة" : "حفظ الجواب";
  b.setAttribute("aria-label", b.title);
}
window.addEventListener("ataqa:saved-changed", () => {
  document.querySelectorAll("[data-saved-id]").forEach(updateStar);
});
const actions = [
  ["copy-answer-link", "i-link", "نسخ الرابط"],
  ["share-answer-link", "i-share", "مشاركة الرابط"],
  ["copy-answer-text", "i-copy-text", "نسخ النص كاملًا"],
  ["download-answer-pdf", "i-pdf-download", "تنزيل PDF"],
];

function actionLabel(icon, text) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.classList.add("answer-menu-icon");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", "#" + icon);
  svg.append(use);
  const label = document.createElement("span");
  label.textContent = text;
  return [svg, label];
}

// تُقرأ البيانات المضمّنة أولًا؛ صفحات الأجوبة المحلية تعمل أيضًا دون شبكة في APK.
const answerCache = new Map();
try {
  const records = JSON.parse(
    document.getElementById("dataset")?.textContent || "[]",
  );
  for (const record of records) answerCache.set(String(record.id), record);
  const record = JSON.parse(
    document.getElementById("reading-data")?.textContent || "{}",
  );
  if (record.id)
    answerCache.set(String(record.id), {
      ...record,
      body:
        record.body ?? document.getElementById("reader-body")?.textContent ?? "",
    });
} catch {}

async function answerFor(id) {
  if (answerCache.has(String(id))) return answerCache.get(String(id));
  const response = await fetch("/answer/" + encodeURIComponent(id) + "/");
  if (!response.ok) throw new Error("Answer unavailable");
  const page = new DOMParser().parseFromString(await response.text(), "text/html");
  const record = JSON.parse(
    page.getElementById("reading-data")?.textContent || "{}",
  );
  if (String(record.id) !== String(id)) throw new Error("Wrong answer");
  record.body ??= page.getElementById("reader-body")?.textContent || "";
  answerCache.set(String(id), record);
  return record;
}

function permalink(id) {
  return "https://ataqa.pages.dev/answer/" + encodeURIComponent(id) + "/";
}

async function copy(text) {
  if (android && window.AtaqaAndroid?.copyText) {
    window.AtaqaAndroid.copyText(text);
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {}
  const field = document.createElement("textarea");
  field.value = text;
  field.style.cssText = "position:fixed;top:0;left:0;opacity:0";
  document.body.append(field);
  field.select();
  const ok = document.execCommand("copy");
  field.remove();
  if (!ok) throw new Error("Copy unavailable");
}

let downloading = false;
async function perform(id, action) {
  try {
    if (action === "copy-answer-link") {
      await copy(permalink(id));
      tell("تم نسخ رابط الجواب.");
      return;
    }
    if (action === "share-answer-link") {
      if (android && window.AtaqaAndroid?.share)
        window.AtaqaAndroid.share(permalink(id));
      else if (navigator.share) await navigator.share({ url: permalink(id) });
      else {
        await copy(permalink(id));
        tell("تم نسخ الرابط للمشاركة.");
      }
      return;
    }
    if (action === "download-answer-pdf" && downloading) return;
    const answer = await answerFor(id);
    if (action === "copy-answer-text") {
      await copy(
        [answer.title, answer.date, "", answer.body, "", permalink(id)].join("\n"),
      );
      tell("تم نسخ نص الجواب كاملًا.");
      return;
    }
    if (action === "download-answer-pdf") {
      downloading = true;
      tell("جارٍ تجهيز ملف PDF…");
      const blob = await window.ataqaGenerateAnswerPdf(answer);
      const title = answer.title
        .replace(/[<>:"/\\|?*\u0000-\u001f\u202a-\u202e]/gu, " ")
        .replace(/\s+/g, " ")
        .trim();
      const name = answer.date + " - " + title.slice(0, 96) + ".pdf";
      if (android && window.AtaqaAndroid?.savePdf) {
        const encoded = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result.split(",")[1]);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        window.AtaqaAndroid.savePdf(name, encoded);
      } else {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = name;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
      tell("تم تجهيز ملف PDF للحفظ.");
    }
  } catch (error) {
    if (error.name !== "AbortError")
      tell("تعذّر تنفيذ الإجراء. افتح الجواب وأعد المحاولة.");
  } finally {
    if (action === "download-answer-pdf") downloading = false;
  }
}

function controls(id, run) {
  const bar = document.createElement("div");
  bar.className = "answer-card-actions";
  bar.addEventListener("click", (event) => event.stopPropagation());
  if (android) bar.append(star(id));
  const menu = document.createElement("details");
  menu.className = "answer-menu";
  const summary = document.createElement("summary");
  summary.textContent = "⋮";
  summary.setAttribute("aria-label", "خيارات الجواب");
  const items = document.createElement("div");
  items.className = "answer-menu-items";
  for (const [action, icon, label] of actions) {
    const b = document.createElement("button");
    b.type = "button";
    b.append(...actionLabel(icon, label));
    b.onclick = () => {
      menu.open = false;
      run(action);
    };
    items.append(b);
  }
  // النجمة الظاهرة هي مدخل الحفظ الوحيد؛ لا نكرر الإجراء داخل قائمة الخيارات.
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
    item.append(controls(card.dataset.id, (action) => perform(card.dataset.id, action)));
  });
  document
    .querySelectorAll(
      ".related-answers a[href], a.passage-title[href], a.reference-title[href]",
    )
    .forEach((link) => {
      const id = /\/answer\/(\d+)\//.exec(link.getAttribute("href"))?.[1];
      if (!id || link.parentElement.dataset.answerActions) return;
      link.parentElement.dataset.answerActions = "true";
      link.parentElement.append(controls(id, (action) => perform(id, action)));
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
      if (id) tools?.append(star(id));
    }).observe(reader, { attributes: true, attributeFilter: ["open"] });
  } else {
    try {
      const answer = JSON.parse(
        document.getElementById("reading-data")?.textContent || "{}",
      );
      if (answer.id) {
        const find = document.querySelector(".route-find-toggle");
        find?.parentElement?.classList.add("has-answer-save");
        find?.insertAdjacentElement("afterend", star(answer.id));
      }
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

window.addEventListener("pageshow", () =>
  window.dispatchEvent(new Event("ataqa:saved-changed")),
);
window.addEventListener("storage", (event) => {
  if (event.key === key)
    window.dispatchEvent(new Event("ataqa:saved-changed"));
});
window.addEventListener("ataqa:cards-rendered", () =>
  document.querySelectorAll("[data-saved-id]").forEach(updateStar),
);
