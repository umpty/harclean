import { createServer, type Server } from 'node:http';

/** Every value that the test page plants. None of them may reach the clean file. */
export const planted = {
  path: 'PLpathSEC7f3a91',
  query: 'PLqueryTOK82b1c4',
  header: 'PLheaderVAL51d0e2',
  bearer: 'PLbearerJWT93a7f6',
  cookie: 'PLcookieSID64c2b8',
  reply: 'PLreplyHDR20e9d3',
  requestBody: 'PLbodyREQ38f1a5',
  responseBody: 'PLbodyRES77b4c0',
  jsonKey: 'PLkeyMAPsecretmapkey',
  mail: 'PLmailADDR@example.com',
  redirect: 'PLredirectLOC45a3b9',
  form: 'PLformFLD08c7d1',
  upload: 'PLuploadFILE62e5a4',
  title: 'PLtitleNAME31f8b0',
  fragment: 'PLfragmentHSH56d2c7',
} as const;

const page = `<!doctype html><meta charset="utf-8"><title>${planted.title}</title><body><script>
const get = (path, init) => fetch(path, init).then((response) => response.text());
(async () => {
  await get('/api/orders/${planted.path}?sessiontoken=${planted.query}#${planted.fragment}', { headers: { 'X-Zorp-Gate': '${planted.header}', Authorization: 'Bearer ${planted.bearer}' } });
  await get('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: { email: '${planted.mail}', note: '${planted.requestBody}' }, ['${planted.jsonKey}']: 1 }) });
  await get('/go');
  await get('/api/form', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'zorpfield=${planted.form}&count=3' });
  const data = new FormData();
  data.set('title', '${planted.form}');
  data.set('avatar', new File(['${planted.upload}'], '${planted.upload}.txt', { type: 'text/plain' }));
  await get('/api/upload', { method: 'POST', body: data });
  document.title = 'done';
})();
</script>`;

/** A small shop on this machine that sets cookies, redirects, and answers with planted secrets. */
export async function serveShop(): Promise<Server> {
  const server = createServer((request, response) => {
    const path = request.url ?? '/';
    if (path === '/') {
      response.writeHead(200, {
        'content-type': 'text/html',
        'set-cookie': `sid=${planted.cookie}; HttpOnly; Path=/`,
      });
      response.end(page);
    } else if (path === '/go') {
      response.writeHead(302, { location: `/landing?next=${planted.redirect}` });
      response.end();
    } else if (path.startsWith('/landing')) {
      response.writeHead(200, { 'content-type': 'text/plain' });
      response.end('landing');
    } else {
      response.writeHead(200, {
        'content-type': 'application/json',
        'x-quux-reply': planted.reply,
        'set-cookie': `token=${planted.cookie}; Path=/`,
      });
      response.end(
        JSON.stringify({
          id: 7,
          note: planted.responseBody,
          [planted.mail]: true,
          items: [{ id: 1 }],
        }),
      );
    }
  });
  return new Promise((done) => {
    server.listen(0, '127.0.0.1', () => done(server));
  });
}
