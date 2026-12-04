import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRelatedAnswers } from './related-answers.mjs';
import { books, bookReaderMarkup, bookTitle, booksCss, booksMarkup, booksTitle } from './books.mjs';
import { bookWorker } from './book-serving.mjs';

const assets = dirname(fileURLToPath(import.meta.url));
const project = fileURLToPath(new URL('../../', import.meta.url));
const [input = 'index.html', target = 'dist', bookFiles] = process.argv.slice(2);
const source = resolve(input);
const out = resolve(target);
if (source === join(out, 'index.html')) throw new Error('Build into a separate directory.');
// يمكن تغيير النطاق عند نشر نسخة جديدة من المشروع، ويجب أن يشير إلى جذر الموقع.
const publicUrl = new URL(process.env.ATAQA_SITE_URL ?? 'https://ataqa.pages.dev');
if (publicUrl.protocol !== 'https:' || publicUrl.href !== publicUrl.origin + '/') {
  throw new Error('ATAQA_SITE_URL must be an HTTPS origin without a path.');
}
const origin = publicUrl.origin;
const siteTitle = 'أجوبة الأمير العالم';
const raw = await readFile(source, 'utf8');
const escape = value => String(value).replace(/[&<>"'\r]/gu, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '\r': '&#13;' })[char]);
const json = value => JSON.stringify(value).replaceAll('<', '\\u003c');
const prefix = /^[\s\p{Cf}!]*جواب[\s\p{Cf}]+(?:ال)?س[ؤو]ال(?=$|[\s\p{Cf}:：\-–—])[\s\p{Cf}:：\-–—]*/u;

function part(from, through, string = raw) {
  const start = string.indexOf(from);
  const end = string.indexOf(through, start + from.length);
  if (start < 0 || end < 0) throw new Error('Missing archive component: ' + from);
  return string.slice(start, end);
}

function replaceOnce(string, pattern, replacement) {
  const next = string.replace(pattern, replacement);
  if (next === string) throw new Error('Archive template changed: ' + pattern);
  return next;
}

function metadata(title, path) {
  const name = escape(title);
  const url = origin + path;
  const cover = origin + '/share-header.png';
  return `<link rel="icon" type="image/png" sizes="128x128" href="/favicon.png?v=1.3.5">
  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="apple-touch-icon" href="/mobile/icon-192.png?v=1.3.5">
  <meta name="theme-color" content="#f5efdf">
  <link rel="preload" href="/mobile/amiri-bold.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/mobile/install.css">
  <script type="module" src="/mobile/install.js"></script>
  <link rel="canonical" href="${url}">
  <meta property="og:type" content="website">
  <meta property="og:locale" content="ar_AR">
  <meta property="og:title" content="${name}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${cover}">
  <meta property="og:image:type" content="image/png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${siteTitle}، عطاء بن خليل أبو الرشتة">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${name}">
  <meta name="twitter:image" content="${cover}">`;
}

const answers = JSON.parse(part('<script id="dataset" type="application/json">', '</script>')
  .slice('<script id="dataset" type="application/json">'.length));
const style = part('<style>', '</style>').slice(7);
const mainScript = raw.slice(raw.indexOf("    'use strict';"));
const fontLink = raw.match(/<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com\/[^"]+">/)?.[0];
if (!fontLink || !Array.isArray(answers) || !answers.length) throw new Error('Invalid archive.');
const answerHeading = answer => answer.title.replace(prefix, '').trim();
const downloadableApk = (await readdir(join(project, 'assets'))).includes('AtaQA.apk');
const actionIcon = paths => `<svg class="mobile-action-icon" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const installIcon = actionIcon('<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>');
const offlineIcon = actionIcon('<path d="M5 21h14a1 1 0 0 0 1-1V7l-5-4H5a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1Z"/><path d="m8 14 3 3 5-6"/>');
const androidIcon = actionIcon('<path d="M12 3v12m-4-4 4 4 4-4M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>');
const mobileOptions = `<div class="mobile-options" data-mobile-options>
  <button type="button" class="side-button" data-install-web>${installIcon}<span>تثبيت تطبيق الويب</span></button>
  <button type="button" class="side-button" data-save-offline>${offlineIcon}<span>حفظ الأجوبة للقراءة بدون إنترنت</span></button>
  ${downloadableApk ? `<a class="side-button" href="/downloads/AtaQA.apk" download>${androidIcon}<span>تنزيل تطبيق أندرويد APK</span></a>` : ''}
  <p class="mobile-status" role="status" data-mobile-status></p>
</div>`;
const relatedAnswers = buildRelatedAnswers(answers, answerHeading);

const symbols = part('<svg xmlns="http://www.w3.org/2000/svg" hidden', '<!-- رابط العنوان')
  .trim();
const masthead = part('<header class="topbar">', '</header>') + '</header>';
const toolbar = masthead.replace('href="./" class="site-brand"', 'href="/" class="site-brand"');
const themeControl = part('<button class="icon-button" type="button" id="theme-button"', '</button>', toolbar) + '</button>';
const answerToolbar = toolbar.replace(themeControl, `<button class="icon-button route-global-toggle" id="route-global-toggle" type="button" aria-label="البحث في كل الأجوبة" title="البحث في كل الأجوبة" aria-controls="route-global-search" aria-expanded="false">
        <svg class="icon" aria-hidden="true"><use href="#i-search"></use></svg>
      </button>`)
  .replace('</header>', () => '  \n'+`  <form class="route-global-search route-search-box" id="route-global-search" action="/" method="get" role="search" aria-label="البحث في كل الأجوبة" hidden>
    <input id="route-global-query" name="q" type="search" placeholder="ابحث في كل الأجوبة" aria-label="ابحث في كل الأجوبة" enterkeyhint="search" maxlength="160" required>
    <button class="icon-button" type="submit" aria-label="بحث"><svg class="icon" aria-hidden="true"><use href="#i-search"></use></svg></button>
  </form>`+'\n</header>');

const yearValues = [...new Set(answers.map(answer => answer.date.slice(0, 4))
  .filter(year => /^\d{4}$/.test(year)))].sort().reverse();
const years = ['all', ...yearValues].map(year => {
  const href = year === 'all' ? '/' : '/?year=' + year;
  const label = year === 'all' ? 'كل السنوات' : 'أجوبة سنة ' + year;
  return '<a class="side-button" href="' + href + '">' + label + '</a>';
}).join('\n');
const booksNav = '<a class="side-button books-nav" href="/books/"><svg class="icon" aria-hidden="true"><use href="#i-collection"></use></svg><span>' + booksTitle + '</span></a>';
const routeNav = (part('<nav class="archive-nav"', '</nav>') + '</nav>')
  .replace(/<button[^>]*\bid="drawer-home"[^>]*>[\s\S]*?<\/button>/u, '')
  .replace(/<button class="side-button"[^>]*\bdata-category="([a-z]+)"[^>]*>([\s\S]*?)<\/button>/gu,
    (_, category, body) => '<a class="side-button" href="' + (category === 'all' ? '/' : '/?category=' + category) + '">' + body + '</a>')
  .replace('<details class="years" open>', '<details class="years">')
  .replace('<!-- خيارات التثبيت والقراءة دون اتصال -->', mobileOptions)
  .replace('aria-labelledby="years-heading"></div>', () => 'aria-labelledby="years-heading">' + years + '</div>')
  .replace('id="download-archive" download="index.html" hidden', 'id="download-archive" href="/" download="index.html"')
  .replace('href="./Ajwibat-Al-Amir.pdf"', 'href="/Ajwibat-Al-Amir.pdf"')
  .replace(/<button class="side-button bio-nav"[^>]*>([\s\S]*?)<\/button>/u,
    booksNav + '\n        <a class="side-button bio-nav" id="bio-nav" href="/about/">$1</a>');
const readerStart = raw.indexOf('<article class="reader">', raw.indexOf('<dialog id="reader"'));
if (readerStart < 0) throw new Error('Reading controls are missing.');
const readerMarkup = part('<article class="reader">', '</article>', raw.slice(readerStart)) + '</article>';
const fontControls = part('<div class="reader-font-controls"', '</div>', readerMarkup) + '</div>';
const readerTools = `
<div class="route-font-tools">
  <button class="icon-button route-find-toggle" id="route-find-toggle" type="button" aria-controls="route-find" aria-expanded="false">
    <svg class="icon" aria-hidden="true"><use href="#i-search"></use></svg><span>بحث في الجواب</span>
  </button>
  ${fontControls}
  <a class="icon-button" id="route-home" href="/" aria-label="العودة للرئيسية" title="العودة للرئيسية"><svg class="icon" aria-hidden="true"><use href="#i-home"></use></svg></a>
  ${themeControl}
</div>
<form class="route-find route-search-box" id="route-find" role="search" aria-label="البحث داخل نص الجواب" hidden>
  <input id="route-find-query" type="search" placeholder="ابحث داخل هذا الجواب" aria-label="ابحث داخل هذا الجواب" enterkeyhint="search" maxlength="160">
  <output id="route-find-status" aria-live="polite"></output>
  <button class="icon-button" id="route-find-prev" type="button" aria-label="المطابقة السابقة" title="المطابقة السابقة" disabled><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 15 6-6 6 6"/></svg></button>
  <button class="icon-button" id="route-find-next" type="button" aria-label="المطابقة التالية" title="المطابقة التالية" disabled><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
  <button class="icon-button" id="route-find-close" type="button" aria-label="إغلاق البحث في الجواب" title="إغلاق البحث في الجواب"><svg class="icon" aria-hidden="true"><use href="#i-close"></use></svg></button>
</form>`;
const biography = part('<article id="bio-page"', '</article>') + '</article>';

const readerCss = `
    .related-answers { margin-block-start: 18px; border: 1px solid var(--line); border-radius: 15px;
      background: var(--card); padding: 15px 20px; }
    .related-answers h2 { margin: 0 0 8px; font-size: 1.1rem; }
    .related-answers ul { list-style: none; margin: 0; padding: 0; }
    .related-answers li + li { border-block-start: 1px solid var(--line); }
    .related-answers a { display: block; padding-block: 9px; color: var(--accent);
      text-decoration: none; overflow-wrap: anywhere; }
    .related-answers a:hover { text-decoration: underline; }
    /* قارئ مستقل، بتمرير الصفحة نفسها ومساحة القراءة الكاملة. */
    .route-content { width: min(calc(100% - 24px), 820px); margin-inline: auto; padding-block: calc(var(--header) + env(safe-area-inset-top) + 18px) calc(36px + env(safe-area-inset-bottom)); }
    .route-content .reader { max-height: none; border-radius: 15px; background: var(--card); overflow: clip; }
    .route-content .reader-body { overflow: visible; }
    .route-content .route-font-tools {
      --route-tool-size: clamp(34px, 10vw, 42px);
      display: flex; direction: rtl; align-items: center; gap: 4px; padding: 8px 22px 0;
    }
    /* نبقي زري الخط مجموعة مستقلة حتى لا يغيّر اتجاه RTL ترتيب أدوات القارئ. */
    .route-content .route-font-tools .reader-font-controls {
      display: flex; direction: rtl; flex: 0 0 auto; align-items: center; gap: 4px;
    }
    .route-content .route-font-tools .icon-button {
      box-sizing: border-box; width: var(--route-tool-size); height: var(--route-tool-size);
      min-width: 0; flex: 0 0 var(--route-tool-size); margin: 0; border: 1px solid var(--line); background: var(--tint);
      color: var(--accent); text-decoration: none;
    }
    .route-content .route-font-tools .route-find-toggle {
      display: inline-flex; flex: 1 1 116px; width: auto; min-width: 0; gap: 5px; padding-inline: 7px;
      align-items: center; justify-content: center; overflow: hidden; color: var(--accent);
      background: var(--tint); border: 1px solid var(--line); white-space: nowrap;
      font-size: clamp(.72rem, 3vw, .82rem); font-weight: 700;
    }
    .route-content .route-font-tools .route-find-toggle span { min-width: 0; white-space: nowrap; }
    .reading-route .topbar { z-index: 3; }
    .route-global-toggle { grid-area: 1 / 3; justify-self: end; width: 39px; height: 40px; border: 1px solid var(--menu-outline); background: var(--tint); color: var(--accent); }
    .route-search-box { display: flex; align-items: center; gap: 5px; padding: 5px 7px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); }
    .route-search-box[hidden] { display: none; }
    .route-search-box input { font: inherit; color: var(--text); background: var(--bg); border: 1px solid var(--line);
      border-radius: 8px; padding: 6px 8px; min-width: 0; flex: 1; min-height: 36px; }
    .route-search-box .icon-button { flex: 0 0 auto; width: 34px; height: 36px; }
    .route-search-box .icon-button:disabled { opacity: .42; cursor: default; }
    .route-global-search { position: absolute; inset-block-start: calc(100% + 5px); inset-inline: 0; width: min(calc(100% - 24px), 570px); margin-inline: auto; box-shadow: var(--dialog-shadow); }
    .route-find { position: sticky; inset-block-start: calc(var(--header) + env(safe-area-inset-top) + 5px);
      z-index: 1; margin: 8px 22px 0; }
    .route-find output { color: var(--subtle); white-space: nowrap; font-size: .76rem; }
    .route-content .reader:has(.route-find:not([hidden])) .reader-hit {
      scroll-margin-top: calc(var(--header) + env(safe-area-inset-top) + 64px);
    }
    .route-content .reader-foot {
      position: sticky; bottom: 0; z-index: 1;
      transition: transform 180ms ease, opacity 150ms ease;
      will-change: transform, opacity;
    }
    .route-content .reader-foot.reader-foot-hidden {
      opacity: 0; pointer-events: none;
      transform: translateY(calc(100% + env(safe-area-inset-bottom) + 10px));
    }
    .route-content .reader-hit { scroll-margin-top: calc(var(--header) + env(safe-area-inset-top) + 20px); }
    .route-content .reader-foot [hidden] { display: none; }
    .reading-route [hidden] { display: none; }
    @media (prefers-reduced-motion: no-preference) {
      .android-reader .route-content .reader { animation: answer-arrival 220ms ease-out both; }
      .android-reader .route-search-box:not([hidden]) {
        animation: search-arrival 170ms ease-out both;
        transform-origin: top;
      }
      .android-reader .reader-hit { animation: passage-focus 480ms ease-out; }
    }
    @keyframes answer-arrival { from { opacity: .65; transform: translateY(8px); } }
    @keyframes search-arrival { from { opacity: 0; transform: translateY(-5px) scaleY(.93); } }
    @keyframes passage-focus { from { box-shadow: 0 0 0 5px var(--line); } }
    @media (prefers-reduced-motion: reduce) {
      .reading-route #archive-drawer[open] { animation: none; }
      .route-content .reader-foot { transition: none; }
    }
    .route-content .bio-page { margin: 0; max-width: none; }
    .reading-route #menu-button, .reading-route #drawer-close { display: inline-grid; }
    .reading-route #archive-drawer {
      inset: 0 0 0 auto; width: min(340px, calc(100% - 42px)); height: 100dvh; max-height: none; max-width: none;
      margin: 0; border: 0; border-inline-end: 1px solid var(--line); border-radius: 16px 0 0 16px;
      overflow: auto; overscroll-behavior: contain; scrollbar-width: thin;
    }
    .reading-route #archive-drawer[open] { animation: route-drawer-in 200ms ease-out both; }
    .reading-route #archive-drawer .archive-nav {
      padding-block: calc(13px + env(safe-area-inset-top)) calc(15px + env(safe-area-inset-bottom));
      padding-inline-start: calc(13px + env(safe-area-inset-right));
    }
    .reading-route #archive-drawer .side-button { text-decoration: none; }
    .reading-route #archive-drawer .sidebar-head {
      position: sticky; top: calc(-13px - env(safe-area-inset-top)); z-index: 1;
      padding: 8px 4px; margin-inline: 0; background: var(--card); border-block-end: 1px solid var(--line);
    }
    @keyframes route-drawer-in { from { transform: translateX(100%); } }
    @media (max-width: 850px) {
      .route-content .route-font-tools { padding-inline: 16px; }
      .route-find { margin-inline: 16px; }
    }
    @media (max-width: 370px) {
      .route-content .route-font-tools { --route-tool-size: clamp(33px, 10.5vw, 38px); padding-inline: 8px; }
      .route-content .route-font-tools .route-find-toggle { flex-basis: 112px; font-size: .7rem; gap: 3px; padding-inline: 4px; }
      .route-content .route-font-tools .route-find-toggle .icon { width: 19px; height: 19px; }
    }
