/**
 * scraper.js
 * Mengambil data spasial dari ArcGIS REST API Gistaru ATR/BPN
 * Semua request diproksikan melalui /api/proxy dan /api/discover
 * agar terhindar dari masalah CORS browser.
 */

'use strict';

// ──────────────────────────────────────────────
// KONFIGURASI ENDPOINT
// ──────────────────────────────────────────────
const ARCGIS_BASE = 'https://gistaru.atrbpn.go.id/arcgis/rest/services';

/**
 * Bangun URL proxy untuk satu ArcGIS endpoint.
 * Semua query params diteruskan, "url" adalah target aslinya.
 *
 * @param {string} arcgisUrl  - URL lengkap ke ArcGIS (sudah termasuk path)
 * @param {object} params     - tambahan query params
 * @returns {string}
 */
function buildProxyUrl(arcgisUrl, params = {}) {
  const base = new URL('/api/proxy', location.origin);
  base.searchParams.set('url', arcgisUrl);
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null) base.searchParams.set(k, v);
  });
  return base.toString();
}

/**
 * Bangun URL discover untuk service metadata.
 * @param {string} serviceUrl
 * @returns {string}
 */
function buildDiscoverUrl(serviceUrl) {
  const base = new URL('/api/discover', location.origin);
  base.searchParams.set('url', serviceUrl);
  return base.toString();
}

/**
 * Daftar service yang diketahui dari Gistaru.
 * Key = nama tampilan, value = path relatif dari ARCGIS_BASE
 * Diperoleh dari eksplorasi REST endpoint gistaru.
 */
const KNOWN_SERVICES = [
  // RTR Online layers
  { label: 'RTR – Pola Ruang',           path: 'RTROnline/RDTR/MapServer',   layerId: 0 },
  { label: 'RTR – Struktur Ruang',        path: 'RTROnline/RDTR/MapServer',   layerId: 1 },
  { label: 'RTR – Kawasan Lindung',       path: 'RTROnline/RTRW/MapServer',   layerId: 2 },
  { label: 'RTR – Kawasan Budidaya',      path: 'RTROnline/RTRW/MapServer',   layerId: 3 },
  { label: 'RTRW Provinsi',              path: 'RTROnline/RTRWP/MapServer',  layerId: 0 },
  { label: 'RTRW Kabupaten/Kota',        path: 'RTROnline/RTRWK/MapServer',  layerId: 0 },
  { label: 'RDTR',                        path: 'RTROnline/RDTR/MapServer',   layerId: 0 },
  // Bidang Tanah
  { label: 'Bidang Tanah (seluruh)',      path: 'BidangTanah/BT_All/MapServer', layerId: 0 },
  // ZNT (Zona Nilai Tanah)
  { label: 'Zona Nilai Tanah (ZNT)',      path: 'ZNT/ZNT_All/MapServer',      layerId: 0 },
];

/**
 * Daftar provinsi Indonesia dengan kode.
 */
const PROVINCES = [
  { code: '11', name: 'Aceh' },
  { code: '12', name: 'Sumatera Utara' },
  { code: '13', name: 'Sumatera Barat' },
  { code: '14', name: 'Riau' },
  { code: '15', name: 'Jambi' },
  { code: '16', name: 'Sumatera Selatan' },
  { code: '17', name: 'Bengkulu' },
  { code: '18', name: 'Lampung' },
  { code: '19', name: 'Kepulauan Bangka Belitung' },
  { code: '21', name: 'Kepulauan Riau' },
  { code: '31', name: 'DKI Jakarta' },
  { code: '32', name: 'Jawa Barat' },
  { code: '33', name: 'Jawa Tengah' },
  { code: '34', name: 'DI Yogyakarta' },
  { code: '35', name: 'Jawa Timur' },
  { code: '36', name: 'Banten' },
  { code: '51', name: 'Bali' },
  { code: '52', name: 'Nusa Tenggara Barat' },
  { code: '53', name: 'Nusa Tenggara Timur' },
  { code: '61', name: 'Kalimantan Barat' },
  { code: '62', name: 'Kalimantan Tengah' },
  { code: '63', name: 'Kalimantan Selatan' },
  { code: '64', name: 'Kalimantan Timur' },
  { code: '65', name: 'Kalimantan Utara' },
  { code: '71', name: 'Sulawesi Utara' },
  { code: '72', name: 'Sulawesi Tengah' },
  { code: '73', name: 'Sulawesi Selatan' },
  { code: '74', name: 'Sulawesi Tenggara' },
  { code: '75', name: 'Gorontalo' },
  { code: '76', name: 'Sulawesi Barat' },
  { code: '81', name: 'Maluku' },
  { code: '82', name: 'Maluku Utara' },
  { code: '91', name: 'Papua Barat' },
  { code: '92', name: 'Papua' },
  { code: '93', name: 'Papua Selatan' },
  { code: '94', name: 'Papua Tengah' },
  { code: '95', name: 'Papua Pegunungan' },
  { code: '96', name: 'Papua Barat Daya' },
];

