// يُعيد تقديم ملف الكتاب الكبير من أجزاء ثابتة، ويخدم نطاقات قارئ PDF.
export function bookWorker(files, chunkSize) {
  return `const files = ${JSON.stringify(files)};
const chunkSize = ${chunkSize};

function getRange(value, size) {
  if (!value) return [0, size - 1];
  const match = /^bytes=(\\d*)-(\\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  return start < size && start <= end ? [start, end] : null;
}

async function* sliceStream(body, from, to) {
  let offset = 0;
  for await (const chunk of body) {
    const start = Math.max(0, from - offset);
    const end = Math.min(chunk.length, to - offset + 1);
    if (start < end) yield chunk.subarray(start, end);
    offset += chunk.length;
    if (offset > to) break;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!Object.hasOwn(files, url.pathname)) return env.ASSETS.fetch(request);
    const { size, directory } = files[url.pathname];
    if (!['GET', 'HEAD'].includes(request.method)) {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
    }
    const rangeHeader = request.headers.get('Range');
    const range = getRange(rangeHeader, size);
    if (!range) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
    const [start, end] = range;
    const first = Math.floor(start / chunkSize), last = Math.floor(end / chunkSize);
    const headers = new Headers({
      'Content-Type': 'application/pdf',
      'Accept-Ranges': 'bytes',
      'Content-Length': String(end - start + 1),
      'Cache-Control': 'public, max-age=3600',
    });
    if (rangeHeader) headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
    const status = rangeHeader ? 206 : 200;
    if (request.method === 'HEAD') return new Response(null, { status, headers });
    const parts = await Promise.all(Array.from({ length: last - first + 1 }, async (_, offset) => {
      const index = first + offset;
      const base = index * chunkSize;
      const from = Math.max(start - base, 0);
      const to = Math.min(end - base, chunkSize - 1, size - base - 1);
      const path = new URL(directory + '/' + index + '.bin', url.origin);
      const partial = from !== 0 || to !== Math.min(chunkSize, size - base) - 1;
      const asset = await env.ASSETS.fetch(new Request(path, {
        headers: partial ? { Range: 'bytes=' + from + '-' + to } : {},
      }));
      if (!asset.ok || !asset.body) throw new Error('Book asset unavailable');
      return partial && asset.status === 200 ? sliceStream(asset.body, from, to) : asset.body;
    })).catch(() => null);
    if (!parts) return new Response('تعذّر تحميل الكتاب', { status: 502 });
    async function* chunks() {
      for (const part of parts) yield* part;
    }
    const data = chunks();
    const stream = new ReadableStream({
      async pull(controller) {
        const next = await data.next();
        if (next.done) controller.close();
        else controller.enqueue(next.value);
      },
      cancel() { return data.return(); },
    });
    return new Response(stream, { status, headers });
  },
};
`;
}
