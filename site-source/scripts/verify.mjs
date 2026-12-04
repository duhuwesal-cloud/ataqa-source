import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
const source = JSON.parse(await read('data/answers.json'));
const home = await read('dist/index.html');
const tag = '<script id="dataset" type="application/json">';
const start = home.indexOf(tag) + tag.length;
const end = home.indexOf('</script>', start);
assert.ok(start >= tag.length && end > start);
const exported = JSON.parse(home.slice(start, end));
assert.deepEqual(exported.map(({ displayTitle, relatedIds, ...answer }) => answer), source,
  'Published answer data differs from its source.');
const catalog = new Map(exported.map(answer => [answer.id, answer]));
const android = await read('dist/_android-reading.html');
assert.ok(android.includes('id="route-find-toggle"'));
assert.ok(android.includes('id="reading-data" type="application/json">{"androidTemplate":true}'));
const answerActions = await read('dist/mobile/answer-actions.js');
const mobileCss = await read('dist/mobile/install.css');
const readingPage = await read('dist/reading-page.js');
const readingCss = await read('dist/reading-page.css');
// الحفظ له نجمة ظاهرة واحدة، ولا يُكرّر داخل قائمة النقاط الثلاث.
assert.ok(answerActions.includes('class="answer-save-icon"'));
assert.ok(!answerActions.includes('data.saveMenuId'));
assert.ok(!answerActions.includes('data-save-menu-id'));
assert.ok(mobileCss.includes('.route-font-tools > .answer-save'));
assert.ok(readingPage.includes("reader-foot-hidden"));
assert.ok(readingPage.includes("travelled >= 18"));
assert.match(readingCss, /\.route-content \.route-font-tools \{[\s\S]*?display: flex; direction: rtl;/u);
assert.match(readingCss, /\.route-content \.route-font-tools \.reader-font-controls \{[\s\S]*?display: flex; direction: rtl;/u);
assert.match(readingCss, /\.route-content \.route-font-tools \.route-find-toggle \{[\s\S]*?flex: 1 1 116px;/u);
assert.ok(!readingCss.includes('display: contents'));
assert.ok(answerActions.includes('classList.add("has-answer-save")'));
const ids = new Set(source.map(answer => answer.id));
assert.equal(ids.size, source.length);
const folders = await readdir(fileURLToPath(new URL('../dist/answer/', import.meta.url)));
assert.equal(folders.length, ids.size, 'Use a fresh output folder when removing answers.');

// يتحقق من صفحة كل جواب ومن حدود عدد الروابط المقترحة ووجود وجهاتها.
for (const { id } of source) {
  const html = await read('dist/answer/' + id + '/index.html');
  assert.match(html, /id="reader-body"/u);
  assert.match(html, /property="og:title"/u);
  const related = html.match(/<section class="related-answers".*?<\/section>/u)?.[0] ?? '';
  const targets = [...related.matchAll(/href="\/answer\/(\d+)\/"/gu)].map(match => Number(match[1]));
  assert.ok(targets.length <= 3 && new Set(targets).size === targets.length);
  assert.ok(targets.every(target => ids.has(target) && target !== id));
  assert.deepEqual(catalog.get(id).relatedIds, targets, 'Android and web related links differ.');
}
const books = await read('dist/books/index.html');
for (const name of ['tafsir', 'fiqh', 'economy', 'gulf', 'industry']) {
  assert.ok(books.includes('/books/' + name + '/'));
  assert.ok((await read('dist/books/' + name + '/index.html')).includes('/books/files/' + name + '.pdf'));
}
assert.ok(!books.includes('drive.google.com'));
console.log('Verified archive integrity, ' + ids.size + ' answer routes, and all 5 book readers.');
