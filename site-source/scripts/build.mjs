import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// يُحفظ القالب والبيانات في ملفات منفصلة لتسهيل مراجعة الكود وتحديث الأجوبة.
const root = fileURLToPath(new URL('../', import.meta.url));
const marker = '<script id="dataset" type="application/json">[]</script>';
const [template, contents] = await Promise.all([
  readFile(join(root, 'src/index.html'), 'utf8'),
  readFile(join(root, 'data/answers.json'), 'utf8'),
]);
const records = JSON.parse(contents);
if (!Array.isArray(records) || !records.length || template.split(marker).length !== 2) {
  throw new Error('The archive template or answer records are invalid.');
}

const staging = await mkdtemp(join(tmpdir(), 'ataqa-build-'));
try {
  // يمنع ترميز علامة الإغلاق داخل النص من إنهاء عنصر البيانات في HTML.
  const data = JSON.stringify(records).replaceAll('<', '\\u003c');
  const input = join(staging, 'index.html');
  await Promise.all([
    writeFile(input, template.replace(marker, () => marker.replace('[]', () => data))),
    copyFile(join(root, 'assets/Ajwibat-Al-Amir.pdf'), join(staging, 'Ajwibat-Al-Amir.pdf')),
  ]);
  const result = spawnSync(process.execPath, [join(root, 'scripts/ataqa-share/build-share-pages.mjs'),
    input, join(root, 'dist')], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Site generation failed.');
} finally {
  await rm(staging, { recursive: true, force: true });
}
