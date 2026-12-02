const test = require('node:test');
const assert = require('node:assert/strict');
const fixtures = require('./fixtures');
const { priceCart, catalog } = require('../lib/checkout');
const { validateContent } = require('../lib/schema');

// Coyote = large painting, Faces = small painting, Milky Way = photograph.
function shop() {
  const c = fixtures();
  c.artworks[0].printShipping = 'large';
  c.artworks[1].printShipping = 'small';
  return catalog(c);
}
const ship = (items, fulfillment = 'shipping') => priceCart(shop(), { items, fulfillment, shippingState: 'NM', taxRatePercent: 8.25 }).shippingCents;

test('photography prints and small painting prints ship at $13', () => {
  assert.equal(ship([{ artworkId: 'milky-way', option: 'print', variant: 'p1', qty: 1 }]), 1300);
  assert.equal(ship([{ artworkId: 'faces', option: 'print', qty: 1 }]), 1300);
});

test('large painting prints and every original canvas ship at $15', () => {
  assert.equal(ship([{ artworkId: 'coyote-53x', option: 'print', qty: 1 }]), 1500);
  assert.equal(ship([{ artworkId: 'faces', option: 'canvas' }]), 1500); // small painting, but an original
});

test('one charge per order: the highest rate, regardless of item count or quantity', () => {
  assert.equal(ship([{ artworkId: 'faces', option: 'print', qty: 3 }, { artworkId: 'milky-way', option: 'print', variant: 'p2', qty: 2 }]), 1300);
  assert.equal(ship([{ artworkId: 'coyote-53x', option: 'print', qty: 1 }, { artworkId: 'milky-way', option: 'print', variant: 'p1', qty: 1 }]), 1500);
});

test('downloads are never charged shipping, and pickup is free', () => {
  assert.equal(ship([{ artworkId: 'milky-way', option: 'digital' }], undefined), 0);
  assert.equal(ship([{ artworkId: 'milky-way', option: 'digital' }, { artworkId: 'faces', option: 'print', qty: 1 }]), 1300);
  assert.equal(ship([{ artworkId: 'coyote-53x', option: 'canvas' }], 'pickup'), 0);
});

test('tax on Texas shipments includes the new shipping amount', () => {
  const p = priceCart(shop(), { items: [{ artworkId: 'coyote-53x', option: 'print', qty: 1 }], fulfillment: 'shipping', shippingState: 'TX', taxRatePercent: 8.25 });
  assert.equal(p.shippingCents, 1500);
  assert.equal(p.taxCents, Math.round(((3000 + 1500) * 8.25) / 100));
});

test('schema: printShipping is "large" unless set to "small"', () => {
  const c = fixtures();
  c.artworks[1].printShipping = 'small';
  c.artworks[0].printShipping = 'huge';
  const v = validateContent(c);
  assert.equal(v.artworks[0].printShipping, 'large');
  assert.equal(v.artworks[1].printShipping, 'small');
});
