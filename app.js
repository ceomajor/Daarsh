// Config handling
const CONFIG = window.DAARSH_CONFIG || {};
const MAPS_API_KEY = CONFIG.YANDEX_MAPS_JS_API_KEY || (typeof YANDEX_MAPS_JS_API_KEY !== 'undefined' ? YANDEX_MAPS_JS_API_KEY : undefined);

// Categories to query (Russian)
const CATEGORY_PRESETS = [
  { key: 'all', label: 'Все', queries: ['кафе', 'ресторан', 'кофейня', 'пекарня', 'бар', 'столовая', 'бургер', 'суши', 'пицца', 'шашлык', 'еда', 'кондитерская', 'чайхана', 'кебаб'] },
  { key: 'coffee', label: 'Кофе', queries: ['кофейня', 'coffee', 'эспрессо'] },
  { key: 'food', label: 'Еда', queries: ['ресторан', 'кафе', 'столовая', 'пицца', 'бургер', 'суши'] },
  { key: 'bakery', label: 'Выпечка', queries: ['пекарня', 'кондитерская'] },
  { key: 'sweets', label: 'Сладкое', queries: ['десерты', 'мороженое', 'кондитерская'] },
  { key: 'groceries', label: 'Продукты', queries: ['магазин продуктов', 'супермаркет'] },
  { key: 'pharmacy', label: 'Аптеки', queries: ['аптека'] },
  { key: 'hotel', label: 'Отели', queries: ['отель', 'гостиница'] }
];

// Grozny center
const GROZNY_CENTER = [43.317, 45.698];
const DEFAULT_ZOOM = 13;

// Load Yandex Maps JS API dynamically to allow configurable key
function loadYandexMapsScript() {
  return new Promise((resolve, reject) => {
    if (window.ymaps) return resolve();
    const script = document.createElement('script');
    const params = new URLSearchParams({
      apikey: MAPS_API_KEY || '',
      lang: 'ru_RU',
      load: 'package.standard'
    });
    script.src = `https://api-maps.yandex.ru/2.1/?${params.toString()}`;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Yandex Maps JS API'));
    document.head.appendChild(script);
  });
}

// Bottom sheet drag/resize
function initSheet() {
  const sheet = document.getElementById('sheet');
  const grab = document.getElementById('sheet-grabber');
  let startY = 0;
  let startH = sheet.offsetHeight;
  const minH = Math.round(window.innerHeight * 0.22);
  const maxH = Math.round(window.innerHeight * 0.84);

  const onMove = (clientY) => {
    const dy = startY - clientY;
    let h = Math.min(maxH, Math.max(minH, startH + dy));
    sheet.style.height = `${h}px`;
  };

  const onPointerMove = (e) => onMove(e.clientY);
  const onTouchMove = (e) => { if (e.touches[0]) onMove(e.touches[0].clientY); };

  const stop = () => {
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', stop);
    window.removeEventListener('touchmove', onTouchMove);
    window.removeEventListener('touchend', stop);
    // snap
    const h = sheet.offsetHeight;
    const snapExpanded = window.innerHeight * 0.7;
    const snapCollapsed = window.innerHeight * 0.28;
    if (h > (snapExpanded + snapCollapsed) / 2) {
      sheet.classList.add('expanded');
      sheet.classList.remove('collapsed');
      sheet.style.height = '';
    } else {
      sheet.classList.add('collapsed');
      sheet.classList.remove('expanded');
      sheet.style.height = '';
    }
  };

  const start = (clientY) => {
    startY = clientY;
    startH = sheet.offsetHeight;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', stop);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', stop);
  };

  grab.addEventListener('pointerdown', (e) => start(e.clientY));
  grab.addEventListener('touchstart', (e) => { if (e.touches[0]) start(e.touches[0].clientY); });

  // initial state
  sheet.classList.add('collapsed');
}

// Filters UI
function initFilters(onSelect) {
  const filtersEl = document.getElementById('filters');
  filtersEl.innerHTML = '';
  CATEGORY_PRESETS.forEach((p, idx) => {
    const chip = document.createElement('button');
    chip.className = 'filter-chip' + (idx === 0 ? ' active' : '');
    chip.type = 'button';
    chip.textContent = p.label;
    chip.dataset.key = p.key;
    chip.addEventListener('click', () => {
      [...filtersEl.querySelectorAll('.filter-chip')].forEach(el => el.classList.remove('active'));
      chip.classList.add('active');
      onSelect(p);
    });
    filtersEl.appendChild(chip);
  });
}

