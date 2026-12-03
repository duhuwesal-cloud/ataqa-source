# AtaQA | أرشيف الأجوبة ومكتبة الكتب

[الموقع المنشور](https://ataqa.pages.dev/)

واجهة عربية للأجوبة ومكتبة كتب بصفحات قراءة مستقلة. يحتوي هذا المصدر على بيانات الأجوبة وملفات PDF الأصلية وتعليمات البناء. مجلد `dist` يُولّد عند البناء.

## تشغيل الموقع ونشره

يتطلب البناء Node.js 22 أو أحدث:

```sh
npm run build
npm run verify
npm run preview
```

للنشر على مشروع Cloudflare Pages خاص بك، حدّد نطاقه قبل البناء كي توجّه روابط المشاركة ومعايناتها إلى النطاق الصحيح:

```sh
ATAQA_SITE_URL=https://your-project.pages.dev npm run build
npm run verify
npx --yes wrangler@4.170.0 pages deploy dist --project-name=your-project
```

يحمل ناتج البناء `_worker.js` و`_routes.json` لخدمة ملف التفسير الكبير من رابط PDF واحد. انشر مجلد `dist` كاملًا باستخدام Wrangler.

## أين أعدّل؟

| الملف | دوره |
|---|---|
| `src/index.html` | هيكل الواجهة، تنسيقها، والبحث والتصفّح |
| `data/answers.json` | بيانات الأجوبة المضمّنة عند البناء |
| `assets/Ajwibat-Al-Amir.pdf` | ملف الأجوبة الكامل |
| `scripts/build.mjs` | تجميع القالب والبيانات وتشغيل بناء الصفحات |
| `scripts/ataqa-share/build-share-pages.mjs` | القارئ، النبذة، ومعاينات المشاركة |
| `scripts/ataqa-share/books.mjs` | فهرس الكتب والأغلفة وصفحات القراءة |
| `scripts/ataqa-share/book-serving.mjs` | تنزيل كتاب التفسير وخدمة نطاقات القراءة |
| `scripts/ataqa-share/related-answers.mjs` | اختيار روابط الأجوبة ذات الصلة |
| `scripts/verify.mjs` | تدقيق الناتج بعد البناء |

## النسختان الخاصة والعامة

اعتمد نسخة العمل الخاصة مصدرًا للتعديلات. انقل إلى النسخة العامة قائمة ملفات المصدر المذكورة أعلاه مع `package.json` و`.gitignore` ودليل التشغيل وملفات أغلفة الكتب وملفات PDF. تُراجع النسخة العامة قبل نشرها، وتُحفظ بيانات اعتماد النشر في إعدادات المستودع الخاص. يتطلب ربط النسختين تلقائيًا صلاحية كتابة على المستودع العام.

## تطبيق الويب وتطبيق أندرويد

- إعدادات تطبيق الويب وأزرار التثبيت والحفظ في `src/mobile/`. يحفظ العامل الصفحة الرئيسية وملفاتها مرة واحدة، ويستخدم نصوص الأجوبة المضمّنة فيها عند انقطاع الاتصال.
- رابط `/downloads/AtaQA.apk` يظهر عند وجود الإصدار الموقّع في `assets/AtaQA.apk`. تنزَّل الكتب وملف الأجوبة الكامل حسب الطلب.
- ملف APK يضم الواجهة والأجوبة الحالية. عند العودة للتطبيق مع اتصال، يتحقق من نسخة Cloudflare ويحتفظ بآخر مجموعة بيانات مكتملة.

لبناء إصدار أندرويد، شغّل `npm run build` أولًا. يتطلب سكربت `android/build-apk.sh` أدوات Android SDK Build Tools وملف `android.jar` وJava 21. مرّر المسارات في `ATAQA_ANDROID_TOOLS` و`ATAQA_ANDROID_PLATFORM`، ومرّر مساري اعتماد التوقيع الخاص في `ATAQA_ANDROID_KEYSTORE` و`ATAQA_ANDROID_PASSWORD_FILE`. ارفع رقم الإصدار في `android/AndroidManifest.xml` قبل إصدار تحديث، واستخدم مفتاح الإصدار نفسه.

```sh
bash android/build-apk.sh /path/to/AtaQA.apk
```

ملفات مفتاح التوقيع تحفظ في مكان خاص خارج المستودع. تُختبر النسخة من دون اتصال قبل استبدال ملف APK المنشور.
