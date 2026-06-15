import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 4173);
const OVERPASS_ENDPOINTS = [
  'https://lz4.overpass-api.de/api/interpreter',
  'https://z.overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter'
];

const REGIONS = {
  seoul_core: {
    id: 'seoul_core',
    name: '서울 중심부',
    label: '서울 중심부',
    description: '종로, 중구, 용산 일부를 포함한 핵심 지역',
    bbox: [37.548, 126.956, 37.584, 127.013]
  },
  incheon_central: {
    id: 'incheon_central',
    name: '인천 중심부',
    label: '인천 중심부',
    description: '구도심과 항만 인접 구역 위주',
    bbox: [37.430, 126.641, 37.492, 126.727]
  },
  gyunggi_west: {
    id: 'gyunggi_west',
    name: '경기 서부',
    label: '경기 서부',
    description: '부천, 시흥, 안산 북부 일부',
    bbox: [37.352, 126.738, 37.457, 126.925]
  }
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.ico': 'image/x-icon'
};

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*'
  });
  res.end(JSON.stringify(payload));
}

function buildOverpassQuery([south, west, north, east]) {
  const bbox = `${south},${west},${north},${east}`;
  const selectors = [
    ['tourism', ['attraction', 'museum', 'viewpoint', 'gallery', 'hotel', 'guest_house']],
    ['historic', ['monument', 'memorial', 'archaeological_site', 'ruins', 'castle']],
    ['leisure', ['park', 'garden', 'nature_reserve']],
    ['natural', ['water', 'peak', 'tree']]
  ];
  const parts = [];

  for (const [tag, values] of selectors) {
    for (const value of values) {
      parts.push(`node["${tag}"="${value}"]["name"](${bbox});`);
      parts.push(`way["${tag}"="${value}"]["name"](${bbox});`);
      parts.push(`relation["${tag}"="${value}"]["name"](${bbox});`);
    }
  }

  return `
[out:json][timeout:35];
(
  ${parts.join('\n  ')}
);
out center qt;
`;
}

async function fetchJsonWithTimeout(url, options, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Request timed out')), timeoutMs);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal
    });
    return response;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchOverpass(regionId) {
  const region = REGIONS[regionId];
  if (!region) {
    throw new Error(`Unknown region: ${regionId}`);
  }

  const query = buildOverpassQuery(region.bbox);
  let lastError = null;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const response = await fetchJsonWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/x-www-form-urlencoded;charset=UTF-8',
            accept: 'application/json',
            'user-agent': 'TourMap/1.0 (OpenClaw)'
          },
          body: new URLSearchParams({ data: query })
        },
        25000
      );

      if (!response.ok) {
        lastError = new Error(`${endpoint} -> ${response.status} ${response.statusText}`);
        continue;
      }

      const data = await response.json();
      const elements = Array.isArray(data.elements) ? data.elements : [];
      const trimmedElements = trimElements(elements);

      return {
        ...data,
        elements: trimmedElements,
        meta: {
          totalElements: elements.length,
          returnedElements: trimmedElements.length
        }
      };
    } catch (error) {
      lastError = error;
    }
  }

  throw new Error(
    `Overpass request failed on all mirrors: ${
      lastError instanceof Error ? lastError.message : String(lastError)
    }`
  );
}

function scoreElement(element) {
  const tags = element.tags || {};
  const categoryScore = {
    tourism: 400,
    historic: 300,
    leisure: 200,
    natural: 100
  };

  let score = 0;
  for (const key of Object.keys(categoryScore)) {
    if (tags[key]) score = Math.max(score, categoryScore[key]);
  }

  if (tags.name) score += 50;
  if (element.type === 'node') score += 20;
  if (element.type === 'way') score += 10;

  return score;
}

function trimElements(elements, limit = 160) {
  return [...elements].sort((a, b) => scoreElement(b) - scoreElement(a)).slice(0, limit);
}

async function serveStatic(req, res, pathname) {
  const safePath = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.join(__dirname, safePath);

  if (!filePath.startsWith(__dirname)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const fileStat = await stat(filePath);
    if (!fileStat.isFile()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const content = await readFile(filePath);
    res.writeHead(200, {
      'content-type': MIME[ext] || 'application/octet-stream'
    });
    res.end(content);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (url.pathname === '/api/regions') {
      sendJson(res, 200, { regions: Object.values(REGIONS) });
      return;
    }

    if (url.pathname === '/api/overpass') {
      const regionId = url.searchParams.get('region') || 'seoul_core';
      const region = REGIONS[regionId];

      if (!region) {
        sendJson(res, 404, { error: 'Unknown region' });
        return;
      }

      const data = await fetchOverpass(regionId);
      sendJson(res, 200, {
        region,
        data
      });
      return;
    }

    await serveStatic(req, res, url.pathname);
  } catch (error) {
    sendJson(res, 500, {
      error: error instanceof Error ? error.message : String(error)
    });
  }
});

server.listen(PORT, () => {
  console.log(`tourmap server listening on http://localhost:${PORT}`);
});
