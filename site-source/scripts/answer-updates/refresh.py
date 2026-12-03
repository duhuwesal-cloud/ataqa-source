"""يفحص خدمة التطبيق وموقع الناشر ويحدّث ملف بيانات AtaQA."""
from argparse import ArgumentParser
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from html import unescape
import json
from pathlib import Path
import re
from time import sleep
from unicodedata import category, normalize
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urljoin, urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, Request

from lxml import etree, html

APP = 'https://ejabat.al-islam.mobi/'
SITE = 'https://www.hizb-uttahrir.info/ar/index.php/'
PUBLISHER_BASES = (
    SITE,
    'https://hizbut-tahrir.info/ar/index.php/',
    'https://hizb-ut-tahrir.co/ar/index.php/',
    'https://hizbuttahrir.co/ar/index.php/',
)
APP_CATEGORIES = (39, 40, 41, 70)
SECTIONS = {
    'ameer/political-questions': 'political',
    'ameer/jurisprudence-questions': 'fiqh',
    'ameer-hizb/ameer-cmo-site': 'misc',
}
ALLOWED_HOSTS = {'ejabat.al-islam.mobi', 'hizb-uttahrir.info', 'hizb-ut-tahrir.info',
                 'hizbut-tahrir.info', 'hizbuttahrir.today', 'hizbuttahrir.co', 'hizb-ut-tahrir.co'}
BLOCKS = {'p','div','li','tr','section','article','blockquote','h1','h2','h3','h4'}

TITLE_PREFIX = re.compile(r'^(?:جواب\s*سوال|(?:اجوبه|جواب)\s*اسيله)(?:\s*(?:فقهيه|سياسيه|متنوعه))?')
DIGITS = str.maketrans('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')
MONTHS = [
    ('كانون الثاني', 'يناير'), ('شباط', 'فبراير'), ('اذار', 'مارس'),
    ('نيسان', 'ابريل'), ('ايار', 'مايو'), ('حزيران', 'يونيو'),
    ('تموز', 'يوليو'), ('اب', 'اغسطس'), ('ايلول', 'سبتمبر'),
    ('تشرين الاول', 'تشرين اول', 'اكتوبر'), ('تشرين الثاني', 'تشرين ثاني', 'نوفمبر'),
    ('كانون الاول', 'كانون اول', 'ديسمبر'),
]
def fold(s):
    return ''.join(c for c in normalize('NFKD', s.translate(DIGITS)) if category(c)[0] != 'M' and category(c) != 'Cf' and c != 'ـ').replace('ة', 'ه').replace('ى', 'ي').strip()

def title_key(s):
    s = TITLE_PREFIX.sub('', fold(s))
    s = re.sub(r'^\W*(?:حول|عن)(?=.{9,})', '', s)
    return ''.join(c.lower() for c in s if c.isalnum())

def parse_date(text):
    s = fold(text).replace('20 15', '2015')
    s = s.rsplit('الموافق', 1)[-1]
    iso = re.search(r'\b((?:19|20)\d{2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})', s)
    reverse = re.search(r'(?<!\d)(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*((?:19|20)\d{2})(?!\d)', s)
    try:
        if iso:
            return date(*map(int, iso.groups())).isoformat()
        if reverse:
            return date(*map(int, reverse.groups()[::-1])).isoformat()
        year = re.search(r'(?<!\d)(?:19|20)\d{2}(?!\d)', s)
        if year:
            dated = s[:year.start()]
            for number, names in enumerate(MONTHS, 1):
                names = '|'.join(map(re.escape, names))
                day = re.search(rf'(?<!\d)(\d{{1,2}})\s*(?:{names})(?![^\W\d_])', dated)
                if day:
                    return date(int(year[0]), number, int(day[1])).isoformat()
    except ValueError:
        return ''
    return ''


class SourceRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, url):
        check_source(url)
        return super().redirect_request(req, fp, code, msg, headers, url)

def check_source(url):
    parts = urlsplit(url)
    if parts.scheme != 'https' or parts.username or parts.password or parts.port not in (None,443):
        raise ValueError('Unapproved source URL')
    if (parts.hostname or '').removeprefix('www.') not in ALLOWED_HOSTS:
        raise ValueError('Unapproved source host')

opener = build_opener(SourceRedirect())