`;

function page(title, path, content, record) {
  return `<!doctype html>
<html lang="ar" dir="rtl" data-theme="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="color-scheme" content="light dark">
  <title>${escape(title)}</title>
  ${metadata(title, path)}
  <script>try { if (localStorage.getItem('answers-theme') === 'dark') document.documentElement.dataset.theme = 'dark'; } catch {}</script>
  ${fontLink}
  <link rel="stylesheet" href="/reading-page.css">
  ${path.startsWith('/books/') ? '<link rel="stylesheet" href="/books.css">' : ''}
  <script defer src="/reading-page.js"></script>
</head>
<body class="reading-route">
  ${symbols}
  ${record ? answerToolbar : toolbar}
  <dialog id="archive-drawer" aria-labelledby="sidebar-heading">${routeNav}</dialog>
  <main class="route-content">${content}</main>
  ${record ? '<script id="reading-data" type="application/json">' + json(record) + '</script>' : ''}
</body>
</html>
`;
}

function external(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
  } catch { return ''; }
}

function answerPage(item, androidTemplate = false) {
  const heading = answerHeading(item) || 'بلا عنوان';
  const original = external(item.url);
  const sourceUrl = original || external(item.appUrl);
  const pdf = external(item.pdf);
  const content = readerMarkup
    .replace(/<div class="reader-tools">[\s\S]*?(?=<\/header>)/u, '')
    .replace('</header>', () => '</header>' + readerTools)
    .replace('<h2 id="reader-title"></h2>', () => '<h2 id="reader-title">' + escape(item.title) + '</h2>')
    .replace('<time id="reader-date" dir="ltr"></time>',
      '<time id="reader-date" datetime="' + escape(item.date) + '" dir="ltr">' + escape(item.date) + '</time>')
    .replace('aria-label="نص السؤال والجواب"></div>',
      () => 'aria-label="نص السؤال والجواب">' + escape(item.body) + '</div>')
    .replace('download hidden>', pdf ? 'download href="' + escape(pdf) + '">' : 'download hidden>')
    .replace('<a id="original"', '<a id="original"' +
      (sourceUrl ? ' href="' + escape(sourceUrl) + '"' : ' hidden'))
    .replace('id="original-label">الرابط الأصلي', 'id="original-label">' + (original ? 'الرابط الأصلي' : 'مصدر التطبيق'));
  // يملأ أندرويد هذا القالب من فهرس الجهاز، حتى تعمل الأجوبة المضافة بعد تثبيت التطبيق.
  if (androidTemplate) return page(siteTitle, '/', content +
    '<p id="missing-reading" role="status" hidden>الجواب غير متاح في النسخة الحالية. <a href="/">العودة إلى الأجوبة</a></p>' +
    '<section class="related-answers" aria-labelledby="related-heading" hidden><h2 id="related-heading">أجوبة ذات صلة</h2><ul></ul></section>',
    { androidTemplate: true });
  const links = relatedAnswers.get(item.id).map(related =>
    '<li><a href="/answer/' + related.id + '/">' + escape(answerHeading(related)) + '</a></li>');
  const section = links.length
    ? '<section class="related-answers" aria-labelledby="related-heading"><h2 id="related-heading">أجوبة ذات صلة</h2><ul>' + links.join('') + '</ul></section>'
    : '';
  return page(heading, '/answer/' + item.id + '/', content + section, {
    id: item.id, title: item.title, date: item.date,
  });
}

// أدوات القراءة وملف PDF تستعمل وظائف الأرشيف نفسها في صفحة الجواب.
const readerScript = `'use strict';
const byId = id => document.getElementById(id);
const root = document.documentElement;
const themeButton = byId('theme-button');
` + part('    function updateTheme()', '    function setDate(', mainScript) + `
const menuButton = byId('menu-button');
const drawer = byId('archive-drawer');
const closeDrawer = byId('drawer-close');
const years = byId('years-heading').parentElement;
menuButton.addEventListener('click', () => {
  if (drawer.open) return;
  years.open = false;
  drawer.showModal();
  root.classList.add('browsing');
  menuButton.setAttribute('aria-expanded', 'true');
  closeDrawer.focus({ preventScroll: true });
});
function closeReadingDrawer(restoreFocus = true) {
  if (drawer.open) drawer.close();
  root.classList.remove('browsing');
  menuButton.setAttribute('aria-expanded', 'false');
  if (restoreFocus) menuButton.focus({ preventScroll: true });
}
closeDrawer.addEventListener('click', () => closeReadingDrawer());
drawer.addEventListener('close', () => {
  if (!drawer.open && root.classList.contains('browsing')) closeReadingDrawer();
});
window.addEventListener('ataqa:back', event => {
  if (!drawer.open) return;
  closeReadingDrawer();
  event.preventDefault();
});
window.addEventListener('pagehide', () => {
  if (drawer.open) closeReadingDrawer(false);
});
window.addEventListener('pageshow', event => {
  if (event.persisted && (drawer.open || root.classList.contains('browsing'))) {
    closeReadingDrawer(false);
  }
});
let pressedBackdrop = false;
drawer.addEventListener('pointerdown', event => { pressedBackdrop = event.target === drawer; });
drawer.addEventListener('click', event => {
  if (pressedBackdrop && event.target === drawer) closeReadingDrawer();
  pressedBackdrop = false;
});
` + part('    function safeLink(', '    let opener;', mainScript) + `
const readerBody = byId('reader-body');
const readingAnswer = readerBody && JSON.parse(byId('reading-data').textContent);
const androidReader = location.hostname === 'appassets.androidplatform.net';
if (androidReader && readerBody) {
  const unavailable = !readingAnswer.id;
  readerBody.closest('article').hidden = unavailable;
  byId('missing-reading').hidden = !unavailable;
  if (!unavailable) {
    root.classList.add('android-reader');
    document.title = readingAnswer.displayTitle || readingAnswer.title;
    byId('reader-title').textContent = readingAnswer.title;
    const date = byId('reader-date');
    date.textContent = date.dateTime = readingAnswer.date;
    readerBody.textContent = readingAnswer.body;
    const source = sourceOf(readingAnswer);
    const original = byId('original');
    original.hidden = !source.url;
    if (source.url) original.href = source.url;
    byId('original-label').textContent = source.label;
    const pdfUrl = safeLink(readingAnswer.pdf);
    const pdf = byId('pdf');
    if (pdfUrl) {
      pdf.href = pdfUrl;
      pdf.hidden = false;
    }
    const section = document.querySelector('.related-answers');
    for (const related of readingAnswer.related || []) {
      const li = document.createElement('li');
      const link = document.createElement('a');
      link.href = '/answer/' + related.id + '/';
      link.textContent = related.title;
      li.append(link);
      section.querySelector('ul').append(li);
    }
    section.hidden = !readingAnswer.related?.length;
  }
}
if (readingAnswer?.id) {
readingAnswer.body = readerBody.textContent;
const linkStatus = byId('answer-link-status');
const linkField = byId('answer-link-field');
const increaseReaderFont = byId('reader-font-increase');
const decreaseReaderFont = byId('reader-font-decrease');
function answerPermalink(answer) { return new URL('/answer/' + answer.id + '/', ${JSON.stringify(origin)}).href; }
` + part('    function showLinkStatus(', "    list.addEventListener('click'", mainScript)
  + part("    const readerFontStorageKey", "    closeReader.addEventListener('click'", mainScript)
  + part("    const pdfButton =", "    render();\n    warmSearchText();", mainScript)
  + part('    function foldLetters(', '    const termsIn', mainScript)
  + part('    function indexText(', '    // يضم الملف كامل بيانات الأجوبة', mainScript)
  + part('    function appendHighlighted(', '    function showSnippet(', mainScript) + `
// يفتح بحث الأرشيف تحت الترويسة، ويرسل الاستعلام إلى النتائج في الرئيسية.
const globalToggle = byId('route-global-toggle');
const globalBox = byId('route-global-search');
const globalQuery = byId('route-global-query');
function toggleGlobalSearch(visible) {
  globalBox.hidden = !visible;
  globalToggle.setAttribute('aria-expanded', String(visible));
  (visible ? globalQuery : globalToggle).focus();
}
globalToggle.addEventListener('click', () => toggleGlobalSearch(globalBox.hidden));
globalBox.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    event.preventDefault();
    toggleGlobalSearch(false);
  }
});
globalBox.addEventListener('submit', event => {
  globalQuery.value = globalQuery.value.trim();
  if (!globalQuery.value) event.preventDefault();
});

