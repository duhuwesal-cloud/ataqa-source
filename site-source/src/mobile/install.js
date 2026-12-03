import './answer-actions.js';
import './button-hints.js';

// تعرض الأدوات نفسها في القائمة الجانبية للصفحة الرئيسية وصفحات القراءة.
const options = document.querySelector('[data-mobile-options]');
const save = document.querySelector('[data-save-offline]');
const install = document.querySelector('[data-install-web]');
const message = document.querySelector('[data-mobile-status]');
let prompt;
if (location.hostname === 'appassets.androidplatform.net') {
  if (options) options.hidden = true;
} else if (options) {
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    prompt = event;
  });
  window.addEventListener('appinstalled', () => {
    prompt = null;
    if (message) message.textContent = 'تم تثبيت التطبيق.';
  });
  install?.addEventListener('click', async () => {
    if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) {
      message.textContent = 'التطبيق مثبت على جهازك.';
      return;
    }
    if (!prompt) {
      message.textContent = 'على آيفون: افتح Safari واضغط مشاركة ثم إضافة إلى الشاشة الرئيسية. على أندرويد: افتح قائمة Chrome واضغط تثبيت التطبيق أو إضافة إلى الشاشة الرئيسية.';
      return;
    }
    try {
      await prompt.prompt();
      const result = await prompt.userChoice;
      message.textContent = result.outcome === 'accepted' ? 'تم طلب التثبيت.' : '';
    } catch {
      message.textContent = 'تعذّر فتح نافذة التثبيت. جرّب خيار إضافة إلى الشاشة الرئيسية من قائمة المتصفح.';
    } finally {
      prompt = null;
    }
  });
  if ('serviceWorker' in navigator) {
    const worker = navigator.serviceWorker.register('/offline-worker.js');
    worker.catch(() => {});
    window.addEventListener('online', () => {
      worker.then(() => navigator.serviceWorker.ready)
        .then(ready => ready.active?.postMessage({ action: 'refresh-saved-archive' }))
        .catch(() => {});
    });
    save?.addEventListener('click', async () => {
      save.disabled = true;
      message.textContent = 'جارٍ حفظ الأجوبة على جهازك…';
      let timeout;
      try {
        await worker;
        const ready = await navigator.serviceWorker.ready;
        const channel = new MessageChannel();
        const result = await new Promise(resolve => {
          timeout = setTimeout(() => resolve({ ok: false }), 120_000);
          channel.port1.onmessage = event => resolve(event.data);
          ready.active.postMessage({ action: 'save-archive' }, [channel.port2]);
        });
        if (!result.ok) throw new Error('Saving failed');
        message.textContent = 'حُفظت الأجوبة كاملة. يمكنك البحث والقراءة بدون إنترنت.';
        save.querySelector('span').textContent = 'تحديث النسخة المحفوظة';
      } catch {
        message.textContent = 'تعذّر إكمال الحفظ. تحقّق من الاتصال ومساحة التخزين ثم أعد المحاولة.';
      } finally {
        clearTimeout(timeout);
        save.disabled = false;
      }
    });
  } else if (save) {
    save.hidden = true;
  }
}

// نسخة أندرويد تستعمل أدوات المشاركة والحفظ الخاصة بالنظام عند توفرها.
if (location.hostname === 'appassets.androidplatform.net' && window.AtaqaAndroid) {
  if (!navigator.share) navigator.share = async ({ title, text, url }) => {
    window.AtaqaAndroid.share([title, text, url].filter(Boolean).join('\n'));
  };
  document.addEventListener('click', async event => {
    const anchor = event.target.closest('a[download]');
    if (!anchor?.href.startsWith('blob:') || !anchor.download.endsWith('.pdf')) return;
    event.preventDefault();
    try {
      const blob = await fetch(anchor.href).then(response => response.blob());
      const reader = new FileReader();
      reader.onload = () => window.AtaqaAndroid.savePdf(anchor.download, reader.result.split(',')[1]);
      reader.readAsDataURL(blob);
    } catch {
      alert('تعذّر تجهيز ملف PDF للحفظ.');
    }
  }, { capture: true });
  window.addEventListener('ataqa-catalog-updated', () => {
    if (document.querySelector('[data-reload-archive]')) return;
    const refresh = document.createElement('button');
    refresh.type = 'button';
    refresh.dataset.reloadArchive = '';
    refresh.className = 'side-button mobile-refresh';
    refresh.textContent = 'أجوبة جديدة متاحة · عرض التحديث';
    refresh.addEventListener('click', () => location.reload());
    document.body.append(refresh);
  });
}