def fetch(url, accept='text/html,application/xhtml+xml'):
    check_source(url)
    for attempt in range(3):
        try:
            request = Request(url, headers={'Accept': accept, 'Accept-Language': 'ar', 'User-Agent': 'AnswerArchiveUpdater/1.0'})
            with opener.open(request, timeout=12) as response:
                check_source(response.url)
                content = response.read(8_000_001)
                if len(content) > 8_000_000: raise ValueError('Oversized source page')
                return content, response.url
        except HTTPError as error:
            if error.code not in {408, 429, 500, 502, 503, 504} or attempt == 2:
                raise
            retry_after = error.headers.get('Retry-After', '')
            if retry_after.isdigit() and int(retry_after) > 10:
                raise
            sleep(max(attempt + 1, int(retry_after) if retry_after.isdigit() else 0))
        except (TimeoutError, URLError):
            if attempt == 2: raise
            sleep(attempt + 1)

def app_json(route, **query):
    raw, final = fetch(APP + route + '?' + urlencode({'lang': 'ar', **query}),
                       accept='application/json, text/plain;q=0.8')
    try:
        return json.loads(raw)
    except (ValueError, UnicodeError) as error:
        response_kind = 'HTML' if raw.lstrip().startswith(b'<') else 'non-JSON text'
        raise ValueError(f'{urlsplit(final).hostname} returned {response_kind} for {route}') from error

def source_text(node):
    out = []
    def visit(element):
        tag = element.tag
        if not isinstance(tag,str) or tag in {'script','style','iframe','noscript','form','nav'}:
            return
        if tag == 'br':
            out.append('\n')
            return
        if tag in BLOCKS: out.append('\n\n')
        out.append(re.sub(r'[\t\r\n\f ]+', ' ',element.text or ''))
        for child in element:
            visit(child)
            out.append(re.sub(r'[\t\r\n\f ]+', ' ',child.tail or ''))
        if tag=='a':
            href=element.get('href','')
            if urlsplit(href).scheme in ('http','https') and href not in ''.join(element.itertext()):
                out.append(' (' + href + ')')
        if tag in BLOCKS: out.append('\n\n')
    visit(node)
    return '\n'.join(line.strip() for line in ''.join(out).split('\n')).strip()

def app_text(raw):
    if not raw.strip(): return ''
    body = html.document_fromstring(raw).find('body')
    return source_text(body) if body is not None else ''

def category_for(title, body, default):
    text = fold(title)
    if re.search(r'رواد صفحته.{0,40}فكري|(?:مفهوم|مصادر التفسير|العقيده|الافكار|الفكره|النص الفكري|المعارض العقلي|المفاهيم)',fold(title+' '+body[:350])):
        return 'thought'
    if re.search(r'تهنئه|نعي|تعزيه|توضيح وتصحيح',text):
        return 'misc'
    if re.search(r'^(?:جواب سوال\W*)?(?:حكم|هل يجوز|جواز)|\b(?:الربا|الزكاه|طلاق|الميراث)\b',text):
        return 'fiqh'
    if re.search(r'امريكا|الامريكي|روسيا|اوكران|باكستان|الهند|افغانستان|العراق|تركيا|اوروبا|السودان|الصين|ايران|سوريا|اليمن|فلسطين|الانتخابات|غزه|المفاوضات',text):
        return 'political'
    return default

def is_answer(title):
    return not re.search(r'^(?:تهنئه|كلمه|نعي|تعزيه|فهرس|من كلمات|\(سلسله|تلفزيون)',fold(title))

def app_catalog(category, known):
    seen, results = set(), []
    for offset in range(0, 4000, 20):
        entries = app_json('newContent.php',category_id=category,offset=offset)
        if not isinstance(entries,list): raise ValueError('Malformed category feed')
        if not entries: return results
        for row in entries:
            if not isinstance(row.get('id'),int): raise ValueError('Missing app identifier')
            key = row['id']
            if key in seen: raise ValueError('Repeated identifier in category feed')
            seen.add(key)
            if key not in known: results.append((key, category))
    raise ValueError('Pagination exceeded its expected bounds')