// API fetcher to our Vercel function
async function fetchPlaces({ bbox, queries }) {
  const params = new URLSearchParams();
  if (bbox) params.set('bbox', bbox.join(','));
  if (queries && queries.length) params.set('q', queries.join('|'));
  const res = await fetch(`/api/places?${params.toString()}`);
  if (!res.ok) throw new Error('Не удалось загрузить список заведений');
  const data = await res.json();
  return data.features || [];
}

function makeMarkerLayout() {
  return ymaps.templateLayoutFactory.createClass('<div class="poi-marker"></div>');
}

function renderMarkers(map, features, clusterer) {
  const layout = makeMarkerLayout();
  const placemarks = features.map(f => {
    const [lon, lat] = f.geometry.coordinates;
    const props = f.properties || {};
    const meta = props.CompanyMetaData || {};
    const name = meta.name || props.name || 'Заведение';
    const rating = meta.rating ? `\u2B50 ${meta.rating}` : '';
    const addr = meta.address || (meta.addressName) || '';

    return new ymaps.Placemark([lat, lon], {
      balloonContentHeader: `<strong>${name}</strong>`,
      balloonContentBody: `${addr}${rating ? `<br/>${rating}` : ''}`,
      hintContent: name
    }, {
      iconLayout: layout,
      iconShape: { type: 'Circle', coordinates: [8, 8], radius: 8 },
      iconOffset: [-8, -8]
    });
  });

  if (!clusterer) {
    clusterer = new ymaps.Clusterer({
      clusterIconColor: '#6effb8',
      clusterDisableClickZoom: false,
      groupByCoordinates: false
    });
    map.geoObjects.add(clusterer);
  }

  clusterer.removeAll();
  clusterer.add(placemarks);
  return clusterer;
}

function createCard(feature) {
  const props = feature.properties || {};
  const meta = props.CompanyMetaData || {};
  const name = meta.name || props.name || 'Заведение';
  const rating = meta.rating || meta.Rating || undefined;
  const address = meta.address || meta.addressName || '';
  const url = meta.url || props.href || '';
  const photos = (meta.Photos && Array.isArray(meta.Photos) ? meta.Photos : [])
    .concat(meta.photos && Array.isArray(meta.photos) ? meta.photos : []);
  const photoUrl = photos.length && (photos[0].url || photos[0].previewUrl || photos[0].imageUrl);

  const el = document.createElement('a');
  el.className = 'card';
  if (url) { el.href = url; el.target = '_blank'; el.rel = 'noopener noreferrer'; }

  const initials = name.slice(0,1).toUpperCase();
  el.innerHTML = `
    <div class="card-cover" aria-hidden="true">${photoUrl ? `<img src="${photoUrl}" alt="${name}">` : initials}</div>
    <div class="card-body">
      <div class="card-title">${name}</div>
      <div class="card-sub">${address || 'Адрес не указан'}</div>
      <div class="card-row">
        ${rating ? `<span class="badge">★ ${rating}</span>` : ''}
        ${url ? `<span class="link">Открыть · ↗</span>` : ''}
      </div>
    </div>
  `;
  return el;
}

function renderCards(features) {
  const cardsEl = document.getElementById('cards');
  const metaEl = document.getElementById('results-meta');
  cardsEl.innerHTML = '';
  metaEl.textContent = features.length ? `Найдено: ${features.length}` : 'Ничего не найдено';
  features.forEach(f => cardsEl.appendChild(createCard(f)));
}

function getChechnyaBBox() {
  // Approx bbox around Grozny and nearby areas
  // [minLon, minLat, maxLon, maxLat]
  return [45.3, 43.1, 46.2, 43.7];
}

async function main() {
  initSheet();
  initFilters(async (preset) => {
    try {
      document.getElementById('results-meta').textContent = 'Загрузка…';
      const features = await fetchPlaces({ bbox: getChechnyaBBox(), queries: preset.queries });
      renderCards(features);
      if (window.__map && window.__clusterer) {
        window.__clusterer = renderMarkers(window.__map, features, window.__clusterer);
      }
    } catch (e) {
      document.getElementById('results-meta').textContent = e.message || 'Ошибка';
    }
  });

  await loadYandexMapsScript();
  await new Promise(resolve => ymaps.ready(resolve));

  const map = new ymaps.Map('map', {
    center: GROZNY_CENTER,
    zoom: DEFAULT_ZOOM,
    controls: ['zoomControl', 'geolocationControl']
  }, {
    suppressMapOpenBlock: true,
    yandexMapDisablePoiInteractivity: true
  });

  window.__map = map;
  window.__clusterer = renderMarkers(map, [], null);

  // Trigger initial load with 'Все'
  const initialPreset = CATEGORY_PRESETS[0];
  document.getElementById('filters').querySelector('.filter-chip')?.click();
}

main().catch(err => {
  console.error(err);
  document.getElementById('results-meta').textContent = 'Ошибка инициализации';
}); 