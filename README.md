# AtaQA | أرشيف الأجوبة ومكتبة الكتب

- [الموقع المنشور](https://ataqa.pages.dev/)
- [تصفّح الشيفرة والبيانات](./site-source)
- [إصدار GitHub المراجع v1.0.0](https://github.com/duhuwesal-cloud/ataqa-source/releases/tag/v1.0.0)
- [تنزيل الحزمة v1.0.0](https://ataqa-source.pages.dev/AtaQA-source.zip)

تتضمن الحزمة الكود المشروح بالعربية، وبيانات الأجوبة، وملفات الكتب، وتعليمات النشر. تحتوي على 975 صفحة جواب وخمس صفحات كتب تُولّد عند البناء.

## البناء من المستودع أو الحزمة

يتطلب Node.js 22 أو أحدث.

عند العمل من GitHub، ادخل إلى مجلد `site-source` أولًا. عند العمل من الحزمة، شغّل الأوامر من المجلد الذي يحتوي على `package.json`.

```sh
npm run build
npm run verify
npm run preview
```

القالب في `src/index.html` والبيانات في `data/answers.json`. سكربتات البناء والقراءة ومكتبة الكتب في `scripts/`. يوضح دليل الحزمة طريقة نشر المشروع على نطاق Cloudflare Pages تختاره.

بصمة SHA-256 للحزمة: `f6d6da3987d23d6d339a0e5261096faa4848390b2ac2fb51c6f1bf99d592452e`.
