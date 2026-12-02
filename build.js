const fs = require('fs');
const path = require('path');
const { esc, validateContent } = require('./lib/schema');
const { shipRate } = require('./lib/checkout');

const root = __dirname;
const dist = path.join(root, 'dist');

const content = validateContent(JSON.parse(fs.readFileSync(path.join(root, 'content.json'), 'utf8')));
const t = content.text;

const MAX_QTY = 10;

function optionRow({ artworkId, title, option, variant, label, price, sold, qtyId, ship = 0 }) {
  if (sold) {
    // Originals are one-of-one — once sold there's nothing left to add to cart for this option.
    return `
          <div class="art-option opt-row-sold">
            <span class="opt-info"><span class="opt-label">${esc(label)}</span><span class="opt-price opt-price-sold">${esc(price)} <span class="sold-note">(Sold)</span></span></span>
          </div>`;
  }
  const button = `<button type="button" class="opt-buy add-to-cart" data-artwork="${esc(artworkId)}" data-option="${esc(option)}" data-title="${esc(title)}" data-label="${esc(label)}"${ship ? ` data-ship="${ship}"` : ''}${variant ? ` data-variant="${esc(variant)}"` : ''}${qtyId ? ` data-qty-id="${esc(qtyId)}"` : ''}>Add to Cart</button>`;
  const qty = qtyId
    ? `<label class="opt-qty-label" for="${esc(qtyId)}"><span class="sr-only">Quantity</span>
            <select class="opt-qty" id="${esc(qtyId)}">${Array.from({ length: MAX_QTY }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('')}</select></label>`
    : '';
  return `
          <div class="art-option">
            <span class="opt-info"><span class="opt-label">${esc(label)}</span><span class="opt-price">${esc(price)}</span></span>
            <span class="opt-actions">${qty}${button}</span>
          </div>`;
}

function renderArtwork(a, { digital = true } = {}) {
  const options = [
    optionRow({ artworkId: a.id, title: a.title, option: 'canvas', label: 'Original Canvas', price: a.canvasPrice, sold: a.sold, ship: shipRate(a, 'canvas') }),
    optionRow({ artworkId: a.id, title: a.title, option: 'print', label: 'Print', price: a.printPrice, qtyId: `qty-${a.id}-print`, ship: shipRate(a, 'print') }),
    digital && a.digitalPrice ? optionRow({ artworkId: a.id, title: a.title, option: 'digital', label: 'Digital Download', price: a.digitalPrice }) : '',
  ].join('');
  return renderCard(a, options);
}

// Photographs: one print row per size (each priced separately), plus an optional digital download.
function renderPhoto(p) {
  const options = [
    ...p.prints.map((pr) =>
      optionRow({ artworkId: p.id, title: p.title, option: 'print', variant: pr.id, label: `Print — ${pr.size}`, price: pr.price, qtyId: `qty-${p.id}-${pr.id}`, ship: shipRate({ ...p, kind: 'photo' }, 'print') })
    ),
    p.digitalPrice ? optionRow({ artworkId: p.id, title: p.title, option: 'digital', label: 'Digital Download', price: p.digitalPrice }) : '',
  ].join('');
  // Photographs are enlarged with a faint logo laid over them (display only; the purchased file is never touched).
  return renderCard(p, options, { watermark: true });
}

