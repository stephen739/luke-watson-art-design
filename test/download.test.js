// The file a customer receives for a digital download must be the untouched master. The faint logo on
// enlarged photographs is a display-only overlay in the page; nothing may ever alter the delivered file.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const { Writable } = require('stream');

const content = require('../content.json');
const { catalog, makeDownloadToken } = require('../lib/checkout');

test('delivered digital file is byte-for-byte the stored master', async () => {
  const item = catalog(content).find((a) => String(a.digitalFile || '').startsWith('blob:'));
  assert.ok(item, 'expected at least one item with an uploaded digital file');
  const master = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 31 + 7) % 256));

  const load = Module._load;
  Module._load = function (request, ...rest) {
    if (request === '@vercel/blob') return { get: async () => ({ statusCode: 200, stream: new Response(master).body, blob: { size: master.length } }) };
    return load.call(this, request, ...rest);
  };
  process.env.BLOB_READ_WRITE_TOKEN = 'x';
  process.env.SQUARE_ACCESS_TOKEN = 'tok';
  try {
    const handler = require('../api/download');
    const sent = [];
    // A real Writable, since the handler pipes the file stream into the response.
    const res = new Writable({ write(chunk, _enc, cb) { sent.push(Buffer.from(chunk)); cb(); } });
    res.headers = {};
    res.statusCode = 0;
    res.setHeader = (k, v) => { res.headers[k] = v; };
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = () => res;
    await handler({ method: 'GET', query: { token: makeDownloadToken(item.id) } }, res);
    assert.equal(res.statusCode, 200);
    assert.ok(Buffer.concat(sent).equals(master), 'downloaded bytes differ from the master');
  } finally {
    Module._load = load;
  }
});

test('nothing on the delivery path knows about watermarking', () => {
  for (const f of ['api/download.js', 'api/digital-upload.js', 'api/checkout.js', 'lib/orderEmail.js', 'lib/checkout.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    assert.doesNotMatch(src, /watermark|logo-mark|lightbox-wm/i, `${f} must not touch watermarking`);
  }
});

test('the watermark exists only as a display overlay on photography', () => {
  const build = fs.readFileSync(path.join(__dirname, '..', 'build.js'), 'utf8');
  assert.match(build, /renderCard\(p, options, \{ watermark: true \}\)/); // photos
  assert.match(build, /renderCard\(a, options\)/); // paintings: no watermark option
});