// تبقى إشارة المقطع الذي فتحه رابط البحث الأصلي متاحة بعد مسح البحث المحلي.
const focusRange = /^#p=(\\d+)\\.(\\d+)$/.exec(location.hash);
function restorePassage() {
  const [start, end] = focusRange ? focusRange.slice(1).map(Number) : [];
  if (!(start < end && end <= readingAnswer.body.length)) {
    readerBody.textContent = readingAnswer.body;
    return null;
  }
  const mark = document.createElement('mark');
  mark.className = 'reader-hit';
  mark.textContent = readingAnswer.body.slice(start, end);
  readerBody.replaceChildren(readingAnswer.body.slice(0, start), mark, readingAnswer.body.slice(end));
  return mark;
}
const openingPassage = focusRange && restorePassage();
if (openingPassage) {
  const jump = () => { if (openingPassage.isConnected) openingPassage.scrollIntoView({ block: 'start' }); };
  requestAnimationFrame(jump);
  document.fonts?.ready.then(jump);
}

// تُطبّق المطابقة على النص الموحّد، وتظل صيغة النص الأصلية معروضة.
const findToggle = byId('route-find-toggle');
const findBox = byId('route-find');
const findQuery = byId('route-find-query');
const findStatus = byId('route-find-status');
const findPrev = byId('route-find-prev');
const findNext = byId('route-find-next');
const field = indexText(readingAnswer.body);
const number = new Intl.NumberFormat('ar');
let marks = [], selected = -1;
function selectMatch(index) {
  if (!marks.length) return;
  marks[selected]?.classList.remove('reader-hit');
  selected = (index + marks.length) % marks.length;
  marks[selected].classList.add('reader-hit');
  findStatus.textContent = number.format(selected + 1) + ' من ' + number.format(marks.length);
  marks[selected].scrollIntoView({ block: 'start' });
}
function searchAnswer() {
  const needle = normalizeSearch(findQuery.value).trim();
  if (needle) {
    const literal = Array.from(needle, ch => '^$\\\\.*+?()[]{}|'.includes(ch) ? '\\\\' + ch : ch).join('');
    appendHighlighted(readerBody, field, new RegExp(literal, 'gu'));
    marks = Array.from(readerBody.querySelectorAll('mark'));
  } else {
    restorePassage();
    marks = [];
  }
  selected = -1;
  findPrev.disabled = findNext.disabled = marks.length < 2;
  findStatus.textContent = needle ? 'لا توجد مطابقات' : '';
  if (marks.length) selectMatch(0);
}
function toggleAnswerSearch(visible) {
  findBox.hidden = !visible;
  findToggle.setAttribute('aria-expanded', String(visible));
  if (visible) findQuery.focus();
  else {
    findQuery.value = '';
    searchAnswer();
    findToggle.focus({ preventScroll: true });
  }
}
findToggle.addEventListener('click', () => toggleAnswerSearch(findBox.hidden));
byId('route-find-close').addEventListener('click', () => toggleAnswerSearch(false));
findQuery.addEventListener('input', searchAnswer);
findPrev.addEventListener('click', () => selectMatch(selected - 1));
findNext.addEventListener('click', () => selectMatch(selected + 1));
window.addEventListener('ataqa:back', event => {
  if (event.defaultPrevented) return;
  if (!globalBox.hidden) toggleGlobalSearch(false);
  else if (!findBox.hidden) toggleAnswerSearch(false);
  else return;
  event.preventDefault();
});
findBox.addEventListener('submit', event => event.preventDefault());
findBox.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    event.preventDefault();
    toggleAnswerSearch(false);
  } else if (event.key === 'Enter' && event.target === findQuery) {
    event.preventDefault();
    selectMatch(selected + (event.shiftKey ? -1 : 1));
  }
});