function renderCard(a, options, { watermark = false } = {}) {
  const multi = a.images.length > 1;
  // Enlarging shows the whole-canvas version of the cover when one exists; the card thumbnail never changes.
  const full = a.fullImage || '';
  const clickable = multi || Boolean(full);
  const lightbox = full ? [full, ...a.images.slice(1)] : null;
  const nav = multi
    ? `
          <button type="button" class="art-nav prev" aria-label="Previous photo">‹</button>
          <button type="button" class="art-nav next" aria-label="Next photo">›</button>
          <span class="art-count" data-count>1 / ${a.images.length}</span>`
    : '';
  return `
      <article class="art-card reveal" data-category="${esc(a.category || '')}" data-sold="${a.sold ? 'true' : 'false'}">
        <div class="art-visual"${watermark ? ' data-watermark="true"' : ''}${clickable ? ` data-images='${JSON.stringify(a.images).replace(/'/g, '&#39;')}'${lightbox ? ` data-lightbox-images='${JSON.stringify(lightbox).replace(/'/g, '&#39;')}'` : ''} tabindex="0" role="button" aria-label="${esc(`View ${multi ? 'photos' : 'photo'} of ${a.title}`)}"` : ''}>
          <img class="art-photo" src="${esc(a.images[0])}" alt="${esc(`Original artwork: ${a.title}`)}" loading="lazy">${a.sold ? '\n          <span class="sold-badge">Sold</span>' : ''}${nav}
        </div>
        <div class="art-body">
          <h3>${esc(a.title)}</h3>
          ${a.blurb ? `<p class="art-blurb">${esc(a.blurb)}</p>` : ''}
          ${a.meta ? `<p class="art-meta">${esc(a.meta)}</p>` : ''}
          <div class="art-options">${options}
          </div>
        </div>
      </article>`;
}

// Featured design work (album art, logos): display only. Uses the same card/visual classes as the shop
// cards so the arrows and click-to-enlarge viewer work, but there is nothing to buy.
function renderFeatured(f) {
  const multi = f.images.length > 1;
  const nav = multi
    ? `
          <button type="button" class="art-nav prev" aria-label="Previous image">‹</button>
          <button type="button" class="art-nav next" aria-label="Next image">›</button>
          <span class="art-count" data-count>1 / ${f.images.length}</span>`
    : '';
  return `
      <figure class="art-card feature-card reveal" data-category="${esc(f.category || '')}" data-sold="false">
        <div class="art-visual" data-images='${JSON.stringify(f.images).replace(/'/g, '&#39;')}' tabindex="0" role="button" aria-label="${esc(`View ${f.title} larger`)}">
          <img class="art-photo" src="${esc(f.images[0])}" alt="${esc(f.credit ? `${f.title} — ${f.credit}` : f.title)}" loading="lazy">${nav}
        </div>
        <figcaption class="art-body">
          <h3>${esc(f.title)}</h3>
          ${f.credit ? `<p class="art-meta">${esc(f.credit)}</p>` : ''}
        </figcaption>
      </figure>`;
}

// Category filter chips shown above a grid (only when there are at least two categories).
// Each bar controls only its own grid, named by data-target.
function filterBar(items, target, withAvailable) {
  const cats = [...new Set(items.map((a) => a.category).filter(Boolean))];
  if (cats.length < 2) return '';
  const chip = (label, value, pressed) => `<button type="button" class="filter-chip" data-filter="${esc(value)}" aria-pressed="${pressed}">${esc(label)}</button>`;
  return `<div class="art-filters reveal" role="group" aria-label="Filter" data-target="${esc(target)}">
      ${chip('All', '', true)}${cats.map((c) => chip(c, c, false)).join('')}${withAvailable ? chip('Originals Available', '__available__', false) : ''}
    </div>`;
}

let html = fs.readFileSync(path.join(root, 'template.html'), 'utf8');

const blocks = {
  '<!--HERO_TAGS-->': [t.hero_tag_1, t.hero_tag_2, t.hero_tag_3].filter(Boolean).map((x) => `<span class="tag">${esc(x)}</span>`).join('\n      '),
  '<!--ABOUT_BADGES-->': [t.about_badge_1, t.about_badge_2, t.about_badge_3].filter(Boolean).map((x) => `<li>${esc(x)}</li>`).join('\n        '),
  '<!--ABOUT_PARAGRAPHS-->': [t.about_p1, t.about_p2, t.about_p3]
    .filter(Boolean)
    .map((x, i) => `<p class="reveal"${i === 0 ? ' style="margin-top:22px;"' : ''}>${esc(x)}</p>`)
    .join('\n      '),
  '<!--ARTWORKS-->': content.artworks.length
    ? content.artworks.map((a) => renderArtwork(a, { digital: t.art_digital !== 'off' })).join('\n')
    : '<p class="art-empty">New work is on the way — check back soon.</p>',
  '<!--ART_FILTERS-->': filterBar(content.artworks, 'art-grid', true),
  '<!--PHOTOS-->': content.photos.length
    ? content.photos.map(renderPhoto).join('\n')
    : `<p class="art-empty">${esc(t.photo_empty)}</p>`,
  '<!--PHOTO_FILTERS-->': filterBar(content.photos, 'photo-grid', false),
  '<!--FEATURED-->': content.featured.length
    ? content.featured.map(renderFeatured).join('\n')
    : `<p class="art-empty">${esc(t.feat_empty)}</p>`,
  '<!--FEATURED_FILTERS-->': filterBar(content.featured, 'feature-grid', false),
  '<!--NOTE-->': t.art_note
    ? `<div class="square-note reveal">\n      <span>🔒</span>\n      <span>${esc(t.art_note)}</span>\n    </div>`
    : '',
  '<!--SOCIAL_META-->': (() => {
    const siteUrl = (process.env.SITE_URL || 'https://lukewatsonart.com').replace(/\/+$/, '');
    const image = `${siteUrl}/images/og-share.jpg`;
    const alt = `${t.site_title} — graffiti-style logo surrounded by spray-paint splatters`;
    return [
      '<link rel="icon" href="/favicon.ico?v=2" sizes="48x48">',
      '<link rel="icon" type="image/png" sizes="32x32" href="/images/favicon-32.png?v=2">',
      '<link rel="apple-touch-icon" href="/images/apple-touch-icon.png?v=2">',
      '<link rel="manifest" href="/site.webmanifest">',
      '<meta name="theme-color" content="#FFFFFF">',
      '<meta property="og:type" content="website">',
      `<meta property="og:site_name" content="${esc(t.site_title)}">`,
      `<meta property="og:title" content="${esc(t.site_title)}">`,
      `<meta property="og:description" content="${esc(t.site_description)}">`,
      `<meta property="og:url" content="${esc(siteUrl)}/">`,
      `<meta property="og:image" content="${esc(image)}">`,
      '<meta property="og:image:type" content="image/jpeg">',
      '<meta property="og:image:width" content="1200">',
      '<meta property="og:image:height" content="630">',
      `<meta property="og:image:alt" content="${esc(alt)}">`,
      '<meta name="twitter:card" content="summary_large_image">',
      `<meta name="twitter:title" content="${esc(t.site_title)}">`,
      `<meta name="twitter:description" content="${esc(t.site_description)}">`,
      `<meta name="twitter:image" content="${esc(image)}">`,
      `<meta name="twitter:image:alt" content="${esc(alt)}">`,
    ].join('\n');
  })(),
  '<!--SQUARE_CONFIG-->': (() => {
    const environment = process.env.SQUARE_ENVIRONMENT === 'production' ? 'production' : 'sandbox';
    const sdkUrl = environment === 'production' ? 'https://web.squarecdn.com/v1/square.js' : 'https://sandbox.web.squarecdn.com/v1/square.js';
    const config = {
      applicationId: process.env.SQUARE_APPLICATION_ID || '',
      locationId: process.env.SQUARE_LOCATION_ID || '',
      environment,
    };
    return `<script>window.LW_SQUARE = ${JSON.stringify(config)}; window.LW_TAX = ${JSON.stringify({ ratePercent: Number(t.sales_tax_rate) || 0 })};</script>\n<script src="${sdkUrl}"></script>`;
  })(),
};
for (const [marker, value] of Object.entries(blocks)) {
  if (!html.includes(marker)) throw new Error(`Template is missing ${marker}`);
  html = html.replace(marker, () => value);
}

html = html.replace(/\{\{(\w+)\}\}/g, (_, key) => {
  if (!(key in t)) throw new Error(`Template uses unknown text key "${key}"`);
  return esc(t[key]);
});

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
fs.writeFileSync(path.join(dist, 'index.html'), html);
fs.cpSync(path.join(root, 'images'), path.join(dist, 'images'), { recursive: true });
fs.copyFileSync(path.join(root, 'favicon.ico'), path.join(dist, 'favicon.ico'));
fs.writeFileSync(path.join(dist, 'site.webmanifest'), JSON.stringify({
  name: t.site_title,
  short_name: 'Luke Watson',
  icons: [
    { src: '/images/favicon-192.png?v=2', sizes: '192x192', type: 'image/png' },
    { src: '/images/favicon-512.png?v=2', sizes: '512x512', type: 'image/png' },
  ],
  theme_color: '#FFFFFF',
  background_color: '#FFFFFF',
  display: 'browser',
}, null, 2));
fs.cpSync(path.join(root, 'admin'), path.join(dist, 'admin'), { recursive: true });
console.log(`Built site: ${content.artworks.length} artworks, ${content.photos.length} photos, ${content.featured.length} featured`);
