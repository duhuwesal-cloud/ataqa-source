const author = 'عطاء بن خليل أبو الرشتة';
export const booksTitle = 'كتب العالم الجليل ' + author;

// هذه الفهارس تربط الأغلفة وصفحات القراءة بملفات PDF الأصلية المستضافة على الموقع.
export const books = [
  { title: 'التيسير في أصول التفسير', subtitle: 'سورة البقرة', theme: 'tafsir' },
  { title: 'تيسير الوصول إلى الأصول', subtitle: 'دراسات في أصول الفقه', theme: 'fiqh' },
  { title: 'الأزمات الاقتصادية', subtitle: 'واقعها ومعالجاتها من وجهة نظر الإسلام', theme: 'economy' },
  { title: 'الغزوة الصليبية الجديدة في الجزيرة والخليج', theme: 'gulf' },
  { title: 'سياسة التصنيع وبناء الدولة صناعيًا', subtitle: 'من وجهة نظر الإسلام', theme: 'industry' },
];

export const bookTitle = ({title, subtitle}) => subtitle ? title + ' – ' + subtitle : title;
const bookPdf = book => '/books/files/' + book.theme + '.pdf';
function downloadLink(book, escape) {
  return `<a class="book-download" href="${bookPdf(book)}" download="${escape(bookTitle(book))}.pdf"
    aria-label="تنزيل ${escape(bookTitle(book))}"><svg class="icon" aria-hidden="true"><use href="#i-download"></use></svg> تنزيل الكتاب</a>`;
}

export function booksMarkup(escape) {
  const cards = books.map(book => {
    const {title, subtitle, theme} = book;
    const fullTitle = bookTitle(book);
    return `<li class="book-card">
      <a class="book-preview" href="/books/${theme}/" aria-label="معاينة ${escape(fullTitle)}">
        <div class="book-jacket jacket-${theme}" aria-hidden="true">
          <span class="book-frame"></span><i class="cover-motif"></i>
          <span class="cover-author">${author}</span>
          <strong>${escape(title)}</strong>
          ${subtitle ? '<span class="cover-subtitle">' + escape(subtitle) + '</span>' : ''}
        </div>
      </a>
      <h2>${escape(fullTitle)}</h2>
      ${downloadLink(book, escape)}
    </li>`;
  });
  return `<section class="book-library" aria-labelledby="books-heading">
    <div class="library-heading">
      <h1 id="books-heading">${booksTitle}</h1>
    </div>
    <ul class="book-grid">${cards.join('\n')}</ul>
  </section>`;
}

export function bookReaderMarkup(book, escape) {
  const title = escape(bookTitle(book));
  const pdf = bookPdf(book);
  return `<section class="book-library book-reader" aria-labelledby="books-heading">
    <div class="library-heading">
      <a href="/books/">العودة إلى مكتبة الكتب</a>
      <h1 id="books-heading">${title}</h1>
      <div class="book-reader-actions">
        ${downloadLink(book, escape)}
        <a class="book-download" href="${pdf}">فتح ملف PDF</a>
      </div>
    </div>
    <object class="book-pdf" data="${pdf}" type="application/pdf" aria-label="${title}">
      <p>يمكنك <a href="${pdf}">فتح ملف PDF</a> للقراءة أو تنزيله.</p>
    </object>
  </section>`;
}

export const booksCss = `
    .route-content:has(.book-library) { width: min(calc(100% - 32px), 1060px); }
    .library-heading { text-align: center; margin: 8px auto 25px; padding: 0 12px 20px; border-block-end: 1px solid var(--line); }
    .library-heading h1 { color: var(--text); font: 700 clamp(1.9rem, 5vw, 3.25rem)/1.35 Amiri, Georgia, serif; margin: 0 0 6px; }
    .library-heading a { color: var(--accent); font-size: .91rem; text-underline-offset: .22em; }
    .book-grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
    .book-card { min-width: 0; display: flex; flex-direction: column; align-items: center; text-align: center;
      gap: 10px; padding: clamp(10px, 2.5vw, 20px); border: 1px solid var(--line); border-radius: 16px; background: var(--card); }
    .book-preview { display: block; width: min(100%, 205px); border-radius: 3px 6px 6px 3px; text-decoration: none; }
    .book-jacket { container-type: inline-size; isolation: isolate; position: relative; aspect-ratio: 3 / 4;
      display: grid; align-content: center; justify-items: center; gap: 6px; overflow: hidden;
      padding: 10% 11% 10% 9%; border-radius: inherit; color: var(--ink); background-color: var(--cover);
      background-image: linear-gradient(to left, #0003, transparent 8%, transparent 97%, #0002);
      box-shadow: 3px 6px 10px #221e1a24; transition: transform var(--motion); }
    .book-preview:hover .book-jacket { transform: translateY(-2px); }
    .book-frame { position: absolute; z-index: -1; inset: 6% 9% 6% 6%; border: 1px solid var(--trim); opacity: .8; pointer-events: none; }
    .book-frame::after { content: ''; position: absolute; inset: 4px; border: 1px solid var(--trim); opacity: .52; }
    .cover-motif { width: 16px; aspect-ratio: 1; margin-bottom: 5%; transform: rotate(45deg);
      border: 1px solid var(--trim); outline: 1px solid var(--trim); outline-offset: 3px; }
    .cover-author { font-size: clamp(.59rem, 8cqi, .81rem); line-height: 1.45; }
    .book-jacket strong { font: 700 clamp(1rem, 16.5cqi, 1.85rem)/1.16 Amiri, Georgia, serif; text-wrap: balance; }
    .cover-subtitle { font-size: clamp(.64rem, 10cqi, .94rem); line-height: 1.35; }
    .jacket-tafsir { --cover: #173c30; --ink: #fcf3db; --trim: #c7a76b; }
    .jacket-fiqh { --cover: #eadcc1; --ink: #29392c; --trim: #7d633e; }
    .jacket-fiqh .book-frame { border-radius: 44% 44% 0 0 / 28% 28% 0 0; }
    .jacket-economy { --cover: #753f2b; --ink: #fff3db; --trim: #deb58b; }
    .jacket-economy .cover-motif { transform: none; width: 27px; aspect-ratio: 2 / 1; }
    .jacket-gulf { --cover: #3a4437; --ink: #fdf3df; --trim: #c9a169; }
    .jacket-gulf .cover-motif { border-radius: 100%; transform: none; }
    .jacket-gulf strong { font-size: clamp(.92rem, 14.5cqi, 1.65rem); }
    .jacket-industry { --cover: #dcc59c; --ink: #392b25; --trim: #76533b; }
    .jacket-industry .book-frame { border-style: double; border-width: 4px; }
    .book-card h2 { flex: 1; margin: 2px 0; font-size: clamp(.96rem, 2.1vw, 1.13rem); line-height: 1.48; overflow-wrap: anywhere; }
    .book-download { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 44px;
      padding: 5px 12px; background: var(--tint); color: var(--accent); border-radius: 9px; font-weight: 700; text-decoration: none; }
    .book-download:hover { text-decoration: underline; }
    .book-reader-actions { display: flex; justify-content: center; flex-wrap: wrap; gap: 8px; margin-block-start: 12px; }
    .book-reader .book-download { color: var(--accent); }
    .book-pdf { display: block; width: 100%; height: max(58svh, 390px); border: 1px solid var(--line); border-radius: 12px; background: var(--card); }
    .book-pdf p { padding: 14px; text-align: center; }
    @media (max-width: 710px) { .book-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; } }
    @media (max-width: 345px) { .book-grid { grid-template-columns: minmax(0, 1fr); } }
`;
