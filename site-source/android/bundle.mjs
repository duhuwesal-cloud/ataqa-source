import { copyFile, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const [builtPath, packagedPath] = process.argv.slice(2);
const built = resolve(builtPath);
const packaged = resolve(packagedPath);
const home = await readFile(join(built, 'index.html'), 'utf8');
const marker = '<script id="dataset" type="application/json">';
const start = home.indexOf(marker) + marker.length;
const end = home.indexOf('</script>', start);
if (start === marker.length - 1 || end < start) throw new Error('Missing answer data');
const catalog = home.slice(start, end);
const answers = JSON.parse(catalog);
if (!answers.length) throw new Error('Empty answer data');

// الأجوبة وواجهة العرض ملفان مستقلان، حتى يُحدّث التطبيق الأجوبة دون استبدال شيفرته.
// يحوي القالب عناصر القارئ المشترك، وتُضاف بيانات جواب واحد لكل مسار محلي.
const shell = await readFile(join(built, '_android-reading.html'), 'utf8');
const placeholder = '{"androidTemplate":true}';
const [beforeRecord, afterRecord, extra] = shell.split(placeholder);
if (afterRecord === undefined || extra !== undefined) throw new Error('Invalid Android reader template');

const web = join(packaged, 'web');
await mkdir(web, { recursive: true });
await Promise.all([
  writeFile(join(packaged, 'index-start.html'), home.slice(0, start)),
  writeFile(join(packaged, 'index-end.html'), home.slice(end)),
  writeFile(join(packaged, 'answers.json'), catalog),
  writeFile(join(packaged, 'related-answers.json'), JSON.stringify(
    Object.fromEntries(answers.map(({ id, relatedIds }) => [id, relatedIds]))
  )),
  writeFile(join(packaged, 'reader-start.html'), beforeRecord),
  writeFile(join(packaged, 'reader-end.html'), afterRecord),
  ...['favicon.png', 'share-header.png', 'reading-page.css', 'reading-page.js', 'books.css'].map(
    name => copyFile(join(built, name), join(web, name)),
  ),
  cp(join(built, 'mobile'), join(web, 'mobile'), { recursive: true }),
  cp(join(built, 'about'), join(web, 'about'), { recursive: true }),
  cp(join(built, 'books'), join(web, 'books'), {
    recursive: true,
    filter: file => !file.slice(join(built, 'books').length).startsWith('/files'),
  }),
]);
