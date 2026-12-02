const crypto = require('crypto');

const OPTIONS = ['canvas', 'print', 'digital'];
// Shipping is charged once per order, at the highest rate of the items being shipped.
const SHIP_LARGE_CENTS = 1500; // original canvases and large painting prints
const SHIP_SMALL_CENTS = 1300; // photography prints and small painting prints

// What shipping one item would cost (0 for downloads). Painting prints are large unless Luke marked them small.
function shipRate(artwork, option) {
  if (option === 'digital') return 0;
  if (artwork.kind === 'photo') return SHIP_SMALL_CENTS;
  if (option === 'canvas') return SHIP_LARGE_CENTS;
  return artwork.printShipping === 'small' ? SHIP_SMALL_CENTS : SHIP_LARGE_CENTS;
}
const MAX_QTY = 10;
const MAX_LINES = 20;
const DOWNLOAD_TTL_MS = 30 * 60 * 1000; // on-page link after paying
const EMAIL_DOWNLOAD_TTL_MS = 7 * 24 * 60 * 60 * 1000; // emailed link

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function centsFromPriceString(s) {
  const n = Math.round(Number(String(s).replace(/[^0-9.]/g, '')) * 100);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// Everything that can be bought: original artworks plus photographs (flagged so pricing can tell them apart).
function catalog(content) {
  return [...(content?.artworks || []), ...(content?.photos || []).map((p) => ({ ...p, kind: 'photo' }))];
}

function findArtwork(artworks, artworkId) {
  return artworks.find((a) => a.id === artworkId) || null;
}

// Re-derives every line's price from the live artwork list — the client's cart only ever
// supplies artworkId/option/qty; amounts it sends along for display are never trusted here.
function priceLine(artworks, { artworkId, option, variant, qty }, { artDigital = true } = {}) {
  const artwork = findArtwork(artworks, artworkId);
  if (!artwork) throw new HttpError(404, 'One of the items in your cart could not be found.');
  if (!OPTIONS.includes(option)) throw new HttpError(400, 'Invalid purchase option.');

  // Photographs are sold as prints (one price per size, picked by `variant`) or a digital download.
  if (artwork.kind === 'photo') {
    if (option === 'canvas') throw new HttpError(400, 'Invalid purchase option.');
    let unitCents, optionLabel, variantId = null;
    if (option === 'print') {
      const size = (artwork.prints || []).find((p) => p.id === variant);
      if (!size) throw new HttpError(404, `That print size of "${artwork.title}" is no longer available.`);
      unitCents = centsFromPriceString(size.price);
      optionLabel = `Print — ${size.size}`;
      variantId = size.id;
    } else {
      unitCents = centsFromPriceString(artwork.digitalPrice);
      optionLabel = 'Digital Download';
    }
    if (!unitCents) throw new HttpError(404, `That option for "${artwork.title}" is no longer available.`);
    const q = option === 'print' ? Math.min(MAX_QTY, Math.max(1, Math.round(Number(qty) || 1))) : 1;
    return { artwork, artworkId: artwork.id, title: artwork.title, option, variant: variantId, optionLabel, qty: q, unitCents, lineCents: unitCents * q, isPhysical: option === 'print', shipCents: shipRate(artwork, option) };
  }
  if (option === 'digital' && !artDigital) throw new HttpError(409, `Digital downloads of "${artwork.title}" aren't available right now. Please remove it from your cart.`);
  if (option === 'canvas' && artwork.sold) throw new HttpError(409, `Sorry — the original "${artwork.title}" just sold.`);

  const priceField = { canvas: 'canvasPrice', print: 'printPrice', digital: 'digitalPrice' }[option];
  const unitCents = centsFromPriceString(artwork[priceField]);
  if (!unitCents) throw new HttpError(500, `"${artwork.title}" is not priced correctly yet.`);

  const isPhysical = option === 'canvas' || option === 'print';
  const q = option === 'print' ? Math.min(MAX_QTY, Math.max(1, Math.round(Number(qty) || 1))) : 1;
  const optionLabel = { canvas: 'Original Canvas', print: 'Print', digital: 'Digital Download' }[option];

  return { artwork, artworkId: artwork.id, title: artwork.title, option, optionLabel, qty: q, unitCents, lineCents: unitCents * q, isPhysical, shipCents: shipRate(artwork, option) };
}

// Prices a whole cart in one pass. `fulfillment` only matters when at least one physical item
// is present; digital-only carts skip shipping entirely.
function isTexas(state) {
  const v = String(state ?? '').toLowerCase().replace(/[^a-z]/g, '');
  return v === 'tx' || v === 'texas';
}

// Texas-only collection: pickup and Texas shipments are taxed (including the shipping charge);
// out-of-state shipments are not. Digital-only orders have no address, so they are taxed.
function isTaxable({ hasPhysical, fulfillment, shippingState }) {
  if (!hasPhysical) return true;
  return fulfillment === 'pickup' || isTexas(shippingState);
}

function priceCart(artworks, { items, fulfillment, shippingState, taxRatePercent, artDigital = true }) {
  if (!Array.isArray(items) || !items.length) throw new HttpError(400, 'Your cart is empty.');
  if (items.length > MAX_LINES) throw new HttpError(400, 'Too many items in one order.');

  const lines = items.map((item) => priceLine(artworks, item, { artDigital }));
  const hasPhysical = lines.some((l) => l.isPhysical);

  let shippingCents = 0;
  let cleanFulfillment = null;
  if (hasPhysical) {
    if (fulfillment !== 'pickup' && fulfillment !== 'shipping') {
      throw new HttpError(400, 'Choose local pickup or shipping.');
    }
    cleanFulfillment = fulfillment;
    if (fulfillment === 'shipping') shippingCents = Math.max(...lines.filter((l) => l.isPhysical).map((l) => l.shipCents));
  }

  const subtotalCents = lines.reduce((sum, l) => sum + l.lineCents, 0);
  const taxable = isTaxable({ hasPhysical, fulfillment: cleanFulfillment, shippingState });
  const rate = Number(taxRatePercent);
  const taxCents = taxable && rate > 0 ? Math.round(((subtotalCents + shippingCents) * rate) / 100) : 0;
  const totalCents = subtotalCents + shippingCents + taxCents;
  return { lines, hasPhysical, fulfillment: cleanFulfillment, subtotalCents, shippingCents, taxCents, taxRatePercent: taxCents ? rate : 0, totalCents };
}

function cleanShort(v, max) {
  const s = String(v ?? '').trim();
  return s.slice(0, max);
}

function validateShipping(shipping) {
  const s = shipping || {};
  const out = {
    name: cleanShort(s.name, 120),
    line1: cleanShort(s.line1, 200),
    line2: cleanShort(s.line2, 200),
    city: cleanShort(s.city, 100),
    state: cleanShort(s.state, 60),
    zip: cleanShort(s.zip, 20),
    phone: cleanShort(s.phone, 40),
  };
  if (!out.name || !out.line1 || !out.city || !out.state || !out.zip || !out.phone) {
    throw new HttpError(400, 'Please fill in the full shipping address and phone number.');
  }
  return out;
}

const CONTACT_METHODS = ['email', 'text', 'phone'];

// Pickup is coordinated personally, so we need a way to reach the buyer and how they prefer it.
function validatePickup(pickup) {
  const p = pickup || {};
  const phone = cleanShort(p.phone, 40);
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) throw new HttpError(400, 'Please enter a valid phone number so Luke can coordinate pickup.');
  if (!CONTACT_METHODS.includes(p.contactMethod)) throw new HttpError(400, 'Please choose how you prefer to be contacted: email, text, or phone call.');
  return { phone, contactMethod: p.contactMethod };
}