// يختفي شريط إجراءات الجواب مع النزول، ويعود مع الصعود دون اهتزاز عند الحركات القصيرة.
const readerFoot = document.querySelector('.route-content .reader-foot');
if (readerFoot) {
  let lastScroll = Math.max(0, window.scrollY);
  let direction = 0;
  let travelled = 0;
  let frame = 0;
  const showReaderFoot = () => {
    readerFoot.classList.remove('reader-foot-hidden');
    readerFoot.removeAttribute('aria-hidden');
    readerFoot.inert = false;
  };
  const hideReaderFoot = () => {
    if (readerFoot.contains(document.activeElement)) return;
    readerFoot.classList.add('reader-foot-hidden');
    readerFoot.setAttribute('aria-hidden', 'true');
    readerFoot.inert = true;
  };
  const updateReaderFoot = () => {
    frame = 0;
    const current = Math.max(0, window.scrollY);
    const maximum = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const delta = current - lastScroll;
    const nextDirection = Math.sign(delta);
    if (nextDirection && nextDirection !== direction) {
      direction = nextDirection;
      travelled = 0;
    }
    travelled += Math.abs(delta);
    if (current <= 72 || maximum - current <= 28) {
      showReaderFoot();
      travelled = 0;
    } else if (direction > 0 && travelled >= 18) {
      hideReaderFoot();
      travelled = 0;
    } else if (direction < 0 && travelled >= 10) {
      showReaderFoot();
      travelled = 0;
    }
    lastScroll = current;
  };
  window.addEventListener('scroll', () => {
    if (!frame) frame = requestAnimationFrame(updateReaderFoot);
  }, { passive: true });
  window.addEventListener('pageshow', showReaderFoot);
  readerFoot.addEventListener('focusin', showReaderFoot);
}
}
`;

const homeNavigation = `
    const nativeArchive = location.hostname === 'appassets.androidplatform.net';
    const localReader = new URLSearchParams(location.search).has('offline') && !nativeArchive;
    const webRoutes = !localReader && (location.protocol === 'https:' || location.protocol === 'http:');
    function readingRoute(entry, match, start, end) {
      const path = '/answer/' + entry.answer.id + '/';
      if (match && start == null) {
        const positions = offsets(entry.body);
        start = positions[match[0]];
        end = positions[match[1]];
      }
      const leading = entry.answer.answerOffset == null ? (entry.answer.body.match(/^\\r?\\n/u)?.[0].length ?? 0) : 0;
      return Number.isInteger(start) && Number.isInteger(end) && end > start
        ? path + '#p=' + (start + leading) + '.' + (end + leading) : path;
    }
    function rememberListView() {
      history.replaceState({ ...history.state, archiveView: {
        category, year, order: sort.value, query: query.value, spoken, asksArchive,
        submittedQuestion, count: renderedCount, scroll: window.scrollY
      } }, '');
    }
    function restoreListView(view) {
      if (!view) return;
      query.value = view.query;
      sort.value = view.order;
      spoken = view.spoken;
      setArchiveMode(view.asksArchive);
      submittedQuestion = view.submittedQuestion;
      selectScope(view.category, view.year);
      render();
      while (renderedCount < Math.min(view.count, visibleResults.length) && appendCards()) {}
      if (asksArchive) {
        Promise.resolve(showArchiveResults()).finally(() => requestAnimationFrame(() => scrollTo(0, view.scroll)));
      }
      requestAnimationFrame(() => scrollTo(0, view.scroll));
    }
    document.addEventListener('click', event => {
      const link = event.target.closest('a[data-reading-route]');
      if (webRoutes && link && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) rememberListView();
    }, { capture: true });