// ──────────────────────────────────────────────
// STATE
// ──────────────────────────────────────────────
const State = {
  currentGeoJSON: null,
  currentServiceUrl: null,
  currentLayerId: null,
  totalFeatures: 0,
};

// ──────────────────────────────────────────────
// LOGGER UTILITY
// ──────────────────────────────────────────────
function log(msg, type = 'info') {
  const box = document.getElementById('log-box');
  if (!box) return;
  const time = new Date().toLocaleTimeString('id-ID');
  const line = document.createElement('div');
  line.className = `log-${type}`;
  line.textContent = `[${time}] ${msg}`;
  box.appendChild(line);
  box.scrollTop = box.scrollHeight;
}

function setStatus(text, type = 'idle') {
  const badge = document.getElementById('status-badge');
  if (!badge) return;
  badge.textContent = text;
  badge.className = `badge badge-${type}`;
}

// ──────────────────────────────────────────────
// ARCGIS REST API HELPERS
// ──────────────────────────────────────────────

/**
 * Ambil metadata dari MapServer/FeatureServer (via proxy)
 * @param {string} serviceUrl  - full URL ke MapServer/FeatureServer
 * @returns {Promise<object>}
 */
async function fetchServiceMeta(serviceUrl) {
  const url = buildProxyUrl(serviceUrl, { f: 'json' });
  log(`Mengambil metadata: ${serviceUrl}`, 'dim');
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || JSON.stringify(data.error));
  return data;
}

/**
 * Query layer dari MapServer/FeatureServer (via proxy)
 * @param {string} serviceUrl
 * @param {number} layerId
 * @param {object} options
 */
async function queryLayer(serviceUrl, layerId, options = {}) {
  const {
    where = '1=1',
    maxFeatures = 1000,
    bbox = null,
    outFields = '*',
    resultOffset = 0,
  } = options;

  // Bangun params ArcGIS
  const arcgisParams = {
    where,
    outFields,
    f: 'geojson',
    resultRecordCount: maxFeatures,
    resultOffset,
    returnGeometry: true,
    geometryPrecision: 6,
  };

  if (bbox) {
    arcgisParams.geometry       = bbox.join(',');
    arcgisParams.geometryType   = 'esriGeometryEnvelope';
    arcgisParams.inSR           = '4326';
    arcgisParams.spatialRel     = 'esriSpatialRelIntersects';
  }

  const arcgisTarget = `${serviceUrl}/${layerId}/query`;
  const proxyUrl = buildProxyUrl(arcgisTarget, arcgisParams);

  log(`Query (proxy): .../${layerId}/query?where=${where}&n=${maxFeatures}`, 'dim');

  const res = await fetch(proxyUrl);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Respons bukan JSON valid');
  }

  if (data.error) throw new Error(`ArcGIS Error: ${data.error.message || JSON.stringify(data.error)}`);
  return data;
}

/**
 * Ambil semua fitur dengan pagination otomatis
 */
