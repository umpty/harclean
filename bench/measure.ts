import { clean } from '../src/run.ts';

const megabytes = Number(process.argv[2] ?? '50');
const body = JSON.stringify({
  items: Array.from({ length: 20 }, (_, index) => ({
    id: index,
    name: `item ${index}`,
    mail: `user${index}@example.com`,
    tags: ['a', 'b'],
  })),
});

function entry(index: number): string {
  return JSON.stringify({
    startedDateTime: new Date(Date.UTC(2026, 11, 1) + index * 37).toISOString(),
    time: 12.5,
    request: {
      method: 'GET',
      url: `https://api.shop.example.com/users/${index}/orders?page=${index % 9}&token=t${index}`,
      httpVersion: 'h2',
      cookies: [{ name: 'sid', value: `c${index}` }],
      headers: [
        { name: 'Accept', value: 'application/json' },
        { name: 'Authorization', value: `Bearer tok${index}` },
        { name: 'Cookie', value: `sid=c${index}; theme=dark` },
        { name: 'X-Request-Id', value: `req-${index}` },
      ],
      queryString: [],
      headersSize: 300,
      bodySize: 0,
    },
    response: {
      status: 200,
      statusText: 'OK',
      httpVersion: 'h2',
      cookies: [],
      headers: [
        { name: 'Content-Type', value: 'application/json' },
        { name: 'Set-Cookie', value: `sid=n${index}; HttpOnly` },
      ],
      content: { size: body.length, mimeType: 'application/json', text: body },
      redirectURL: '',
      headersSize: 200,
      bodySize: body.length,
    },
    cache: {},
    timings: { send: 1, wait: 10, receive: 1 },
  });
}

const target = megabytes * 1024 * 1024;
let written = 0;
let index = 0;
let started = false;
let finished = false;
const encoder = new TextEncoder();
const source = new ReadableStream<Uint8Array>({
  pull(controller) {
    if (finished) {
      controller.close();
      return;
    }
    let text = started ? '' : '{"log":{"version":"1.2","entries":[';
    const first = !started;
    started = true;
    for (let i = 0; i < 200 && written < target; i += 1) {
      const piece = `${first && i === 0 ? '' : ','}${entry(index)}`;
      text += piece;
      index += 1;
      written += piece.length;
    }
    if (written >= target) {
      text += ']}}';
      finished = true;
    }
    controller.enqueue(encoder.encode(text));
  },
});

const before = performance.now();
const { summary, output } = await clean(source);
const seconds = (performance.now() - before) / 1000;
console.log(
  JSON.stringify({
    megabytes,
    entries: summary.entries,
    bytesIn: summary.bytesIn,
    bytesOut: output.size,
    seconds: Number(seconds.toFixed(2)),
    peakRssMB: Math.round(
      process.resourceUsage().maxRSS / (process.platform === 'darwin' ? 1048576 : 1024),
    ),
    failures: summary.failures,
  }),
);