function isEmail(v) {
  return typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 200;
}

// Signs a short-lived download grant so a paid file can't just be guessed/shared as a public URL.
function signingKey() {
  return crypto.createHash('sha256').update(`lw-download|${process.env.SQUARE_ACCESS_TOKEN}`).digest();
}

function makeDownloadToken(artworkId, ttlMs = DOWNLOAD_TTL_MS) {
  const body = Buffer.from(JSON.stringify({ artworkId, exp: Date.now() + ttlMs })).toString('base64url');
  const mac = crypto.createHmac('sha256', signingKey()).update(body).digest('base64url');
  return `${body}.${mac}`;
}

function verifyDownloadToken(token) {
  if (!token || typeof token !== 'string') return null;
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const expected = crypto.createHmac('sha256', signingKey()).update(body).digest();
  const given = Buffer.from(mac, 'base64url');
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString());
    return data.exp > Date.now() ? data : null;
  } catch {
    return null;
  }
}

module.exports = {
  HttpError,
  catalog,
  centsFromPriceString,
  OPTIONS,
  MAX_QTY,
  SHIP_LARGE_CENTS,
  SHIP_SMALL_CENTS,
  shipRate,
  priceCart,
  isTexas,
  validateShipping,
  validatePickup,
  isEmail,
  makeDownloadToken,
  verifyDownloadToken,
  EMAIL_DOWNLOAD_TTL_MS,
};
