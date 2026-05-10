/**
 * map.js
 * Inisialisasi peta Leaflet + logika UI untuk Gistaru Scraper
 */

'use strict';

// ──────────────────────────────────────────────
// INISIALISASI PETA
// ──────────────────────────────────────────────
const map = L.map('map', {
  center: [-2.5, 118],
  zoom: 5,
  zoomControl: true,
});

// Basemaps
const basemaps = {
  'OpenStreetMap': L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom: 19,
  }),
  'Satellite (ESRI)': L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    attribution: 'Tiles © Esri',
    maxZoom: 19,
  }),
  'Topo (ESRI)': L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', {
    attribution: 'Tiles © Esri',
    maxZoom: 19,
  }),
};

let currentBasemapKey = 'OpenStreetMap';
basemaps[currentBasemapKey].addTo(map);

// Layer aktif
let activeGeoLayer = null;

// ──────────────────────────────────────────────
// WARNA KATEGORI OTOMATIS
// ──────────────────────────────────────────────
const colorPalette = [
  '#e6194b','#3cb44b','#ffe119','#4363d8','#f58231',
  '#911eb4','#42d4f4','#f032e6','#bfef45','#fabed4',
  '#469990','#dcbeff','#9A6324','#fffac8','#800000',
  '#aaffc3','#808000','#ffd8b1','#000075','#a9a9a9',
];
const categoryColors = {};
let colorIndex = 0;

function getColor(value) {
  if (!value) return '#888888';
  if (!categoryColors[value]) {
    categoryColors[value] = colorPalette[colorIndex % colorPalette.length];
    colorIndex++;
  }
  return categoryColors[value];
}

// Coba deteksi field untuk pewarnaan kategori
function detectColorField(features) {
  const candidates = ['NAMOBJ', 'PERUNTUKAN', 'ZONA', 'FUNGSI', 'JENIS', 'TYPE', 'KETERANGAN', 'KODE_ZONA'];
  const props = features[0]?.properties || {};
  for (const c of candidates) {
    if (props[c] !== undefined) return c;
  }
  // Fallback: field pertama bertipe string
  for (const k of Object.keys(props)) {
    if (typeof props[k] === 'string') return k;
  }
  return null;
}

// ──────────────────────────────────────────────
// RENDER GEOJSON KE PETA
// ──────────────────────────────────────────────
function renderGeoJSON(geojson) {
  if (activeGeoLayer) {
    map.removeLayer(activeGeoLayer);
  }

  if (!geojson?.features?.length) {
    Scraper.log('Tidak ada fitur untuk ditampilkan.', 'warn');
    return;
  }

  const colorField = detectColorField(geojson.features);
  Scraper.log(`Field warna: ${colorField || 'default'}`, 'dim');

  activeGeoLayer = L.geoJSON(geojson, {
    style: feature => {
      const val = colorField ? feature.properties[colorField] : null;
      return {
        color: '#333',
        weight: 0.8,
        opacity: 0.9,
        fillColor: getColor(val),
        fillOpacity: 0.55,
      };
    },
    pointToLayer: (feature, latlng) =>
      L.circleMarker(latlng, {
        radius: 6,
        fillColor: '#e63946',
        color: '#333',
        weight: 1,
        fillOpacity: 0.85,
      }),
    onEachFeature: (feature, layer) => {
      layer.on('click', () => showFeatureInfo(feature.properties));
    },
  }).addTo(map);

  // Zoom ke layer
  try {
    map.fitBounds(activeGeoLayer.getBounds(), { padding: [30, 30] });
  } catch {}

  // Render tabel atribut
  renderAttrTable(geojson.features);

  // Tampilkan tombol tabel
  document.getElementById('btnToggleAttr').classList.remove('hidden');
}

