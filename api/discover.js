/**
 * api/discover.js — Vercel Serverless Function
 * Discover semua layer dari sebuah ArcGIS MapServer/FeatureServer URL
 *
 * Cara pakai:
 *   GET /api/discover?url=<encoded service URL>
 *
 * Response:
 *   { layers: [ { id, name, type, geometryType, minScale, maxScale } ] }
 */

const ALLOWED_HOST = 'gistaru.atrbpn.go.id';
const TIMEOUT_MS   = 20000;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin':  '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control':                'public, max-age=300',
};

export default async function handler(req, res) {
  // ── Preflight ──
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }

  if (req.method !== 'GET') {
    return sendError(res, 405, 'Method Not Allowed');
  }

  const { url: rawUrl } = req.query;
  if (!rawUrl) {
    return sendError(res, 400, 'Parameter "url" wajib diisi.');
  }

  let serviceUrl;
  try {
    serviceUrl = new URL(rawUrl);
  } catch {
    return sendError(res, 400, `URL tidak valid: ${rawUrl}`);
  }

  if (serviceUrl.hostname !== ALLOWED_HOST) {
    return sendError(res, 403, `Host tidak diizinkan: ${serviceUrl.hostname}`);
  }

  // ── Fetch service metadata ──
  serviceUrl.searchParams.set('f', 'json');
  const finalUrl = serviceUrl.toString();

  let data;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    const arcgisRes = await fetch(finalUrl, {
      headers: { 'User-Agent': 'GistaruScraper/1.0', Accept: 'application/json' },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!arcgisRes.ok) {
      return sendError(res, 502, `ArcGIS server merespons HTTP ${arcgisRes.status}`);
    }

    data = await arcgisRes.json();
  } catch (err) {
    if (err.name === 'AbortError') {
      return sendError(res, 504, 'Timeout: ArcGIS server tidak merespons.');
    }
    return sendError(res, 502, `Gagal fetch: ${err.message}`);
  }

  if (data.error) {
    return sendError(res, 422, `ArcGIS Error ${data.error.code}: ${data.error.message}`);
  }

  // ── Bangun daftar layer ──
  const layers = (data.layers || []).map(l => ({
    id:           l.id,
    name:         l.name,
    type:         l.type,
    geometryType: l.geometryType || null,
    minScale:     l.minScale    || 0,
    maxScale:     l.maxScale    || 0,
  }));

  // Tambahkan info service
  const payload = {
    serviceDescription: data.serviceDescription || '',
    mapName:            data.mapName || '',
    spatialReference:   data.spatialReference || {},
    layers,
    totalLayers:        layers.length,
  };

  res.writeHead(200, { ...CORS_HEADERS, 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}

function sendError(res, status, message) {
  res.writeHead(status, { ...CORS_HEADERS, 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: true, status, message }));
}