async function queryAll(serviceUrl, layerId, options = {}) {
  const pageSize = Math.min(options.maxFeatures || 1000, 2000);
  let allFeatures = [];
  let offset = 0;
  let totalCount = null;

  setStatus('Loading…', 'loading');
  log(`Mulai mengambil data layer ${layerId}…`, 'info');

  // Cek apakah server support pagination
  let supportsPagination = false;
  try {
    const meta = await fetchServiceMeta(`${serviceUrl}/${layerId}`);
    totalCount = meta.count;
    supportsPagination =
      meta.advancedQueryCapabilities?.supportsPagination ||
      meta.supportsPagination ||
      false;
    log(`Layer: "${meta.name}" | Tipe: ${meta.geometryType || 'N/A'}`, 'info');
    if (totalCount !== undefined) {
      log(`Total fitur di server: ${totalCount}`, 'info');
    }
  } catch (e) {
    log(`Tidak bisa baca metadata layer: ${e.message}`, 'warn');
  }

  const maxFetch = options.maxFeatures || 1000;

  do {
    const chunk = await queryLayer(serviceUrl, layerId, {
      ...options,
      maxFeatures: Math.min(pageSize, maxFetch - allFeatures.length),
      resultOffset: offset,
    });

    if (!chunk.features || chunk.features.length === 0) break;
    allFeatures = allFeatures.concat(chunk.features);
    offset += chunk.features.length;

    log(`  ↳ ${allFeatures.length} fitur dimuat…`, 'dim');

    if (!supportsPagination || chunk.features.length < pageSize) break;
    if (allFeatures.length >= maxFetch) break;
  } while (true);

  const geojson = {
    type: 'FeatureCollection',
    features: allFeatures,
    metadata: {
      source: serviceUrl,
      layerId,
      fetchedAt: new Date().toISOString(),
      totalFetched: allFeatures.length,
    },
  };

  log(`✓ Selesai: ${allFeatures.length} fitur`, 'info');
  setStatus(`${allFeatures.length} fitur`, 'ok');

  return geojson;
}

/**
 * Discover semua layers dari sebuah service URL (via /api/discover)
 */
async function discoverLayers(serviceUrl) {
  const url = buildDiscoverUrl(serviceUrl);
  log(`Discover layers (proxy): ${serviceUrl}`, 'dim');
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (data.error) throw new Error(data.message || 'Gagal discover layers');
  return data.layers || [];
}

// ──────────────────────────────────────────────
// DOWNLOAD HELPERS
// ──────────────────────────────────────────────

function downloadJSON(data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/geo+json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  log(`Download GeoJSON: ${filename}`, 'info');
}

function downloadCSV(geojson, filename) {
  if (!geojson?.features?.length) return;

  // Kumpulkan semua keys
  const keys = new Set();
  geojson.features.forEach(f => Object.keys(f.properties || {}).forEach(k => keys.add(k)));
  const headers = ['id', ...keys];

  const rows = geojson.features.map((f, i) => {
    const props = f.properties || {};
    return headers.map(h => {
      if (h === 'id') return i + 1;
      const v = props[h];
      if (v === null || v === undefined) return '';
      const s = String(v).replace(/"/g, '""');
      return s.includes(',') || s.includes('\n') ? `"${s}"` : s;
    }).join(',');
  });

  const csv = [headers.join(','), ...rows].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  log(`Download CSV: ${filename}`, 'info');
}

// ──────────────────────────────────────────────
// PARSE CUSTOM URL → SERVICE BASE + LAYER ID
// ──────────────────────────────────────────────
function parseArcGISUrl(rawUrl) {
  rawUrl = rawUrl.trim();
  // Format: .../MapServer/0 atau .../FeatureServer/0
  const m = rawUrl.match(/^(.*\/(?:MapServer|FeatureServer))(?:\/(\d+))?/i);
  if (m) {
    return {
      serviceUrl: m[1],
      layerId: m[2] !== undefined ? parseInt(m[2], 10) : 0,
    };
  }
  // Hanya base URL
  return { serviceUrl: rawUrl, layerId: 0 };
}

// ──────────────────────────────────────────────
// EXPOSE GLOBALLY (dipakai oleh map.js)
// ──────────────────────────────────────────────
window.Scraper = {
  ARCGIS_BASE,
  KNOWN_SERVICES,
  PROVINCES,
  State,
  log,
  setStatus,
  buildProxyUrl,
  buildDiscoverUrl,
  fetchServiceMeta,
  queryLayer,
  queryAll,
  discoverLayers,
  downloadJSON,
  downloadCSV,
  parseArcGISUrl,
};