def app_record(meta):
    identifier, category = meta
    detail = app_json('QuestionDetails.php',id=identifier)
    if isinstance(detail,list) and len(detail)==1: detail=detail[0]
    title=unescape(detail['title']).strip()
    if not is_answer(title): return None
    day=date.fromisoformat(detail['issuedate']).isoformat()
    question=app_text(detail.get('question') or '')
    first, _, rest = question.partition('\n')
    if fold(first)==fold(title): question=rest.strip()
    answer=app_text(detail.get('answer') or '')
    if len(answer) < 100: raise ValueError('Full answer unavailable')
    qhead='' if re.search(r'(?m)^\s*السؤال\s*[:：]',question) else 'السؤال:\n\n'
    ahead='' if re.match(r'^\s*الجواب\s*[:：]',answer) else 'الجواب:\n\n'
    prefix=(qhead+question+'\n\n' if question else '')+ahead
    default = {39:'misc',40:'political',41:'fiqh',70:'fiqh'}[category]
    return dict(id=identifier,sourceId=identifier,title=title,date=day,body=prefix+answer,
        category=category_for(title,answer,default),
        answerOffset=len(prefix.encode('utf-16-le'))//2,url='',
        appUrl=APP+'QuestionDetails.php?lang=ar&id='+str(identifier))

def link_id(url):
    match = re.search(r'/(\d+)\.html$',urlsplit(url).path)
    return int(match[1]) if match else None

def class_nodes(tree,name):
    return tree.xpath(f'.//*[contains(concat(" ",normalize-space(@class)," ")," {name} ")]')

def website_catalog(section, fallback):
    failures=[]
    for base in PUBLISHER_BASES:
        try:
            content, origin = fetch(base + section + '.html')
            tree = html.document_fromstring(content, parser=html.HTMLParser(encoding='utf-8'))
            result = {}
            for link in tree.xpath('//a[@href]'):
                url = urljoin(origin, link.get('href'))
                try:
                    check_source(url)
                except ValueError:
                    continue
                parts = urlsplit(url)
                if '/ar/index.php/' + section + '/' not in parts.path:
                    continue
                identifier = link_id(url)
                title = ' '.join(link.text_content().split())
                # Current and older listing layouts use different heading classes.
                if identifier and title and is_answer(title):
                    result[identifier] = (parts._replace(query='', fragment='').geturl(), fallback)
            if not result:
                raise ValueError('listing did not include article links')
            return result
        except (OSError, ValueError) as error:
            failures.append(f'{urlsplit(base).hostname}: {error}')
    raise ValueError(' / '.join(failures))

def answer_pdf(tree, page_url):
    for group in class_nodes(tree,'itemAttachmentsBlock')+class_nodes(tree,'itemAttachments'):
        for link in group.xpath('.//a[@href]'):
            url=urljoin(page_url,link.get('href'))
            path=urlsplit(url).path.lower()
            if not (path.endswith('.pdf') or '/download/' in path): continue
            try:
                check_source(url)
                with opener.open(Request(url,method='HEAD'),timeout=6) as response:
                    check_source(response.url)
                    if response.headers.get_content_type()=='application/pdf': return response.url
            except (OSError,ValueError):
                continue
    return ''

def website_record(meta):
    url, fallback=meta
    page, final=fetch(url)
    if link_id(url)!=link_id(final): raise ValueError('Article identifier changed')
    tree=html.document_fromstring(page, parser=html.HTMLParser(encoding='utf-8'))
    headings=class_nodes(tree,'itemTitle')
    title=' '.join(headings[0].text_content().split()) if headings else ''
    if not title or not is_answer(title): return None
    dates=tree.xpath('//meta[@property="article:published_time"]/@content | //*[@itemprop="datePublished"]/@content | //time[@itemprop="datePublished"]/@datetime')
    dates.extend(n.text_content() for n in class_nodes(tree,'itemDateCreated'))
    day=next((day for raw in dates if (day:=parse_date(raw))), '')
    if not day: raise ValueError('Article date unavailable')
    full=class_nodes(tree,'itemFullText')
    intro=class_nodes(tree,'itemIntroText')
    nodes=intro+full
    if not nodes: nodes=tree.xpath('//*[@itemprop="articleBody"]')
    body='\n\n'.join(dict.fromkeys(s for n in nodes if (s:=source_text(n))))
    if len(body)<260: raise ValueError('Full publisher body unavailable')
    record=dict(id=link_id(final),title=title,date=day,body=body,url=final,
                category=category_for(title,body,fallback))
    pdf=answer_pdf(tree,final)
    if pdf: record['pdf']=pdf
    return record

