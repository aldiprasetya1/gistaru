/**
 * api/proxy.js — Vercel Serverless Function
 * CORS proxy ke ArcGIS REST API Gistaru ATR/BPN
 *
 * Cara pakai dari frontend:
 *   GET /api/proxy?url=<encoded ArcGIS URL>&<params>
 *
 * Contoh:
 *   /api/proxy?url=https%3A%2F%2Fgistaru.atrbpn.go.id%2F...%2FMapServer%2F0%2Fquery&where=1%3D1&f=geojson
 */

const ALLOWED_HOST = 'gistaru.atrbpn.go.id';
const TIMEOUT_MS   = 25000; // 25 detik (Vercel limit 30 detik)

// ── CORS headers yang dikirim ke semua response ──
const CORS_HEADERS = {
  'Access-Control-Allow-Origin':  '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept',
  'Cache-Control':                'public, max-age=60, stale-while-revalidate=300',
};

export default async function handler(req, res) {
  // ── Preflight OPTIONS ──
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }

  // ── Hanya izinkan GET ──
  if (req.method !== 'GET') {
    return sendError(res, 405, 'Method Not Allowed');
  }

  // ── Ambil & validasi parameter url ──
  const { url: rawUrl, ...restParams } = req.query;

  if (!rawUrl) {
    return sendError(res, 400, 'Parameter "url" wajib diisi. Contoh: /api/proxy?url=https://gistaru...');
  }

  let targetUrl;
  try {
    targetUrl = new URL(rawUrl);
  } catch {
    return sendError(res, 400, `URL tidak valid: ${rawUrl}`);
  }

  // ── Whitelist host — hanya izinkan gistaru.atrbpn.go.id ──
  if (targetUrl.hostname !== ALLOWED_HOST) {
    return sendError(res, 403, `Host tidak diizinkan: ${targetUrl.hostname}. Hanya ${ALLOWED_HOST} yang diperbolehkan.`);
  }

  // ── Teruskan query params dari request (selain "url") ──
  Object.entries(restParams).forEach(([k, v]) => {
    if (v !== undefined) targetUrl.searchParams.set(k, v);
  });

  // Pastikan selalu minta JSON
  if (!targetUrl.searchParams.has('f')) {
    targetUrl.searchParams.set('f', 'json');
  }

  const finalUrl = targetUrl.toString();

  // ── Fetch ke ArcGIS dengan timeout ──
  let arcgisRes;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    arcgisRes = await fetch(finalUrl, {
      headers: {
        'User-Agent': 'GistaruScraper/1.0',
        'Accept':     'application/json, application/geo+json, */*',
      },
      signal: controller.signal,
    });

    clearTimeout(timer);
  } catch (err) {
    if (err.name === 'AbortError') {
      return sendError(res, 504, 'Timeout: ArcGIS server tidak merespons dalam 25 detik.');
    }
    return sendError(res, 502, `Gagal menghubungi ArcGIS server: ${err.message}`);
  }

  // ── Teruskan response ke client ──
  const contentType = arcgisRes.headers.get('content-type') || 'application/json';
  const body = await arcgisRes.text();

  // Deteksi error dari ArcGIS (HTTP 200 tapi body berisi error)
  if (contentType.includes('json')) {
    try {
      const json = JSON.parse(body);
      if (json.error) {
        return sendError(res, 422, `ArcGIS Error ${json.error.code}: ${json.error.message}`);
      }
    } catch { /* biarkan lewat */ }
  }

  res.writeHead(arcgisRes.status, {
    ...CORS_HEADERS,
    'Content-Type': contentType,
    'X-Proxied-From': ALLOWED_HOST,
  });
  res.end(body);
}

// ── Helper error response ──
function sendError(res, status, message) {
  res.writeHead(status, { ...CORS_HEADERS, 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: true, status, message }));
}
