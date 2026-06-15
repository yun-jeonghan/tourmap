const REGIONS = [
  {
    id: 'seoul_core',
    name: '서울 중심부',
    description: '종로·중구·용산 일부를 포함한 핵심 구역',
    bbox: [37.548, 126.956, 37.584, 127.013],
    center: [37.5665, 126.978]
  },
  {
    id: 'incheon_central',
    name: '인천 중심부',
    description: '구도심과 항만 인접 구역 위주',
    bbox: [37.430, 126.641, 37.492, 126.727],
    center: [37.4563, 126.7052]
  },
  {
    id: 'gyunggi_west',
    name: '경기 서부',
    description: '부천, 시흥, 안산 북부 일부',
    bbox: [37.352, 126.738, 37.457, 126.925],
    center: [37.401, 126.832]
  }
];

const CATEGORY_META = {
  amenity: { label: 'amenity', color: '#7fd3ff' },
  tourism: { label: 'tourism', color: '#8cf5c8' },
  historic: { label: 'historic', color: '#ffcb6b' },
  leisure: { label: 'leisure', color: '#b7a0ff' },
  natural: { label: 'natural', color: '#ff8f91' },
  railway: { label: 'railway', color: '#ffe29a' }
};

const CATEGORY_PRIORITY = ['tourism', 'historic', 'leisure', 'natural', 'railway', 'amenity'];

const map = L.map('map', {
  zoomControl: false,
  preferCanvas: true
}).setView(REGIONS[0].center, 13);

L.control.zoom({ position: 'bottomright' }).addTo(map);

L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution:
    '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors'
}).addTo(map);

const markerLayer = L.layerGroup().addTo(map);
const shapeLayer = L.geoJSON(null, {
  style: (feature) => ({
    color: feature?.properties?.color || '#7fd3ff',
    weight: 2,
    opacity: 0.9,
    fillOpacity: 0.18
  }),
  onEachFeature: (feature, layer) => {
    if (feature?.properties?.popup) {
      layer.bindPopup(feature.properties.popup);
    }
  }
}).addTo(map);

const regionList = document.getElementById('region-list');
const statusEl = document.getElementById('status');
const legendEl = document.getElementById('legend');
const regionTitle = document.getElementById('region-title');
const regionDescription = document.getElementById('region-description');

const statCount = document.getElementById('stat-count');
const statPoints = document.getElementById('stat-points');
const statShapes = document.getElementById('stat-shapes');
const statUpdated = document.getElementById('stat-updated');

let activeRegionId = REGIONS[0].id;
let currentRequest = 0;

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function detectCategory(tags = {}) {
  for (const key of CATEGORY_PRIORITY) {
    if (tags[key]) return key;
  }
  return 'amenity';
}

function formatTags(tags = {}) {
  const preferred = ['name', 'amenity', 'tourism', 'historic', 'leisure', 'natural', 'railway'];
  const pieces = [];

  for (const key of preferred) {
    if (tags[key]) pieces.push(`${key}: ${tags[key]}`);
  }

  return pieces.slice(0, 5).join(' · ');
}

function buildPopup(tags = {}) {
  const name = escapeHtml(tags.name || tags['name:ko'] || '이름 없는 객체');
  const category = escapeHtml(detectCategory(tags));
  const meta = escapeHtml(formatTags(tags));

  return `
    <div>
      <p class="popup-name">${name}</p>
      <p class="popup-meta">${category}</p>
      <p class="popup-meta">${meta || '태그 정보 없음'}</p>
    </div>
  `;
}

function bboxToBounds(bbox) {
  const [south, west, north, east] = bbox;
  return L.latLngBounds([south, west], [north, east]);
}

function renderLegend() {
  legendEl.innerHTML = Object.entries(CATEGORY_META)
    .map(
      ([key, value]) => `
        <div class="legend-item">
          <span class="legend-swatch" style="background:${value.color}"></span>
          <span>${value.label}</span>
        </div>
      `
    )
    .join('');
}

function renderRegions() {
  regionList.innerHTML = REGIONS.map((region) => {
    const isActive = region.id === activeRegionId ? 'is-active' : '';
    return `
      <button class="region-btn ${isActive}" data-region="${region.id}">
        <span class="name">${region.name}</span>
        <span class="desc">${region.description}</span>
      </button>
    `;
  }).join('');

  regionList.querySelectorAll('[data-region]').forEach((button) => {
    button.addEventListener('click', () => loadRegion(button.dataset.region));
  });
}

function setStatus(message) {
  statusEl.textContent = message;
}

function setStats({ total, points, shapes }) {
  statCount.textContent = String(total);
  statPoints.textContent = String(points);
  statShapes.textContent = String(shapes);
  statUpdated.textContent = new Date().toLocaleTimeString('ko-KR', {
    hour: '2-digit',
    minute: '2-digit'
  });
}

function clearLayers() {
  markerLayer.clearLayers();
  shapeLayer.clearLayers();
}

function elementToFeature(element, region) {
  const tags = element.tags || {};
  const category = detectCategory(tags);
  const color = CATEGORY_META[category]?.color || '#7fd3ff';
  const popup = buildPopup(tags);
  const lat = element.lat ?? element.center?.lat;
  const lon = element.lon ?? element.center?.lon;

  return {
    kind: 'point',
    marker:
      lat != null && lon != null
        ? L.circleMarker([lat, lon], {
            radius: element.type === 'node' ? 6 : 7,
            color,
            weight: 2,
            fillColor: color,
            fillOpacity: 0.92
          }).bindPopup(popup)
        : null,
    category
  };
}

async function loadRegion(regionId) {
  const region = REGIONS.find((item) => item.id === regionId) || REGIONS[0];
  const requestId = ++currentRequest;
  activeRegionId = region.id;

  renderRegions();
  regionTitle.textContent = region.name;
  regionDescription.textContent = region.description;
  setStatus(`"${region.name}" 데이터를 불러오는 중...`);
  clearLayers();
  map.fitBounds(bboxToBounds(region.bbox), { padding: [24, 24] });

  try {
    const response = await fetch(`/api/overpass?region=${encodeURIComponent(region.id)}`);
    if (!response.ok) {
      throw new Error(`서버 응답 실패: ${response.status}`);
    }

    const payload = await response.json();
    if (requestId !== currentRequest) return;

    const elements = payload.data?.elements || [];
    const meta = payload.data?.meta || {};
    let points = 0;
    let shapes = 0;

    for (const element of elements) {
      const rendered = elementToFeature(element, region);
      if (!rendered) continue;

      if (rendered.kind === 'point') {
        if (rendered.marker) {
          markerLayer.addLayer(rendered.marker);
          points += 1;
        }
      }
    }

    const total = points + shapes;
    setStats({ total, points, shapes });

    setStatus(
      total > 0
        ? meta.totalElements && meta.returnedElements
          ? `${region.name}에서 OSM 요소 ${meta.totalElements}개 중 ${meta.returnedElements}개를 표시했어. 포인트 ${points}개, 선/면 ${shapes}개.`
          : `${region.name}에서 ${total}개의 OSM 요소를 시각화했어. 포인트 ${points}개, 선/면 ${shapes}개.`
        : `${region.name}에서 표시할 OSM 요소를 찾지 못했어.`
    );
  } catch (error) {
    if (requestId !== currentRequest) return;
    setStatus(`불러오기 실패: ${error instanceof Error ? error.message : String(error)}`);
    setStats({ total: 0, points: 0, shapes: 0 });
  }
}

function init() {
  renderLegend();
  renderRegions();
  loadRegion(activeRegionId);
}

init();