def atomic_text(path,data):
    temporary=path.with_name('.'+path.name+'.tmp')
    temporary.write_text(data,encoding='utf-8')
    temporary.replace(path)

def merge(rows, arrivals):
    indexed=defaultdict(list)
    ids={row['id'] for row in rows}
    app_ids={row['sourceId'] for row in rows if 'sourceId' in row}
    website_ids={link_id(row.get('url','')) for row in rows}
    for row in rows: indexed[title_key(row['title'])].append(row)
    added, backlinks = 0, 0
    # نحتفظ بمعرّفات الأجوبة المنشورة. عند تعارض معرّفين نعطي الجديد رقمًا موجبًا مستقلًا.
    next_id = max(999_999_999, max(ids, default=0)) + 1
    for incoming in arrivals:
        if incoming.get('sourceId') in app_ids or (incoming['url'] and link_id(incoming['url']) in website_ids):
            continue
        key=title_key(incoming['title'])
        matches=[r for r in indexed[key] if abs((date.fromisoformat(r['date'])-date.fromisoformat(incoming['date'])).days)<=3]
        if len(key)>=12 and len(matches)==1:
            existing=matches[0]
            if incoming['url'] and not existing.get('url'):
                existing['url']=incoming['url']
                if incoming.get('pdf'): existing['pdf']=incoming['pdf']
                website_ids.add(link_id(incoming['url']))
                backlinks+=1
            continue
        identifier=incoming['id']
        if identifier in ids or identifier < 1:
            while next_id in ids:
                next_id += 1
            identifier = next_id
            next_id += 1
        incoming['id']=identifier
        ids.add(identifier)
        if incoming.get('sourceId'): app_ids.add(incoming['sourceId'])
        if incoming['url']: website_ids.add(link_id(incoming['url']))
        indexed[key].append(incoming)
        rows.append(incoming)
        added+=1
    return added, backlinks

def run(target, ledger, local_only):
    rows = json.loads(target.read_text(encoding='utf-8'))
    if not isinstance(rows, list) or not rows:
        raise ValueError('ملف الأجوبة فارغ أو غير صالح')
    known=set(json.loads(ledger.read_text(encoding='utf-8')))
    known.update(r['sourceId'] for r in rows if 'sourceId' in r)
    website_known={link_id(row.get('url','')) for row in rows}
    app_queue, website_queue, failures={}, {}, []
    def collect(futures, receiver):
        for future,label in futures.items():
            try: receiver(future.result())
            except (OSError, ValueError, KeyError, TypeError, etree.ParserError) as error:
                failures.append((label,str(error)))
    with ThreadPoolExecutor(max_workers=5) as pool:
        collect({pool.submit(app_catalog,cat,known):f'app category {cat}' for cat in APP_CATEGORIES},app_queue.update)
        collect({pool.submit(website_catalog,section,cat):section for section,cat in SECTIONS.items()},website_queue.update)
        source_failures=len(failures)
        found=[]
        def add_app(result):
            identifier, item=result
            if item: found.append(item)
            known.add(identifier)
        def load_app(meta):
            return meta[0], app_record(meta)
        collect({pool.submit(load_app,item):f'app {item[0]}' for item in app_queue.items()},add_app)
        collect({pool.submit(website_record,item):f'website {key}' for key,item in website_queue.items() if key not in website_known},lambda x: found.append(x) if x else None)
    for label, problem in failures: print(f'WARNING {label}: {problem}')
    count, backlinks=merge(rows,sorted(found,key=lambda r:(r['date'],bool(r.get('appUrl')))))
    print(f'Added {count}, verified original links {backlinks}, source issues {len(failures)}, total {len(rows)}')
    if source_failures == len(APP_CATEGORIES)+len(SECTIONS):
        raise SystemExit('Every configured source check failed')
    if not local_only:
        if count or backlinks:
            atomic_text(target, json.dumps(rows, ensure_ascii=False, separators=(',', ':')) + '\n')
        encoded=json.dumps(sorted(known),separators=(',',':'))+'\n'
        if encoded != ledger.read_text(encoding='utf-8'): atomic_text(ledger,encoded)


if __name__=='__main__':
    parser=ArgumentParser()
    parser.add_argument('--data', type=Path, required=True)
    parser.add_argument('--ledger', type=Path, required=True)
    parser.add_argument('--dry-run',action='store_true')
    args=parser.parse_args()
    run(args.data, args.ledger, args.dry_run)