`;

let home = raw;
// تُطبّق الصياغة على رسائل الواجهة وحدها، بعيدًا عن سجل الأجوبة.
const formalCopy = new Map([
  ['عم بسمعك… احكِ سؤالك.', 'جارٍ الاستماع… تفضّل بطرح سؤالك.'],
  ['ما وصل صوت واضح. احكِ بعد ما تظهر عبارة «عم بسمعك».', 'لم يُلتقط صوت واضح. انتظر ظهور عبارة «جارٍ الاستماع»، ثم تكلّم.'],
  ['في لوحة المفاتيح، اضغط أيقونة الميكروفون واحكِ سؤالك، ثم اضغط بحث.', 'اضغط على أيقونة الميكروفون في لوحة المفاتيح، ثم أملِ سؤالك واضغط على زر البحث.'],
  ['راجع النص أو عدّله، ثم اضغط سهم الإرسال.', 'راجع النص وعدّله إن لزم، ثم اضغط على سهم الإرسال.'],
  ['اكتب سؤالك واضغط Enter، أو احكِه بالمايك.', 'اكتب سؤالك واضغط على مفتاح الإدخال، أو استخدم الميكروفون لطرحه.'],
  ['ما لقيت مقاطع قريبة. جرّب تذكر موضوع السؤال أو كلمات أدق.', 'لم أجد مقاطع ذات صلة بسؤالك. جرّب تحديد الموضوع أو استخدام كلمات أدق.'],
  ['أذِن للميكروفون لهذا الموقع من إعدادات المتصفح، وتأكد من إذن الميكروفون للمتصفح في إعدادات الهاتف.', 'اسمح للموقع باستخدام الميكروفون من إعدادات المتصفح، وتحقّق من أن المتصفح لديه إذن استخدامه في إعدادات هاتفك.'],
]);
const interfaceScriptStart = home.indexOf("    'use strict';", home.indexOf('id="dataset"'));
if (interfaceScriptStart < 0) throw new Error('Missing interface script.');
let interfaceScript = home.slice(interfaceScriptStart);
for (const [current, formal] of formalCopy) {
  interfaceScript = replaceOnce(interfaceScript, current, formal);
}
home = home.slice(0, interfaceScriptStart) + interfaceScript;
// تفصل المطابقة النصية عن ترتيب التاريخ، كي لا يسبق تطابقُ المتن تطابقَ العنوان.
home = replaceOnce(home, "        phrase: words.join(' '),",
  "        phrase: words.join(' '),\n        literalPhrase: termsIn(value).join(' '),");
home = replaceOnce(home, '      const titlePhrase = entry.title.normalized.includes(phrase);',
  `      const titleWords = entry.searchTitle ??= termsIn(entry.answer.title.replace(answerTitlePrefix, '')).join(' ');
      const cleanPhrase = search.literalPhrase;
      const titlePhrase = (' ' + titleWords + ' ').includes(' ' + cleanPhrase + ' ');`);
home = replaceOnce(home, '        bodyMatch: bodyPhrase,',
  `        tier: titleWords === cleanPhrase ? 4 : titlePhrase ? 3 : bodyPhrase ? 2 : titleCovered === terms.length ? 1 : 0,
        bodyMatch: bodyPhrase,`);
home = replaceOnce(home, '        if (search.terms.length) results.sort((a, b) => b.score - a.score);',
  '        if (search.terms.length) results.sort(compareSearchResults);');
home = replaceOnce(home,
  `      if (sort.value === 'newest') results.sort((a, b) => dateOrder(b, a));
      if (sort.value === 'oldest') results.sort(dateOrder);`,
  `      if (!search.terms.length && sort.value === 'newest') results.sort((a, b) => dateOrder(b, a));
      if (!search.terms.length && sort.value === 'oldest') results.sort(dateOrder);`);
home = replaceOnce(home, '    const dateOrder = (a, b) => a.entry.answer.date.localeCompare(b.entry.answer.date);',
  `    const dateOrder = (a, b) => a.entry.answer.date.localeCompare(b.entry.answer.date);
    function compareSearchResults(a, b) {
      return b.tier - a.tier || b.score - a.score ||
        (sort.value === 'oldest' ? dateOrder(a, b) : dateOrder(b, a));
    }`);
home = replaceOnce(home, '<!-- خيارات التثبيت والقراءة دون اتصال -->', mobileOptions);
home = replaceOnce(home, '<details class="years" open>', '<details class="years">');
home = replaceOnce(home, "byId('years-heading').parentElement.open = true;",
  "byId('years-heading').parentElement.open = false;");
home = replaceOnce(home, '      drawer.showModal();',
  "      byId('years-heading').parentElement.open = false;\n      drawer.showModal();");
if (home.includes('property="og:title"')) {
  home = replaceOnce(home, /  <link rel="icon" type="image\/png"[\s\S]*?(?=<\/head>)/, '');
}
home = replaceOnce(home, '</head>', '  ' + metadata(siteTitle, '/') +
  '\n  <style>a.card,a.side-button,a.passage-title,a.reference-title,a.proposal-quote{text-decoration:none}</style>\n</head>');
home = replaceOnce(home, '    function answerPermalink(answer) {', homeNavigation + '\n    function answerPermalink(answer) {');
home = home.replace(/^    function answerPermalink\(answer\) \{\n[\s\S]*?^    \}/m,
  `    function answerPermalink(answer) {\n      return new URL('/answer/' + encodeURIComponent(answer.id) + '/', ${JSON.stringify(origin)}).href;\n    }`);
home = replaceOnce(home, "      const card = document.createElement('button');\n      card.type = 'button';",
  "      const card = document.createElement(webRoutes ? 'a' : 'button');\n      if (webRoutes) card.dataset.readingRoute = '';\n      else card.type = 'button';");
home = replaceOnce(home, "      card.setAttribute('aria-haspopup', 'dialog');",
  "      if (!webRoutes) card.setAttribute('aria-haspopup', 'dialog');");
home = replaceOnce(home, '        renderedMatches.set(entry.answer.id, range);',
  "        renderedMatches.set(entry.answer.id, range);\n        if (webRoutes) item.firstElementChild.href = readingRoute(entry, range);");
for (const [element, kind, indent] of [
  ['title', 'passage-title', '        '],
  ['open', 'reference-title', '          '],
  ['quote', 'proposal-quote', '          '],
]) {
  home = replaceOnce(home,
    indent + "const " + element + " = document.createElement('button');\n" + indent + element + ".type = 'button';\n" + indent + element + ".className = '" + kind + "';",
    indent + "const " + element + " = document.createElement(webRoutes ? 'a' : 'button');\n" +
    indent + "if (webRoutes) {\n" + indent + "  " + element + ".href = readingRoute(entry, undefined, start, end);\n" +
    indent + "  " + element + ".dataset.readingRoute = '';\n" + indent + "} else " + element + ".type = 'button';\n" +
    indent + element + ".className = '" + kind + "';");
}
home = replaceOnce(home, "        title.setAttribute('aria-haspopup', 'dialog');", "        if (!webRoutes) title.setAttribute('aria-haspopup', 'dialog');");
home = replaceOnce(home, "        title.addEventListener('click', openPassage);", "        if (!webRoutes) title.addEventListener('click', openPassage);");
for (const element of ['open', 'quote']) {
  home = replaceOnce(home, "          " + element + ".addEventListener('click',",
    "          if (!webRoutes) " + element + ".addEventListener('click',");
}
home = replaceOnce(home, '    function openReader(entry, trigger, matcher, match, start, end) {',
  `    function openReader(entry, trigger, matcher, match, start, end) {
      if (webRoutes) {
        rememberListView();
        const legacy = new URLSearchParams(location.search).has('answer');
        location[legacy ? 'replace' : 'assign'](readingRoute(entry, match, start, end));
        return;
      }`);
home = replaceOnce(home, /<button class="side-button bio-nav"[\s\S]*?<\/button>/u, markup => markup
  .replace(/^<button[^>]*>/u, booksNav + '\n        <a class="side-button bio-nav" id="bio-nav" href="/about/" data-reading-route>')
  .replace(/<\/button>$/u, '</a>'));
home = replaceOnce(home, "    bioNav.addEventListener('click', () => {",
  `    bioNav.addEventListener('click', event => {
      if (webRoutes) {
        return;
      }
      event.preventDefault();`);
home = replaceOnce(home, '    render();\n    warmSearchText();',
  `    render();
    if (webRoutes || localReader) {
      const view = history.state?.archiveView;
      if (view) restoreListView(view);
      else {
        const params = new URLSearchParams(location.search);
        query.value = (params.get('q') || '').trim().slice(0, 160);
        const requestedCategory = params.get('category');
        const requestedYear = params.get('year');
        selectScope(categories.has(requestedCategory) ? requestedCategory : 'all',
          years.includes(requestedYear) ? requestedYear : 'all');
        if (query.value) render();
      }
    }
    warmSearchText();`);
home = replaceOnce(home, '        openReader(entry, trigger || query);',
  `        const passage = /^#p=(\\d+)\\.(\\d+)$/u.exec(location.hash);
        const leading = entry.answer.answerOffset == null ? (entry.answer.body.match(/^\\r?\\n/u)?.[0].length ?? 0) : 0;
        const start = passage && Math.max(0, Number(passage[1]) - leading);
        const end = passage && Math.max(0, Number(passage[2]) - leading);
        openReader(entry, trigger || query, undefined, undefined, start, end);`);

await mkdir(out, { recursive: true });
// الملفات الصغيرة المشتركة مع نسخة أندرويد؛ بيانات الأجوبة تبقى مضمّنة في الصفحة.
const mobileSource = join(project, 'src', 'mobile');
const mobileOut = join(out, 'mobile');
await mkdir(mobileOut, { recursive: true });
await Promise.all([
  ...['answer-actions.js', 'install.js', 'install.css', 'button-hints.js', 'icon-192.png', 'icon-512.png',
    'amiri-regular.woff2', 'amiri-bold.woff2', 'Amiri-OFL.txt'].map(name =>
    copyFile(join(mobileSource, name), join(mobileOut, name))),
  copyFile(join(mobileSource, 'manifest.webmanifest'), join(out, 'manifest.webmanifest')),
  copyFile(join(mobileSource, 'offline-worker.js'), join(out, 'offline-worker.js')),
  copyFile(join(project, 'scripts', 'answer-updates', 'Tajawal-Regular.ttf'), join(mobileOut, 'tajawal-regular.ttf')),
  copyFile(join(project, 'scripts', 'answer-updates', 'Tajawal-Bold.ttf'), join(mobileOut, 'tajawal-bold.ttf')),
]);
if (downloadableApk) {
  await mkdir(join(out, 'downloads'), { recursive: true });
  await copyFile(join(project, 'assets', 'AtaQA.apk'), join(out, 'downloads', 'AtaQA.apk'));
  await writeFile(join(out, '_headers'), '/downloads/AtaQA.apk\n  Content-Type: application/vnd.android.package-archive\n  Cache-Control: no-cache\n');
}
const pdfFiles = resolve(bookFiles ?? join(assets, 'book-pdfs'));
const chunkSize = 16 * 1024 * 1024;
const pagesAssetLimit = 25 * 1024 * 1024;
const filesDir = join(out, 'books', 'files');
const chunkedPdfs = {};

// تحافظ الأجزاء على رابط التنزيل الأصلي حتى عندما يتجاوز ملف PDF حد Pages.
async function writePdfChunks(pdf, route, directory) {
  const targetDirectory = join(out, directory.slice(1));
  await mkdir(targetDirectory, { recursive: true });
  for (let offset = 0; offset < pdf.length; offset += chunkSize) {
    const index = offset / chunkSize;
    await writeFile(join(targetDirectory, index + '.bin'), pdf.subarray(offset, offset + chunkSize));
  }
  chunkedPdfs[route] = { size: pdf.length, directory };
}

const tafsir = await readFile(join(pdfFiles, 'tafsir.pdf'));
if (tafsir.subarray(0, 5).toString() !== '%PDF-') throw new Error('Invalid tafsir PDF');
await writePdfChunks(tafsir, '/books/files/tafsir.pdf', '/books/files/_tafsir');

const collectedPdf = await readFile(join(dirname(source), 'Ajwibat-Al-Amir.pdf'));
if (collectedPdf.subarray(0, 5).toString() !== '%PDF-') throw new Error('Invalid collected answers PDF');
if (collectedPdf.length > pagesAssetLimit) {
  await rm(join(out, 'Ajwibat-Al-Amir.pdf'), { force: true });
  await writePdfChunks(collectedPdf, '/Ajwibat-Al-Amir.pdf', '/assets/_collected-answers');
} else {
  await writeFile(join(out, 'Ajwibat-Al-Amir.pdf'), collectedPdf);
}

for (const book of books.filter(book => book.theme !== 'tafsir')) {
  const file = await readFile(join(pdfFiles, book.theme + '.pdf'));
  if (file.subarray(0, 5).toString() !== '%PDF-') throw new Error('Invalid PDF: ' + book.theme);
  await writeFile(join(filesDir, book.theme + '.pdf'), file);
}
const datasetTag = '<script id="dataset" type="application/json">';
const datasetStart = home.indexOf(datasetTag) + datasetTag.length;
const datasetEnd = home.indexOf('</script>', datasetStart);
const catalog = answers.map(item => ({
  ...item, displayTitle: answerHeading(item),
  relatedIds: relatedAnswers.get(item.id).map(related => related.id),
}));
home = home.slice(0, datasetStart) + json(catalog) + home.slice(datasetEnd);

await Promise.all([
  writeFile(join(out, '_worker.js'), bookWorker(chunkedPdfs, chunkSize)),
  writeFile(join(out, '_routes.json'), JSON.stringify({ version: 1, include: Object.keys(chunkedPdfs), exclude: [] })),
  writeFile(join(out, 'index.html'), home),
  writeFile(join(out, '_android-reading.html'), answerPage({
    id: 0, title: '', date: '', body: '',
  }, true)),
  writeFile(join(out, 'reading-page.css'), style + readerCss),
  writeFile(join(out, 'books.css'), booksCss),
  writeFile(join(out, 'reading-page.js'), readerScript),
  ...['favicon.png', 'share-header.png'].map(name => copyFile(join(assets, name), join(out, name))),
]);

async function writePage(path, content) {
  const directory = join(out, path);
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'index.html'), content);
}
const ids = new Set();
for (const item of answers) {
  if (!Number.isSafeInteger(item.id) || item.id < 1 || ids.has(item.id)) throw new Error('Invalid answer ID.');
  ids.add(item.id);
}
await Promise.all([
  ...answers.map(item => writePage('answer/' + item.id, answerPage(item))),
  writePage('books', page(booksTitle, '/books/', booksMarkup(escape))),
  ...books.map(book => writePage('books/' + book.theme,
    page(bookTitle(book), '/books/' + book.theme + '/', bookReaderMarkup(book, escape)))),
  writePage('about', page('نبذة عن الأمير العالم عطاء بن خليل أبو الرشتة', '/about/',
    biography.replace('aria-labelledby="bio-title" hidden', 'aria-labelledby="bio-title"')
      .replace(/<button[^>]+class="[^"]*bio-back[^"]*"[^>]*>[\s\S]*?<\/button>/, ''))),
]);
console.log('Built ' + ids.size + ' reading pages and the biography.');