// ──────────────────────────────────────────────
// FEATURE INFO BOX
// ──────────────────────────────────────────────
function showFeatureInfo(props) {
  const box = document.getElementById('feature-info');
  const table = document.getElementById('feature-table');

  if (!props || Object.keys(props).length === 0) {
    table.innerHTML = '<p style="color:var(--text-muted);font-size:11px">Tidak ada atribut.</p>';
    box.classList.remove('hidden');
    return;
  }

  let html = '<table>';
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === '') continue;
    html += `<tr><td>${escapeHtml(k)}</td><td>${escapeHtml(String(v))}</td></tr>`;
  }
  html += '</table>';
  table.innerHTML = html;
  box.classList.remove('hidden');
}

function escapeHtml(str) {
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ──────────────────────────────────────────────
// TABEL ATRIBUT
// ──────────────────────────────────────────────
let allRows = [];

function renderAttrTable(features) {
  if (!features?.length) return;
  allRows = features;

  const keys = Object.keys(features[0].properties || {});
  const thead = document.getElementById('attr-thead');
  const tbody = document.getElementById('attr-tbody');

  thead.innerHTML = `<tr>${keys.map(k => `<th title="${k}">${k}</th>`).join('')}</tr>`;
  renderTableRows(features, keys, tbody);
}

function renderTableRows(features, keys, tbody) {
  tbody.innerHTML = features.slice(0, 500).map((f, i) => {
    const props = f.properties || {};
    return `<tr data-idx="${i}">${keys.map(k => {
      const v = props[k];
      return `<td title="${escapeHtml(String(v ?? ''))}">${escapeHtml(String(v ?? ''))}</td>`;
    }).join('')}</tr>`;
  }).join('');

  // Click to highlight
  tbody.querySelectorAll('tr').forEach(row => {
    row.addEventListener('click', () => {
      const idx = parseInt(row.dataset.idx, 10);
      showFeatureInfo(features[idx]?.properties);
      // Try to zoom to feature
      if (activeGeoLayer) {
        const layers = activeGeoLayer.getLayers();
        if (layers[idx]) {
          const l = layers[idx];
          if (l.getBounds) map.fitBounds(l.getBounds(), { maxZoom: 14 });
          else if (l.getLatLng) map.setView(l.getLatLng(), 14);
        }
      }
    });
  });
}

// ──────────────────────────────────────────────
// UPDATE RESULT SUMMARY
// ──────────────────────────────────────────────
function updateSummary(geojson) {
  const el = document.getElementById('result-summary');
  if (!geojson) {
    el.innerHTML = 'Belum ada data dimuat.';
    return;
  }
  const n = geojson.features.length;
  const meta = geojson.metadata || {};
  const types = [...new Set(geojson.features.map(f => f.geometry?.type).filter(Boolean))];
  el.innerHTML = `
    <strong>${n}</strong> fitur dimuat<br>
    Tipe geometri: <strong>${types.join(', ') || 'N/A'}</strong><br>
    Waktu: ${meta.fetchedAt ? new Date(meta.fetchedAt).toLocaleString('id-ID') : '-'}<br>
    Sumber: <span style="word-break:break-all;font-size:10px;color:var(--text-muted)">${meta.source || '-'}</span>
  `;
}

// ──────────────────────────────────────────────
// INISIALISASI UI
// ──────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  const S = Scraper;

  // ── Isi dropdown provinsi
  const selProvinsi = document.getElementById('selectProvinsi');
  S.PROVINCES.forEach(p => {
    const opt = document.createElement('option');
    opt.value = p.code;
    opt.textContent = p.name;
    selProvinsi.appendChild(opt);
  });

  // ── Isi dropdown layer/service
  const selLayer = document.getElementById('selectLayer');
  S.KNOWN_SERVICES.forEach((svc, i) => {
    const opt = document.createElement('option');
    opt.value = i;
    opt.textContent = svc.label;
    selLayer.appendChild(opt);
  });

  // ── Aktifkan select layer ketika provinsi dipilih
  selProvinsi.addEventListener('change', () => {
    if (selProvinsi.value) {
      selLayer.disabled = false;
      document.getElementById('btnFetch').disabled = false;
    } else {
      selLayer.disabled = true;
      document.getElementById('btnFetch').disabled = true;
    }
  });

  // ── Load custom URL → discover layers
  document.getElementById('btnLoadCustom').addEventListener('click', async () => {
    const rawUrl = document.getElementById('customUrl').value.trim();
    if (!rawUrl) return;

    const { serviceUrl } = S.parseArcGISUrl(rawUrl);
    S.log(`Discover layers dari: ${serviceUrl}`, 'info');
    setLoadingOverlay(true);

    try {
      const layers = await S.discoverLayers(serviceUrl);
      selLayer.innerHTML = '<option value="">-- Pilih Layer --</option>';
      layers.forEach(l => {
        const opt = document.createElement('option');
        // Store serviceUrl + layerId as JSON
        opt.value = JSON.stringify({ serviceUrl, layerId: l.id });
        opt.textContent = `[${l.id}] ${l.name} (${l.type})`;
        selLayer.appendChild(opt);
      });
      selLayer.disabled = false;
      document.getElementById('btnFetch').disabled = false;
      S.log(`Ditemukan ${layers.length} layer`, 'info');
    } catch (e) {
      S.log(`Gagal discover: ${e.message}`, 'error');
      S.setStatus('Error', 'error');
      // Coba langsung fetch
      selLayer.innerHTML = `<option value='{"serviceUrl":"${serviceUrl}","layerId":0}'>Layer 0 (auto)</option>`;
      selLayer.disabled = false;
      document.getElementById('btnFetch').disabled = false;
    } finally {
      setLoadingOverlay(false);
    }
  });

  // ── Tombol Ambil Data
  document.getElementById('btnFetch').addEventListener('click', async () => {
    const where = document.getElementById('whereClause').value || '1=1';
    const maxFeatures = parseInt(document.getElementById('maxFeatures').value, 10) || 1000;
    const useBbox = document.getElementById('chkBbox').checked;

    let serviceUrl, layerId;

    // Cek apakah layer dari custom URL atau known service
    const layerVal = selLayer.value;
    if (layerVal && layerVal.startsWith('{')) {
      const parsed = JSON.parse(layerVal);
      serviceUrl = parsed.serviceUrl;
      layerId = parsed.layerId;
    } else if (layerVal !== '') {
      const svc = S.KNOWN_SERVICES[parseInt(layerVal, 10)];
      serviceUrl = `${S.ARCGIS_BASE}/${svc.path}`;
      layerId = svc.layerId;
    } else {
      S.log('Pilih layer terlebih dahulu.', 'warn');
      return;
    }

    // Bbox dari view peta jika diaktifkan
    let bbox = null;
    if (useBbox) {
      const b = map.getBounds();
      bbox = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
      S.log(`Bbox aktif: [${bbox.map(v=>v.toFixed(4)).join(', ')}]`, 'dim');
    }

    setLoadingOverlay(true);
    S.State.currentServiceUrl = serviceUrl;
    S.State.currentLayerId = layerId;

    try {
      const geojson = await S.queryAll(serviceUrl, layerId, { where, maxFeatures, bbox });
      S.State.currentGeoJSON = geojson;

      renderGeoJSON(geojson);
      updateSummary(geojson);

      // Aktifkan tombol download & hapus
      document.getElementById('btnDownloadGeoJSON').disabled = false;
      document.getElementById('btnDownloadCSV').disabled = false;
      document.getElementById('btnClear').disabled = false;
    } catch (e) {
      S.log(`Error: ${e.message}`, 'error');
      S.setStatus('Error', 'error');
      alert(`Gagal mengambil data:\n${e.message}\n\nPastikan URL service benar dan dapat diakses.`);
    } finally {
      setLoadingOverlay(false);
    }
  });

  // ── Download GeoJSON
  document.getElementById('btnDownloadGeoJSON').addEventListener('click', () => {
    const geojson = S.State.currentGeoJSON;
    if (!geojson) return;
    const name = `gistaru_data_${Date.now()}.geojson`;
    S.downloadJSON(geojson, name);
  });

  // ── Download CSV
  document.getElementById('btnDownloadCSV').addEventListener('click', () => {
    const geojson = S.State.currentGeoJSON;
    if (!geojson) return;
    const name = `gistaru_data_${Date.now()}.csv`;
    S.downloadCSV(geojson, name);
  });

  // ── Hapus Layer
  document.getElementById('btnClear').addEventListener('click', () => {
    if (activeGeoLayer) {
      map.removeLayer(activeGeoLayer);
      activeGeoLayer = null;
    }
    S.State.currentGeoJSON = null;
    updateSummary(null);
    document.getElementById('btnDownloadGeoJSON').disabled = true;
    document.getElementById('btnDownloadCSV').disabled = true;
    document.getElementById('btnClear').disabled = true;
    document.getElementById('feature-info').classList.add('hidden');
    document.getElementById('attr-panel').classList.add('hidden');
    document.getElementById('btnToggleAttr').classList.add('hidden');
    S.setStatus('Idle', 'idle');
    S.log('Layer dihapus.', 'info');
  });

  // ── Tutup feature info
  document.getElementById('btnCloseInfo').addEventListener('click', () => {
    document.getElementById('feature-info').classList.add('hidden');
  });

  // ── Toggle tabel atribut
  document.getElementById('btnToggleAttr').addEventListener('click', () => {
    const panel = document.getElementById('attr-panel');
    panel.classList.toggle('hidden');
  });
  document.getElementById('btnCloseAttr').addEventListener('click', () => {
    document.getElementById('attr-panel').classList.add('hidden');
  });

  // ── Cari di tabel atribut
  document.getElementById('attrSearch').addEventListener('input', function () {
    const q = this.value.toLowerCase();
    const features = S.State.currentGeoJSON?.features || [];
    const filtered = q
      ? features.filter(f =>
          JSON.stringify(f.properties || {}).toLowerCase().includes(q)
        )
      : features;
    const keys = Object.keys(features[0]?.properties || {});
    renderTableRows(filtered, keys, document.getElementById('attr-tbody'));
  });

  // ── Clear log
  document.getElementById('btnClearLog').addEventListener('click', () => {
    document.getElementById('log-box').innerHTML = '';
  });

  // ── Sidebar toggle
  document.getElementById('sidebarToggle').addEventListener('click', () => {
    const sidebar = document.getElementById('sidebar');
    sidebar.classList.toggle('collapsed');
    const icon = document.querySelector('#sidebarToggle i');
    icon.className = sidebar.classList.contains('collapsed')
      ? 'fa-solid fa-chevron-right'
      : 'fa-solid fa-chevron-left';
    // Revalidate map size
    setTimeout(() => map.invalidateSize(), 300);
  });

  // ── Zoom ke Indonesia
  document.getElementById('btnZoomIndo').addEventListener('click', () => {
    map.setView([-2.5, 118], 5);
  });

  // ── Zoom ke layer aktif
  document.getElementById('btnZoomLayer').addEventListener('click', () => {
    if (activeGeoLayer) {
      try { map.fitBounds(activeGeoLayer.getBounds(), { padding: [20, 20] }); }
      catch { S.log('Tidak bisa zoom ke layer.', 'warn'); }
    } else {
      S.log('Tidak ada layer aktif.', 'warn');
    }
  });

  // ── Ganti basemap
  document.getElementById('btnToggleBase').addEventListener('click', () => {
    const keys = Object.keys(basemaps);
    const idx = keys.indexOf(currentBasemapKey);
    const next = keys[(idx + 1) % keys.length];
    map.removeLayer(basemaps[currentBasemapKey]);
    basemaps[next].addTo(map);
    currentBasemapKey = next;
    S.log(`Basemap: ${next}`, 'dim');
  });

  S.log('Gistaru Scraper siap. Pilih provinsi & layer lalu klik "Ambil Data".', 'info');
});

// ──────────────────────────────────────────────
// LOADING OVERLAY
// ──────────────────────────────────────────────
function setLoadingOverlay(show) {
  let overlay = document.getElementById('loading-overlay');
  if (show) {
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'loading-overlay';
      overlay.className = 'loading-overlay';
      overlay.innerHTML = '<div class="spinner"></div>';
      document.querySelector('.map-container').appendChild(overlay);
    }
  } else {
    if (overlay) overlay.remove();
  }
}
