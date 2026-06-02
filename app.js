import { markersData } from './markers.js?v=1.1.0';

// ==========================================================================
// SITE SECURITY CONFIGURATION
// Set to any non-empty string to lock the website with a password gate.
// If locked, users must enter this password or open via link with &pass=PASSWORD.
// ==========================================================================
const SITE_PASSWORD = "dgne"; 

// ==========================================================================
// APPLICATION STATE
// ==========================================================================
const state = {
  // Set of completed marker IDs (using m.no strings)
  completed: new Set(),
  // Array of route waypoints: { id, name, coords, type }
  route: []
};

// ==========================================================================
// MULTIPLAYER STATE
// ==========================================================================
const NEON_COLORS = [
  '#ff0055', // Neon Pink
  '#00f0ff', // Neon Cyan
  '#39ff14', // Neon Green
  '#ffb700', // Neon Orange
  '#ff00ff', // Neon Magenta
  '#9d00ff', // Neon Purple
  '#ff5e00', // Neon Coral
  '#2befb1'  // Neon Mint
];

const multiplayerState = {
  role: 'solo', // 'solo', 'host', 'guest'
  roomCode: '',
  roomId: '',
  myId: '',
  myName: '',
  myColor: '',
  pins: [], // Guest client's placed pins: { id, y, x, label }
  participants: {}, // clientId -> { id, name, color, role, pins: [] }
  client: null
};

let participantPinsLayer;

// Map configuration constants
const TILE_URL = 'https://edring.lsdl.kr/assets/maptiles/{z}/tile_{x}_{y}.jpg';

// Leaflet variables
let map;
let tileLayer;
let bounds;
let markersLayer; // Single LayerGroup for all POI markers
let routeMarkersGroup;
let routePolyline;

// DOM Elements
const elements = {
  loaderScreen: document.getElementById('loader-screen'),
  totalProgressBar: document.getElementById('total-progress-bar'),
  totalProgressVal: document.getElementById('total-progress-val'),
  graceStatVal: document.getElementById('grace-stat-val'),
  bossStatVal: document.getElementById('boss-stat-val'),
  itemStatVal: document.getElementById('item-stat-val'),
  questStatVal: document.getElementById('quest-stat-val'),
  
  optionHideCompleted: document.getElementById('option-hide-completed'),
  
  waypointList: document.getElementById('waypoint-list'),
  btnReverseRoute: document.getElementById('btn-reverse-route'),
  btnClearRoute: document.getElementById('btn-clear-route'),
  btnShareRoute: document.getElementById('btn-share-route'),
  
  notification: document.getElementById('notification'),
  notificationMsg: document.getElementById('notification-msg'),
  routeModeBadge: document.getElementById('route-mode-badge')
};

// LSDL Categories and Group Mapping Rules
const markerGroups = {
  grace: { keyword: "#축복", ids: [0, 41, 42, 43, 44, 61, 62, 63, 64] },
  location: { keyword: "#장소", ids: [] },
  dungeon: { keyword: "#던전", ids: [1, 2, 3, 4, 5, 41, 42, 43, 44, 51, 52, 53, 54, 61, 62, 63, 64] },
  npc: { keyword: "#NPC", ids: [6] },
  boss: { keyword: "#보스", ids: [9, 51, 52, 53, 54, 61, 62, 63, 64] },
  invade: { keyword: "#암령", ids: [10] },
  map: { keyword: "#지도조각", ids: [16] },
  golden: { keyword: "#성배병", ids: [17, 18, 21] },
  weapon: { keyword: "무기", ids: [12] },
  armor: { keyword: "방어구", ids: [19] },
  talisman: { keyword: "탈리스만", ids: [11] },
  ashesofwar: { keyword: "전회", ids: [13] },
  skill: { keyword: "마술", ids: [14] },
  scroll: { keyword: "마술스크롤", ids: [30] },
  skill2: { keyword: "기도", ids: [15] },
  scroll2: { keyword: "기도서", ids: [29] },
  ghost: { keyword: "영체", ids: [20] },
  stone: { keyword: "일반단석", ids: [7] },
  stone2: { keyword: "색단석", ids: [27] },
  flower: { keyword: "일반묘", ids: [31] },
  flower2: { keyword: "영혼묘", ids: [32] },
  recipe: { keyword: "제작서", ids: [28] },
  jar: { keyword: "그릇", ids: [33] },
  bell: { keyword: "방울", ids: [35] },
  ashes: { keyword: "영혼재", ids: [36] },
  drop: { keyword: "물방울 유생", ids: [37] },
  important: { keyword: "중요아이템", ids: [99] },
  etc: { keyword: "#기타", ids: [999] }
};
for (let i = 100; i < 200; i++) {
  markerGroups.location.ids.push(i);
}

// Function to classify a marker into categories
function getCategories(m) {
  const mId = parseInt(m.marker);
  const desc = m.desc || "";
  const categories = [];

  // 1. Grace
  if (markerGroups.grace.ids.includes(mId) || desc.includes(markerGroups.grace.keyword)) {
    categories.push("grace");
  }
  // 2. Boss
  if (
    markerGroups.boss.ids.includes(mId) || desc.includes(markerGroups.boss.keyword) ||
    markerGroups.invade.ids.includes(mId) || desc.includes(markerGroups.invade.keyword)
  ) {
    categories.push("boss");
  }
  // 3. Item
  const itemKeys = ["weapon", "armor", "talisman", "ashesofwar", "skill", "scroll", "skill2", "scroll2", "ghost", "stone", "stone2", "flower", "flower2", "recipe", "jar", "bell", "ashes", "drop", "important"];
  const matchesItem = itemKeys.some(k => 
    markerGroups[k].ids.includes(mId) || desc.includes(markerGroups[k].keyword)
  );
  if (matchesItem) {
    categories.push("item");
  }
  // 4. Quest / Dungeon / Location
  const questKeys = ["location", "dungeon", "npc", "map", "golden", "etc"];
  const matchesQuest = questKeys.some(k => 
    markerGroups[k].ids.includes(mId) || desc.includes(markerGroups[k].keyword)
  );
  if (matchesQuest) {
    categories.push("quest");
  }

  if (categories.length === 0) {
    categories.push("quest");
  }

  return categories;
}

// ==========================================================================
// STATE SERIALIZATION & SHARE ENGINE (UTF-8 safe Base64)
// ==========================================================================
function serializeState() {
  const data = {
    c: Array.from(state.completed),
    r: state.route.map(wp => ({
      i: wp.id,
      n: wp.name,
      c: wp.coords,
      t: wp.type
    }))
  };
  try {
    const jsonStr = JSON.stringify(data);
    const base64 = btoa(unescape(encodeURIComponent(jsonStr)));
    return base64;
  } catch (e) {
    console.error('Failed to serialize state:', e);
    return '';
  }
}

function deserializeState(base64) {
  if (!base64) return null;
  try {
    const jsonStr = decodeURIComponent(escape(atob(base64)));
    const data = JSON.parse(jsonStr);
    
    // Validate structural integrity
    if (data && Array.isArray(data.c) && Array.isArray(data.r)) {
      return {
        completed: new Set(data.c),
        route: data.r.map(item => ({
          id: item.i,
          name: item.n,
          coords: item.c,
          type: item.t
        }))
      };
    }
  } catch (e) {
    console.warn('Failed to parse URL hash state, falling back to local storage.');
  }
  return null;
}

function saveStateToStorage() {
  localStorage.setItem('elden_map_completed_lsdl', JSON.stringify(Array.from(state.completed)));
  localStorage.setItem('elden_map_route_lsdl', JSON.stringify(state.route));
}

function loadStateFromStorage() {
  try {
    const completedStr = localStorage.getItem('elden_map_completed_lsdl');
    const routeStr = localStorage.getItem('elden_map_route_lsdl');
    
    const completed = completedStr ? new Set(JSON.parse(completedStr)) : new Set();
    const route = routeStr ? JSON.parse(routeStr) : [];
    
    return { completed, route };
  } catch (e) {
    console.error('Failed to load local storage state:', e);
    return { completed: new Set(), route: [] };
  }
}

function updateUrlState() {
  const hash = serializeState();
  if (hash) {
    window.history.replaceState(null, null, `#state=${hash}`);
  } else {
    window.history.replaceState(null, null, ' ');
  }
}

// ==========================================================================
// NOTIFICATION TOAST
// ==========================================================================
let toastTimeout;
function showToast(message, isError = false) {
  clearTimeout(toastTimeout);
  elements.notificationMsg.textContent = message;
  elements.notification.className = isError ? 'toast-error' : '';
  
  if (isError) {
    elements.notification.style.borderColor = 'var(--color-danger)';
    elements.notification.querySelector('i').className = 'fa-solid fa-circle-exclamation';
    elements.notification.querySelector('i').style.color = 'var(--color-danger)';
  } else {
    elements.notification.style.borderColor = 'var(--color-gold-main)';
    elements.notification.querySelector('i').className = 'fa-solid fa-circle-check';
    elements.notification.querySelector('i').style.color = 'var(--color-success)';
  }
  
  elements.notification.classList.remove('hidden-toast');
  
  toastTimeout = setTimeout(() => {
    elements.notification.classList.add('hidden-toast');
  }, 3000);
}

// ==========================================================================
// STATISTICS CALCULATOR
// ==========================================================================
function updateStats() {
  const totalMarkersCount = markersData.length;
  const totalCompletedCount = state.completed.size;
  const percentage = totalMarkersCount > 0 ? Math.round((totalCompletedCount / totalMarkersCount) * 100) : 0;
  
  // Total progress
  elements.totalProgressBar.style.width = `${percentage}%`;
  elements.totalProgressVal.textContent = `${totalCompletedCount} / ${totalMarkersCount} (${percentage}%)`;
  
  // Category progress
  const categories = ['grace', 'boss', 'item', 'quest'];
  categories.forEach(type => {
    const catMarkers = markersData.filter(m => getCategories(m).includes(type));
    const total = catMarkers.length;
    const completed = catMarkers.filter(m => state.completed.has(m.no)).length;
    const statValElement = document.getElementById(`${type}-stat-val`);
    if (statValElement) {
      statValElement.textContent = `${completed}/${total}`;
    }
  });
}

// ==========================================================================
// MAP & MARKER RENDERING
// ==========================================================================
function createCustomMarkerIcon(markerData) {
  const mId = parseInt(markerData.marker);
  const isCompleted = state.completed.has(markerData.no);
  
  const iconUrl = `https://edring.lsdl.kr/assets/img/gmarker_${mId}.png`;
  
  let size, anchor, popupAnchor;
  if (mId === 0) {
    size = [36, 36];
    anchor = [18, 18];
    popupAnchor = [0, -18];
  } else if ((mId >= 1 && mId <= 4) || (mId >= 41 && mId <= 44) || (mId >= 51 && mId <= 54) || (mId >= 61 && mId <= 64)) {
    size = [48, 48];
    anchor = [24, 24];
    popupAnchor = [0, -24];
  } else if (mId >= 5 && mId <= 38) {
    size = [36, 36];
    anchor = [18, 18];
    popupAnchor = [0, -18];
  } else if (mId === 90 || mId === 99) {
    size = [36, 36];
    anchor = [18, 18];
    popupAnchor = [0, -18];
  } else if (mId === 100) {
    size = [70, 49];
    anchor = [35, 24];
    popupAnchor = [0, -24];
  } else if (mId === 101) {
    size = [56, 50];
    anchor = [28, 25];
    popupAnchor = [0, -25];
  } else if (mId === 102) {
    size = [50, 41];
    anchor = [25, 20];
    popupAnchor = [0, -20];
  } else if (mId === 103) {
    size = [50, 61];
    anchor = [25, 30];
    popupAnchor = [0, -30];
  } else if (mId === 104) {
    size = [37, 70];
    anchor = [18, 35];
    popupAnchor = [0, -35];
  } else if (mId === 105) {
    size = [50, 34];
    anchor = [25, 17];
    popupAnchor = [0, -17];
  } else if (mId === 106) {
    size = [50, 52];
    anchor = [25, 26];
    popupAnchor = [0, -26];
  } else if (mId === 107) {
    size = [50, 39];
    anchor = [25, 19];
    popupAnchor = [0, -19];
  } else if (mId === 108) {
    size = [50, 58];
    anchor = [25, 29];
    popupAnchor = [0, -29];
  } else if (mId === 109) {
    size = [50, 42];
    anchor = [25, 22];
    popupAnchor = [0, -22];
  } else if (mId === 110) {
    size = [50, 36];
    anchor = [25, 18];
    popupAnchor = [0, -18];
  } else if (mId === 111) {
    size = [50, 47];
    anchor = [25, 23];
    popupAnchor = [0, -23];
  } else if (mId === 112) {
    size = [132, 50];
    anchor = [61, 25];
    popupAnchor = [0, -25];
  } else if (mId === 113) {
    size = [50, 59];
    anchor = [25, 29];
    popupAnchor = [0, -29];
  } else if (mId === 114) {
    size = [50, 36];
    anchor = [25, 18];
    popupAnchor = [0, -18];
  } else if (mId === 115) {
    size = [50, 30];
    anchor = [25, 15];
    popupAnchor = [0, -15];
  } else if (mId === 116) {
    size = [50, 26];
    anchor = [25, 13];
    popupAnchor = [0, -13];
  } else if (mId === 117) {
    size = [50, 39];
    anchor = [25, 19];
    popupAnchor = [0, -19];
  } else if (mId === 118) {
    size = [50, 50];
    anchor = [25, 25];
    popupAnchor = [0, -25];
  } else if (mId === 119) {
    size = [30, 70];
    anchor = [15, 35];
    popupAnchor = [0, -35];
  } else if (mId === 120) {
    size = [75, 42];
    anchor = [37, 21];
    popupAnchor = [0, -21];
  } else if (mId === 121) {
    size = [50, 120];
    anchor = [25, 60];
    popupAnchor = [0, -60];
  } else if (mId === 122) {
    size = [50, 36];
    anchor = [25, 18];
    popupAnchor = [0, -18];
  } else if (mId === 123) {
    size = [50, 41];
    anchor = [25, 20];
    popupAnchor = [0, -20];
  } else if (mId === 124) {
    size = [50, 41];
    anchor = [25, 20];
    popupAnchor = [0, -20];
  } else if (mId === 125) {
    size = [50, 71];
    anchor = [25, 35];
    popupAnchor = [0, -35];
  } else if (mId === 126) {
    size = [50, 54];
    anchor = [25, 17];
    popupAnchor = [0, -17];
  } else if (mId === 127) {
    size = [75, 95];
    anchor = [37.5, 48];
    popupAnchor = [0, -48];
  } else if (mId === 128) {
    size = [50, 64];
    anchor = [25, 32];
    popupAnchor = [0, -32];
  } else if (mId === 129) {
    size = [50, 63];
    anchor = [25, 21];
    popupAnchor = [0, -21];
  } else if (mId === 130) {
    size = [75, 50];
    anchor = [37, 25];
    popupAnchor = [0, -25];
  } else if (mId === 131) {
    size = [75, 50];
    anchor = [37, 25];
    popupAnchor = [0, -25];
  } else if (mId === 132) {
    size = [60, 60];
    anchor = [30, 30];
    popupAnchor = [0, -30];
  } else if (mId === 133) {
    size = [60, 60];
    anchor = [30, 30];
    popupAnchor = [0, -30];
  } else if (mId === 134) {
    size = [75, 34];
    anchor = [37, 17];
    popupAnchor = [0, -17];
  } else if (mId === 135) {
    size = [60, 62];
    anchor = [30, 31];
    popupAnchor = [0, -31];
  } else if (mId === 136) {
    size = [75, 75];
    anchor = [37, 26];
    popupAnchor = [0, -26];
  } else if (mId === 999) {
    size = [34, 44];
    anchor = [17, 44];
    popupAnchor = [0, -40];
  } else {
    size = [36, 36];
    anchor = [18, 18];
    popupAnchor = [0, -18];
  }
  
  const className = `lsdl-marker marker-id-${mId} ${isCompleted ? 'marked-completed' : ''}`;
  const html = `
    <div class="marker-image-wrapper">
      <img src="${iconUrl}" style="width: ${size[0]}px; height: ${size[1]}px;" class="marker-img" />
      ${isCompleted ? '<div class="marker-x-overlay"><i class="fa-solid fa-xmark"></i></div>' : ''}
    </div>
  `;

  return L.divIcon({
    html: html,
    className: className,
    iconSize: size,
    iconAnchor: anchor,
    popupAnchor: popupAnchor
  });
}

// Render all point-of-interest markers
function isMarkerInGroup(m, groupKey) {
  const t = markerGroups[groupKey];
  if (!t) return false;
  const mId = parseInt(m.marker);
  const desc = m.desc || "";
  return t.ids.includes(mId) || desc.includes(t.keyword);
}

function renderMarkers() {
  markersLayer.clearLayers();
  
  const hideCompleted = elements.optionHideCompleted.checked;
  
  // Find which categories are checked
  const activeFilters = [];
  Object.keys(markerGroups).forEach(key => {
    const el = document.getElementById(`filter-${key}`);
    if (el && el.checked) {
      activeFilters.push(key);
    }
  });
  
  markersData.forEach(m => {
    const isCompleted = state.completed.has(m.no);
    
    if (hideCompleted && isCompleted) return;
    
    // Check if the marker matches any of the active filters
    const isVisible = activeFilters.some(key => isMarkerInGroup(m, key));
    if (!isVisible) return;
    
    const icon = createCustomMarkerIcon(m);
    const leafletMarker = L.marker([m.y, m.x], { icon: icon });
    
    const descContent = m.desc ? m.desc.replace(/(?:\r\n|\r|\n)/g, '<br>') : '설명이 없습니다.';
    
    let popupActionsHtml = '';
    if (multiplayerState.role !== 'guest') {
      popupActionsHtml = `
        <div class="popup-actions">
          <button class="btn-popup btn-popup-primary" onclick="window.app.toggleComplete('${m.no}')">
            <i class="fa-solid ${isCompleted ? 'fa-square-check' : 'fa-xmark'}"></i> 
            ${isCompleted ? '활성화 상태로 변경' : '완료 표시하기 (X)'}
          </button>
          <button class="btn-popup btn-popup-secondary" onclick="window.app.addMarkerToRoute('${m.no}')">
            <i class="fa-solid fa-route"></i> 경로에 추가
          </button>
        </div>
      `;
    }

    const popupContent = `
      <div class="popup-container">
        <div class="popup-header">
          <span class="popup-title">${m.label || '지정되지 않은 마커'}</span>
        </div>
        <div class="popup-body">
          ${descContent}
          <p style="margin-top: 8px; font-size: 0.65rem; color: var(--color-gold-dim)">좌표: X:${Math.round(m.x)}, Y:${Math.round(m.y)}</p>
        </div>
        ${popupActionsHtml}
      </div>
    `;
    
    leafletMarker.bindPopup(popupContent);
    leafletMarker.on('mouseover', function() {
      this.openPopup();
    });
    leafletMarker.addTo(markersLayer);
  });
}

// ==========================================================================
// ROUTE PLANNING LOGIC
// ==========================================================================

// Add a designated marker to the route path
function addMarkerToRoute(markerId) {
  if (multiplayerState.role === 'guest') {
    showToast("참가자는 경로 수정 권한이 없습니다.", true);
    return;
  }
  const marker = markersData.find(m => m.no === markerId);
  if (!marker) return;
  
  const lastWaypoint = state.route[state.route.length - 1];
  if (lastWaypoint && lastWaypoint.id === marker.no) {
    showToast("이 위치는 이미 선택된 경로의 마지막 단계입니다.", true);
    return;
  }
  
  const mCats = getCategories(marker);
  const primaryCat = mCats[0] || 'quest';
  
  state.route.push({
    id: marker.no,
    name: marker.label || '마커',
    coords: [marker.y, marker.x],
    type: primaryCat
  });
  
  showToast(`경로에 "${marker.label || '마커'}"이(가) 추가되었습니다.`);
  map.closePopup();
  updateRoute();
}

// Add arbitrary custom click coordinate to the route path
function addCustomCoordToRoute(latlng) {
  if (multiplayerState.role === 'guest') {
    showToast("참가자는 경로 수정 권한이 없습니다.", true);
    return;
  }
  const coords = [latlng.lat, latlng.lng];
  const customId = `custom_${Date.now()}`;
  
  state.route.push({
    id: customId,
    name: `웨이포인트 (${Math.round(latlng.lng)}, ${Math.round(latlng.lat)})`,
    coords: coords,
    type: 'custom'
  });
  
  showToast("경로에 사용자 지정 웨이포인트를 추가했습니다.");
  map.closePopup();
  updateRoute();
}

// Remove waypoint by its specific sequence index
function removeRouteWaypoint(index) {
  if (multiplayerState.role === 'guest') {
    showToast("참가자는 경로 수정 권한이 없습니다.", true);
    return;
  }
  const removed = state.route.splice(index, 1);
  if (removed.length > 0) {
    showToast(`경로에서 "${removed[0].name}"을(를) 삭제했습니다.`);
  }
  updateRoute();
}

// Reverse the route direction
function reverseRoute() {
  if (multiplayerState.role === 'guest') {
    showToast("참가자는 경로 수정 권한이 없습니다.", true);
    return;
  }
  if (state.route.length < 2) {
    showToast("경로 순서를 뒤집으려면 최소 2개 이상의 웨이포인트가 필요합니다.", true);
    return;
  }
  state.route.reverse();
  showToast("경로 이동 순서가 역순으로 정렬되었습니다.");
  updateRoute();
}

// Clear all routing configurations
function clearRoute() {
  if (multiplayerState.role === 'guest') {
    showToast("참가자는 경로 수정 권한이 없습니다.", true);
    return;
  }
  if (state.route.length === 0) return;
  state.route = [];
  showToast("계획된 경로가 초기화되었습니다.");
  updateRoute();
}

// Refresh route visualizer components (pins, list, polylines)
function updateRoute() {
  saveStateToStorage();
  updateUrlState();
  
  if (multiplayerState.role === 'host') {
    broadcastState();
  }
  
  routeMarkersGroup.clearLayers();
  if (routePolyline) {
    map.removeLayer(routePolyline);
    routePolyline = null;
  }
  
  elements.waypointList.innerHTML = '';
  
  if (state.route.length === 0) {
    elements.waypointList.innerHTML = '<li class="empty-list-msg">추가된 경로가 없습니다.</li>';
    elements.routeModeBadge.style.display = 'none';
    return;
  }
  
  elements.routeModeBadge.style.display = 'flex';
  const totalWaypoints = state.route.length;
  
  state.route.forEach((wp, idx) => {
    // 1. Sidebar HTML Element Generation
    const li = document.createElement('li');
    li.className = 'waypoint-item';
    
    let badgeHtml = '';
    if (totalWaypoints === 1) {
      badgeHtml = `<span class="waypoint-badge single-pin"><i class="fa-solid fa-location-dot"></i></span>`;
    } else {
      badgeHtml = `<span class="waypoint-badge">${idx + 1}</span>`;
    }
    
    let typeName = wp.type === 'grace' ? '축복' : wp.type === 'boss' ? '보스' : wp.type === 'item' ? '아이템' : wp.type === 'quest' ? '퀘스트' : '사용자';
    li.innerHTML = `
      ${badgeHtml}
      <div class="waypoint-details">
        <span class="waypoint-name">${wp.name}</span>
        <span class="waypoint-type">${typeName}</span>
      </div>
      <button class="btn-remove-waypoint" onclick="window.app.removeRouteWaypoint(${idx})" title="해당 단계 삭제">
        <i class="fa-solid fa-xmark"></i>
      </button>
    `;
    elements.waypointList.appendChild(li);
    
    // 2. Leaflet Map Pin Overlay Rendering
    let pinHtml = '';
    if (totalWaypoints === 1) {
      pinHtml = `<div class="custom-route-pin"><div class="route-pin-badge destination-only"><i class="fa-solid fa-location-dot"></i></div></div>`;
    } else {
      pinHtml = `<div class="custom-route-pin"><div class="route-pin-badge">${idx + 1}</div></div>`;
    }
    
    const pinIcon = L.divIcon({
      html: pinHtml,
      className: '',
      iconSize: [24, 24],
      iconAnchor: [12, 12]
    });
    
    const mapPin = L.marker(wp.coords, { icon: pinIcon, zIndexOffset: 2000 });
    
    let deleteBtnHtml = '';
    if (multiplayerState.role !== 'guest') {
      deleteBtnHtml = `
        <button class="btn-popup btn-popup-danger" style="margin: 0 auto;" onclick="window.app.removeRouteWaypoint(${idx})">
          <i class="fa-solid fa-trash-can"></i> 경로에서 삭제
        </button>
      `;
    }
    
    mapPin.bindPopup(`
      <div class="popup-container" style="min-width: 140px; text-align: center;">
        <p style="font-weight:700; color:var(--color-gold-bright); margin-bottom:8px;">${wp.name}</p>
        <p style="font-size:0.7rem; color:var(--color-text-secondary); margin-bottom:10px;">경로 단계: ${totalWaypoints === 1 ? '목적지' : (idx + 1) + '번째 단계'}</p>
        ${deleteBtnHtml}
      </div>
    `);
    mapPin.on('mouseover', function() {
      this.openPopup();
    });
    mapPin.addTo(routeMarkersGroup);
  });
  
  // 3. Draw Connecting Polyline
  if (totalWaypoints > 1) {
    const latlngs = state.route.map(wp => wp.coords);
    routePolyline = L.polyline(latlngs, {
      color: 'var(--color-route)',
      weight: 5,
      opacity: 0.9,
      className: 'route-polyline'
    }).addTo(map);
  }
}

// ==========================================================================
// INTERACTIVE GLOBAL ACTION HANDLERS (Exported to window)
// ==========================================================================

function toggleComplete(markerId) {
  if (multiplayerState.role === 'guest') {
    showToast("참가자는 완료 표시 권한이 없습니다.", true);
    return;
  }
  if (state.completed.has(markerId)) {
    state.completed.delete(markerId);
    showToast("목표가 다시 활성화(미완료)되었습니다.");
  } else {
    state.completed.add(markerId);
    showToast("목표를 완료(X) 상태로 등록했습니다.");
  }
  
  saveStateToStorage();
  updateUrlState();
  updateStats();
  renderMarkers();
  map.closePopup();
  
  if (multiplayerState.role === 'host') {
    broadcastState();
  }
}

function copyShareLink() {
  try {
    const url = new URL(window.location.href);
    const serialized = serializeState();
    if (serialized) {
      url.hash = `state=${serialized}`;
    } else {
      url.hash = '';
    }
    
    navigator.clipboard.writeText(url.href).then(() => {
      showToast("현재 지도 상태가 포함된 공유 링크가 클립보드에 복사되었습니다!");
    }).catch(err => {
      console.error('Clipboard write failed:', err);
      showToast("클립보드 복사에 실패했습니다. 브라우저 주소창의 URL을 복사해 주세요.", true);
    });
  } catch (e) {
    showToast("공유 링크 생성 중 오류가 발생했습니다.", true);
  }
}

function moveToMarker(no) {
  const m = markersData.find(marker => marker.no === no);
  if (m) {
    map.setView([m.y, m.x], 6);
    // Find the leaflet marker layer and open its popup
    markersLayer.eachLayer(layer => {
      const latlng = layer.getLatLng();
      if (Math.abs(latlng.lat - m.y) < 0.0001 && Math.abs(latlng.lng - m.x) < 0.0001) {
        layer.openPopup();
      }
    });
  } else {
    console.warn(`Marker with no ${no} not found.`);
  }
}

// ==========================================================================
// MULTIPLAYER NETWORKING & STATE SYNCHRONIZATION
// ==========================================================================

const MQTT_BROKER = 'wss://broker.emqx.io:8084/mqtt';

async function getRoomHash(code) {
  try {
    const msgBuffer = new TextEncoder().encode("eldenring_" + code);
    const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  } catch (e) {
    let hash = 0;
    const str = "eldenring_" + code;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    return 'fallback_' + Math.abs(hash).toString(16);
  }
}

function initMqtt(roomCode) {
  if (multiplayerState.client) {
    try { multiplayerState.client.end(); } catch(e) {}
  }
  
  showToast("네트워크에 연결하는 중...");
  
  const clientOptions = {
    clientId: 'elden_client_' + Math.random().toString(16).substring(2, 10),
    clean: true,
    connectTimeout: 5000
  };
  
  multiplayerState.myId = clientOptions.clientId;
  multiplayerState.roomCode = roomCode;
  
  const client = mqtt.connect(MQTT_BROKER, clientOptions);
  multiplayerState.client = client;
  
  client.on('connect', () => {
    console.log('Connected to MQTT broker.');
    
    getRoomHash(roomCode).then(topicId => {
      multiplayerState.roomId = topicId;
      const topic = `eldenring_map_sync_${topicId}`;
      client.subscribe(topic, (err) => {
        if (!err) {
          console.log(`Subscribed to topic: ${topic}`);
          showToast("방에 성공적으로 연결되었습니다.");
          
          document.getElementById('mp-setup-container').style.display = 'none';
          document.getElementById('mp-connected-container').style.display = 'block';
          document.getElementById('floating-profile-container').style.display = 'flex';
          
          document.getElementById('display-room-code').textContent = roomCode;
          
          const statusText = document.getElementById('mp-status-text');
          const indicator = document.getElementById('mp-status-indicator');
          if (statusText) {
            statusText.textContent = `방 연결됨 (${multiplayerState.role === 'host' ? 'Host' : 'Guest'})`;
          }
          if (indicator) {
            indicator.className = 'status-indicator online';
          }
          
          updateUIForRole(multiplayerState.role);
          showProfileModal();
        } else {
          showToast("방 채널 구독에 실패했습니다.", true);
          disconnectMqtt();
        }
      });
    });
  });
  
  client.on('message', (topic, message) => {
    try {
      const packet = JSON.parse(message.toString());
      handleNetworkPacket(packet);
    } catch (e) {
      console.warn('Received invalid packet:', e);
    }
  });
  
  client.on('error', (err) => {
    console.error('MQTT error:', err);
    showToast("네트워크 연결 오류가 발생했습니다.", true);
  });
  
  client.on('close', () => {
    console.log('MQTT connection closed.');
    const indicator = document.getElementById('mp-status-indicator');
    if (indicator) {
      indicator.className = 'status-indicator offline';
    }
  });
}

function handleNetworkPacket(packet) {
  if (!packet || packet.clientId === multiplayerState.myId) return;
  
  switch (packet.type) {
    case 'join_request':
      if (multiplayerState.role === 'host') {
        broadcastState();
        broadcastParticipantUpdate();
      }
      break;
      
    case 'state_sync':
      if (multiplayerState.role === 'guest') {
        const completedArr = packet.completed || [];
        const routeArr = packet.route || [];
        const activeFilters = packet.activeFilters || [];
        
        state.completed = new Set(completedArr);
        state.route = routeArr.map(item => ({
          id: item.i,
          name: item.n,
          coords: item.c,
          type: item.t
        }));
        
        Object.keys(markerGroups).forEach(key => {
          const cb = document.getElementById(`filter-${key}`);
          if (cb) {
            cb.checked = activeFilters.includes(key);
          }
        });
        
        const hideCompletedCheckbox = document.getElementById('option-hide-completed');
        if (hideCompletedCheckbox) {
          hideCompletedCheckbox.checked = !!packet.hideCompleted;
        }
        
        updateStats();
        renderMarkers();
        updateRoute();
      }
      break;
      
    case 'participant_update':
      multiplayerState.participants[packet.clientId] = {
        id: packet.clientId,
        name: packet.name,
        color: packet.color,
        role: packet.role,
        pins: packet.pins || []
      };
      updateParticipantsList();
      renderParticipantPins();
      break;
      
    case 'leave':
      delete multiplayerState.participants[packet.clientId];
      updateParticipantsList();
      renderParticipantPins();
      break;
  }
}

function publishPacket(packet) {
  if (multiplayerState.client && multiplayerState.client.connected && multiplayerState.roomId) {
    packet.clientId = multiplayerState.myId;
    const topic = `eldenring_map_sync_${multiplayerState.roomId}`;
    multiplayerState.client.publish(topic, JSON.stringify(packet));
  }
}

function broadcastState() {
  if (multiplayerState.role !== 'host') return;
  
  const activeFilters = [];
  Object.keys(markerGroups).forEach(key => {
    const el = document.getElementById(`filter-${key}`);
    if (el && el.checked) {
      activeFilters.push(key);
    }
  });
  
  const hideCompleted = document.getElementById('option-hide-completed')?.checked || false;
  
  const packet = {
    type: 'state_sync',
    completed: Array.from(state.completed),
    route: state.route.map(wp => ({
      i: wp.id,
      n: wp.name,
      c: wp.coords,
      t: wp.type
    })),
    activeFilters: activeFilters,
    hideCompleted: hideCompleted
  };
  
  publishPacket(packet);
}

function broadcastParticipantUpdate() {
  if (multiplayerState.role === 'solo') return;
  
  const packet = {
    type: 'participant_update',
    name: multiplayerState.myName,
    color: multiplayerState.myColor,
    role: multiplayerState.role,
    pins: multiplayerState.pins
  };
  
  publishPacket(packet);
}

function broadcastLeave() {
  if (multiplayerState.role === 'solo') return;
  
  const packet = {
    type: 'leave'
  };
  
  publishPacket(packet);
}

function disconnectMqtt() {
  broadcastLeave();
  
  if (multiplayerState.client) {
    try {
      multiplayerState.client.end();
    } catch (e) {}
    multiplayerState.client = null;
  }
  
  multiplayerState.role = 'solo';
  multiplayerState.roomCode = '';
  multiplayerState.roomId = '';
  multiplayerState.participants = {};
  multiplayerState.pins = [];
  
  document.getElementById('mp-setup-container').style.display = 'block';
  document.getElementById('mp-connected-container').style.display = 'none';
  document.getElementById('floating-profile-container').style.display = 'none';
  document.getElementById('profile-popover').style.display = 'none';
  
  participantPinsLayer.clearLayers();
  
  updateUIForRole('solo');
  renderMarkers();
  updateRoute();
  
  if (window.location.hash.includes('room=')) {
    window.history.replaceState(null, null, ' ');
  }
  
  showToast("멀티플레이어 연결이 종료되었습니다.");
}

function showProfileModal() {
  const modal = document.getElementById('profile-modal');
  const nameInput = document.getElementById('profile-name-input');
  
  if (!multiplayerState.myName) {
    multiplayerState.myName = '빛바랜 자 #' + Math.floor(1000 + Math.random() * 9000);
  }
  if (!multiplayerState.myColor) {
    multiplayerState.myColor = NEON_COLORS[Math.floor(Math.random() * NEON_COLORS.length)];
  }
  
  nameInput.value = multiplayerState.myName;
  
  const swatches = document.querySelectorAll('#color-palette-container .color-swatch');
  swatches.forEach(swatch => {
    const col = swatch.getAttribute('data-color');
    if (col.toLowerCase() === multiplayerState.myColor.toLowerCase()) {
      swatch.classList.add('active');
    } else {
      swatch.classList.remove('active');
    }
  });
  
  modal.style.display = 'flex';
}

function updateUIForRole(role) {
  const isGuest = (role === 'guest');
  
  const filterCheckboxes = document.querySelectorAll('input[type="checkbox"][id^="filter-"]');
  filterCheckboxes.forEach(cb => {
    if (isGuest) {
      cb.disabled = true;
      cb.parentElement.classList.add('disabled-control');
    } else {
      cb.disabled = false;
      cb.parentElement.classList.remove('disabled-control');
    }
  });
  
  const hideCompletedCheckbox = document.getElementById('option-hide-completed');
  if (hideCompletedCheckbox) {
    if (isGuest) {
      hideCompletedCheckbox.disabled = true;
      hideCompletedCheckbox.parentElement.classList.add('disabled-control');
    } else {
      hideCompletedCheckbox.disabled = false;
      hideCompletedCheckbox.parentElement.classList.remove('disabled-control');
    }
  }
  
  const routeControls = [
    elements.btnReverseRoute,
    elements.btnClearRoute,
    elements.btnShareRoute
  ];
  routeControls.forEach(btn => {
    if (btn) {
      if (isGuest) {
        btn.disabled = true;
        btn.classList.add('disabled-control');
      } else {
        btn.disabled = false;
        btn.classList.remove('disabled-control');
      }
    }
  });

  const removeWpButtons = document.querySelectorAll('.btn-remove-waypoint');
  removeWpButtons.forEach(btn => {
    if (isGuest) {
      btn.style.display = 'none';
    } else {
      btn.style.display = 'block';
    }
  });
}

function updateParticipantsList() {
  const ul = document.getElementById('participants-ul');
  const countSpan = document.getElementById('participant-count');
  if (!ul) return;
  
  ul.innerHTML = '';
  
  const myLi = document.createElement('li');
  myLi.className = 'participant-item';
  myLi.innerHTML = `
    <span class="participant-dot" style="background-color: ${multiplayerState.myColor}; box-shadow: 0 0 6px ${multiplayerState.myColor};"></span>
    <span class="participant-name-text" style="font-weight: bold;">${multiplayerState.myName} (나)</span>
    <span class="participant-role-tag">${multiplayerState.role === 'host' ? 'Host' : 'Guest'}</span>
  `;
  ul.appendChild(myLi);
  
  const others = Object.values(multiplayerState.participants);
  others.forEach(p => {
    const li = document.createElement('li');
    li.className = 'participant-item';
    li.innerHTML = `
      <span class="participant-dot" style="background-color: ${p.color}; box-shadow: 0 0 6px ${p.color};"></span>
      <span class="participant-name-text">${p.name}</span>
      <span class="participant-role-tag" style="${p.role === 'host' ? '' : 'background: rgba(255,255,255,0.08); color: var(--color-text-secondary);'}">${p.role === 'host' ? 'Host' : 'Guest'}</span>
    `;
    ul.appendChild(li);
  });
  
  if (countSpan) {
    countSpan.textContent = 1 + others.length;
  }
}

function updateProfileWidgetDisplay() {
  const btn = document.getElementById('floating-profile-btn');
  const text = document.getElementById('profile-btn-name');
  if (btn && text) {
    text.textContent = multiplayerState.myName;
    btn.style.borderColor = multiplayerState.myColor;
    btn.style.color = multiplayerState.myColor;
  }
}

function updatePopoverColorPaletteActiveSwatch() {
  const swatches = document.querySelectorAll('#popover-color-palette .color-swatch');
  swatches.forEach(swatch => {
    const col = swatch.getAttribute('data-color');
    if (col.toLowerCase() === multiplayerState.myColor.toLowerCase()) {
      swatch.classList.add('active');
    } else {
      swatch.classList.remove('active');
    }
  });
}

function addParticipantPin(y, x, label) {
  const pinId = `pin_${Date.now()}`;
  multiplayerState.pins.push({ id: pinId, y, x, label });
  renderParticipantPins();
  broadcastParticipantUpdate();
}

function deleteParticipantPin(pinId) {
  multiplayerState.pins = multiplayerState.pins.filter(pin => pin.id !== pinId);
  renderParticipantPins();
  broadcastParticipantUpdate();
  map.closePopup();
}

function renderParticipantPins() {
  participantPinsLayer.clearLayers();
  
  if (multiplayerState.role === 'guest') {
    multiplayerState.pins.forEach(pin => {
      createParticipantMarker(pin.id, pin.y, pin.x, pin.label, multiplayerState.myId, multiplayerState.myName, multiplayerState.myColor);
    });
  }
  
  Object.values(multiplayerState.participants).forEach(p => {
    if (p.pins && Array.isArray(p.pins)) {
      p.pins.forEach(pin => {
        createParticipantMarker(pin.id, pin.y, pin.x, pin.label, p.id, p.name, p.color);
      });
    }
  });
}

function createParticipantMarker(pinId, y, x, label, clientId, name, color) {
  const isMine = (clientId === multiplayerState.myId);
  const pinHtml = `
    <div class="participant-map-pin" style="color: ${color};">
      <div class="participant-pin-inner"><i class="fa-solid fa-location-dot"></i></div>
      <div class="participant-pin-label" style="border-color: ${color};">${label}</div>
    </div>
  `;
  
  const icon = L.divIcon({
    html: pinHtml,
    className: 'participant-marker-icon',
    iconSize: [24, 24],
    iconAnchor: [12, 24],
    popupAnchor: [0, -24]
  });
  
  const marker = L.marker([y, x], { icon: icon });
  
  let deleteBtnHtml = '';
  if (isMine) {
    deleteBtnHtml = `
      <button class="btn-popup btn-popup-danger" style="margin: 6px auto 0; display: block;" onclick="window.app.deleteParticipantPin('${pinId}')">
        <i class="fa-solid fa-trash-can"></i> 핀 삭제하기
      </button>
    `;
  }
  
  marker.bindPopup(`
    <div class="popup-container" style="min-width: 140px; text-align: center;">
      <p style="font-weight:700; color:${color}; margin-bottom:4px;">${label}</p>
      <p style="font-size:0.7rem; color:var(--color-text-secondary); margin-bottom:4px;">작성자: ${name}</p>
      <p style="font-size:0.6rem; color:var(--color-text-muted);">좌표: X:${Math.round(x)}, Y:${Math.round(y)}</p>
      ${deleteBtnHtml}
    </div>
  `);
  
  marker.on('mouseover', function() {
    this.openPopup();
  });
  
  marker.addTo(participantPinsLayer);
}

function copyRoomLink() {
  if (!multiplayerState.roomCode) return;
  try {
    let base = window.location.href.split('#')[0];
    
    let configBase = localStorage.getItem('elden_map_mp_base_url');
    if (configBase) {
      configBase = configBase.trim();
      // Auto-convert github.com repo URLs to github.io Pages URLs
      const githubRepoRegex = /^https?:\/\/(?:www\.)?github\.com\/([a-zA-Z0-9-_]+)\/([a-zA-Z0-9-_.]+)(?:\.git)?\/?$/i;
      const match = configBase.match(githubRepoRegex);
      if (match) {
        const username = match[1];
        let repo = match[2];
        if (repo.endsWith('.git')) {
          repo = repo.slice(0, -4);
        }
        configBase = `https://${username}.github.io/${repo}`;
      }
      
      if (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost' || window.location.protocol === 'file:') {
        base = configBase;
        if (!base.endsWith('/')) {
          base += '/';
        }
        if (!base.includes('index.html')) {
          base += 'index.html';
        }
      }
    }
    
    const url = new URL(base);
    
    let hashStr = `room=${encodeURIComponent(multiplayerState.roomCode)}`;
    if (SITE_PASSWORD) {
      hashStr += `&pass=${encodeURIComponent(SITE_PASSWORD)}`;
    }
    url.hash = hashStr;
    
    navigator.clipboard.writeText(url.href).then(() => {
      showToast("다이렉트 방 연결 링크가 클립보드에 복사되었습니다!");
    }).catch(err => {
      console.error('Failed to copy room link:', err);
      showToast("링크 복사에 실패했습니다. 수동으로 복사해 주세요.", true);
    });
  } catch (e) {
    showToast("링크 복사 중 오류가 발생했습니다.", true);
  }
}

let isCodeVisible = false;
function toggleCodeVisibility() {
  const codeSpan = document.getElementById('display-room-code');
  const btn = document.getElementById('btn-toggle-code-visibility');
  if (!codeSpan || !btn) return;
  
  isCodeVisible = !isCodeVisible;
  if (isCodeVisible) {
    codeSpan.textContent = multiplayerState.roomCode;
    btn.innerHTML = '<i class="fa-solid fa-eye-slash"></i>';
  } else {
    codeSpan.textContent = '******';
    btn.innerHTML = '<i class="fa-solid fa-eye"></i>';
  }
}

window.app = {
  toggleComplete,
  addMarkerToRoute,
  removeRouteWaypoint,
  moveToMarker,
  deleteParticipantPin
};

function checkSiteAccess(callback) {
  if (!SITE_PASSWORD) {
    callback();
    return;
  }
  
  const hash = window.location.hash;
  const passMatch = hash.match(/[#&]pass=([^&]*)/);
  const urlPass = passMatch ? decodeURIComponent(passMatch[1]) : null;
  
  if (urlPass === SITE_PASSWORD) {
    localStorage.setItem('elden_map_site_unlocked_value', SITE_PASSWORD);
    let newHash = hash.replace(/([#&])pass=[^&]*/g, '').replace(/^#&/, '#');
    if (newHash === '#' || newHash === '') {
      window.history.replaceState(null, null, ' ');
    } else {
      window.history.replaceState(null, null, newHash);
    }
    callback();
    return;
  }
  
  if (localStorage.getItem('elden_map_site_unlocked_value') === SITE_PASSWORD) {
    callback();
    return;
  }
  
  const lockScreen = document.getElementById('site-lock-screen');
  const unlockBtn = document.getElementById('btn-unlock-site');
  const passInput = document.getElementById('site-password-input');
  const loaderScreen = document.getElementById('loader-screen');
  
  if (lockScreen && unlockBtn && passInput) {
    if (loaderScreen) {
      loaderScreen.style.display = 'none';
    }
    lockScreen.style.display = 'flex';
    passInput.focus();
    
    const tryUnlock = () => {
      const val = passInput.value.trim();
      if (val === SITE_PASSWORD) {
        localStorage.setItem('elden_map_site_unlocked_value', SITE_PASSWORD);
        lockScreen.style.display = 'none';
        if (loaderScreen) {
          loaderScreen.style.display = 'flex';
        }
        callback();
      } else {
        showToast("비밀번호가 올바르지 않습니다.", true);
        passInput.value = '';
        passInput.focus();
      }
    };
    
    unlockBtn.onclick = tryUnlock;
    passInput.onkeydown = (e) => {
      if (e.key === 'Enter') tryUnlock();
    };
  } else {
    callback();
  }
}

// ==========================================================================
// APPLICATION INITIALIZATION
// ==========================================================================
function initApp() {
  checkSiteAccess(() => {
    // 1. Setup Leaflet Simple CRS Map
  map = L.map('map', {
    crs: L.CRS.Simple,
    minZoom: 2,
    maxZoom: 6,
    zoomControl: false,
    doubleClickZoom: false
  });
  
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  
  // Calculate bounds at zoom level 6 (16500x16500 grid)
  bounds = new L.LatLngBounds(
    map.unproject([0, 16500], 6),
    map.unproject([16500, 0], 6)
  );
  
  // Add live LSDL tile layer
  tileLayer = L.tileLayer(TILE_URL, {
    attribution: '©2022-2026 LSDL Map | Route Planner by Antigravity',
    minNativeZoom: 0,
    maxNativeZoom: 5,
    noWrap: true,
    bounds: bounds,
    tap: false
  }).addTo(map);
  
  map.setMaxBounds(bounds);
  map.setView([-193, 99], 5);
  
  // Hide loading screen when tiles are loaded
  tileLayer.on('load', () => {
    elements.loaderScreen.classList.add('fade-out');
  });
  
  tileLayer.on('error', () => {
    showToast("지도를 불러오는 데 실패했습니다. 네트워크 연결을 확인하세요.", true);
    elements.loaderScreen.classList.add('fade-out');
  });

  // Safety Timeout: Force hide loader after 3 seconds
  setTimeout(() => {
    const loader = elements.loaderScreen;
    if (loader && !loader.classList.contains('fade-out')) {
      console.warn("Map load timeout. Forcing loader removal.");
      loader.classList.add('fade-out');
    }
  }, 3000);
  
  // Initialize layers groups
  markersLayer = L.layerGroup().addTo(map);
  routeMarkersGroup = L.layerGroup().addTo(map);
  participantPinsLayer = L.layerGroup().addTo(map);
  
  // 2. Load Initial Map State (URL Hash -> LocalStorage)
  const roomMatch = window.location.hash.match(/room=([^&]*)/);
  const hashMatch = window.location.hash.match(/state=([^&]*)/);
  const hashState = hashMatch ? deserializeState(hashMatch[1]) : null;
  const storageState = loadStateFromStorage();
  
  if (roomMatch) {
    const roomCode = decodeURIComponent(roomMatch[1]);
    state.completed = new Set();
    state.route = [];
    multiplayerState.role = 'guest';
    initMqtt(roomCode);
  } else if (hashState) {
    state.completed = hashState.completed;
    state.route = hashState.route;
    showToast("공유된 링크로부터 지도 상태를 복원했습니다!");
  } else {
    state.completed = storageState.completed;
    state.route = storageState.route;
  }
  
  // 3. Initial Renders
  updateStats();
  renderMarkers();
  updateRoute();
  
  // ==========================================================================
  // EVENT LISTENERS
  // ==========================================================================
  
  // Filtering Event listeners (bound dynamically to all sub-filters)
  const filterCheckboxes = document.querySelectorAll('input[type="checkbox"][id^="filter-"]');
  filterCheckboxes.forEach(cb => {
    cb.addEventListener('change', () => {
      renderMarkers();
      if (multiplayerState.role === 'host') {
        broadcastState();
      }
    });
  });
  
  elements.optionHideCompleted.addEventListener('change', () => {
    renderMarkers();
    if (multiplayerState.role === 'host') {
      broadcastState();
    }
  });

  // ==========================================================================
  // MULTIPLAYER EVENT LISTENERS
  // ==========================================================================
  const btnCreateRoom = document.getElementById('btn-create-room');
  const btnJoinRoom = document.getElementById('btn-join-room');
  const btnLeaveRoom = document.getElementById('btn-leave-room');
  const btnCopyRoomLink = document.getElementById('btn-copy-room-link');
  const btnToggleCodeVisibility = document.getElementById('btn-toggle-code-visibility');
  const btnSaveProfile = document.getElementById('btn-save-profile');
  const btnUpdateName = document.getElementById('btn-update-name');
  const baseUrlInput = document.getElementById('mp-base-url');
  
  if (baseUrlInput) {
    const savedBaseUrl = localStorage.getItem('elden_map_mp_base_url') || '';
    baseUrlInput.value = savedBaseUrl;
    
    const autoCorrectUrl = (val) => {
      let url = val.trim();
      const githubRepoRegex = /^https?:\/\/(?:www\.)?github\.com\/([a-zA-Z0-9-_]+)\/([a-zA-Z0-9-_.]+)(?:\.git)?\/?$/i;
      const match = url.match(githubRepoRegex);
      if (match) {
        const username = match[1];
        let repo = match[2];
        if (repo.endsWith('.git')) {
          repo = repo.slice(0, -4);
        }
        url = `https://${username}.github.io/${repo}`;
      }
      return url;
    };

    baseUrlInput.addEventListener('change', () => {
      const corrected = autoCorrectUrl(baseUrlInput.value);
      baseUrlInput.value = corrected;
      localStorage.setItem('elden_map_mp_base_url', corrected);
    });
  }
  
  if (btnCreateRoom) {
    btnCreateRoom.addEventListener('click', () => {
      const code = document.getElementById('mp-password').value.trim();
      if (!code) {
        showToast("방 비밀번호(암호)를 입력하세요.", true);
        return;
      }
      multiplayerState.role = 'host';
      multiplayerState.roomCode = code;
      initMqtt(code);
    });
  }
  
  if (btnJoinRoom) {
    btnJoinRoom.addEventListener('click', () => {
      const code = document.getElementById('mp-password').value.trim();
      if (!code) {
        showToast("방 비밀번호(암호)를 입력하세요.", true);
        return;
      }
      multiplayerState.role = 'guest';
      multiplayerState.roomCode = code;
      initMqtt(code);
    });
  }
  
  if (btnLeaveRoom) {
    btnLeaveRoom.addEventListener('click', disconnectMqtt);
  }
  
  if (btnCopyRoomLink) {
    btnCopyRoomLink.addEventListener('click', copyRoomLink);
  }
  
  if (btnToggleCodeVisibility) {
    btnToggleCodeVisibility.addEventListener('click', toggleCodeVisibility);
  }
  
  if (btnSaveProfile) {
    btnSaveProfile.addEventListener('click', () => {
      const nameInput = document.getElementById('profile-name-input');
      const name = nameInput ? nameInput.value.trim() : '';
      if (!name) {
        showToast("이름을 입력하세요.", true);
        return;
      }
      multiplayerState.myName = name;
      document.getElementById('profile-modal').style.display = 'none';
      
      updateProfileWidgetDisplay();
      
      // Notify network
      broadcastParticipantUpdate();
      
      // If guest, request state sync from host
      if (multiplayerState.role === 'guest') {
        publishPacket({ type: 'join_request' });
      } else if (multiplayerState.role === 'host') {
        broadcastState(); // Host broadcasts state immediately
      }
    });
  }
  
  if (btnUpdateName) {
    btnUpdateName.addEventListener('click', () => {
      const nameInput = document.getElementById('popover-name-input');
      const name = nameInput ? nameInput.value.trim() : '';
      if (!name) {
        showToast("이름을 입력하세요.", true);
        return;
      }
      multiplayerState.myName = name;
      updateProfileWidgetDisplay();
      broadcastParticipantUpdate();
      updateParticipantsList();
      showToast("이름이 변경되었습니다.");
    });
  }

  // Color selection in Modal
  const modalPalette = document.getElementById('color-palette-container');
  if (modalPalette) {
    modalPalette.addEventListener('click', (e) => {
      const swatch = e.target.closest('.color-swatch');
      if (!swatch) return;
      
      modalPalette.querySelectorAll('.color-swatch').forEach(s => s.classList.remove('active'));
      swatch.classList.add('active');
      multiplayerState.myColor = swatch.getAttribute('data-color');
    });
  }

  // Color selection in Popover
  const popoverPalette = document.getElementById('popover-color-palette');
  if (popoverPalette) {
    popoverPalette.addEventListener('click', (e) => {
      const swatch = e.target.closest('.color-swatch');
      if (!swatch) return;
      
      multiplayerState.myColor = swatch.getAttribute('data-color');
      updatePopoverColorPaletteActiveSwatch();
      updateProfileWidgetDisplay();
      
      broadcastParticipantUpdate();
      renderParticipantPins();
    });
  }

  // Toggle popover menu
  const profileBtn = document.getElementById('floating-profile-btn');
  const popover = document.getElementById('profile-popover');
  if (profileBtn && popover) {
    profileBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isVisible = popover.style.display === 'block';
      popover.style.display = isVisible ? 'none' : 'block';
      
      if (!isVisible) {
        document.getElementById('popover-name-input').value = multiplayerState.myName;
        updatePopoverColorPaletteActiveSwatch();
      }
    });
    
    document.addEventListener('click', (e) => {
      if (popover.style.display === 'block' && !popover.contains(e.target) && e.target !== profileBtn) {
        popover.style.display = 'none';
      }
    });
  }
  
  // Toggle Collapsible detailed sub-filters container
  const btnToggleSub = document.getElementById('btn-toggle-subfilters');
  const subContainer = document.getElementById('subfilters-container');
  if (btnToggleSub && subContainer) {
    btnToggleSub.addEventListener('click', () => {
      const isExpanded = subContainer.classList.toggle('expanded');
      btnToggleSub.querySelector('span').textContent = isExpanded ? '상세 필터 접기' : '상세 필터 펼치기';
      btnToggleSub.querySelector('i').className = isExpanded ? 'fa-solid fa-chevron-up' : 'fa-solid fa-chevron-down';
    });
  }
  
  // Toggle sidebar sections (collapsible)
  const collapsibleTriggers = document.querySelectorAll('.sidebar-section.collapsible .collapsible-trigger');
  collapsibleTriggers.forEach(trigger => {
    trigger.addEventListener('click', () => {
      const section = trigger.closest('.sidebar-section');
      section.classList.toggle('collapsed');
      
      if (map) {
        setTimeout(() => map.invalidateSize(), 300);
      }
    });
  });

  // Route general control listeners
  elements.btnReverseRoute.addEventListener('click', reverseRoute);
  elements.btnClearRoute.addEventListener('click', clearRoute);
  elements.btnShareRoute.addEventListener('click', copyShareLink);
  
  // Intercept marker-link clicks in popups (move to marker)
  document.addEventListener('click', (e) => {
    const markerLink = e.target.closest('.marker-link');
    if (markerLink) {
      e.preventDefault();
      const targetNo = markerLink.getAttribute('data-target');
      if (targetNo) {
        moveToMarker(targetNo);
      }
    }
  });

  // Map click listener: allow custom routing pin creation
  map.on('click', (e) => {
    const latlng = e.latlng;
    
    // Bound check: Only allow adding within map bounds
    if (latlng.lat < bounds.getSouth() || latlng.lat > bounds.getNorth() ||
        latlng.lng < bounds.getWest() || latlng.lng > bounds.getEast()) {
      return;
    }
    
    if (multiplayerState.role === 'guest') {
      const popupContent = `
        <div class="popup-container" style="min-width: 180px;">
          <p style="font-weight:700; color:var(--color-gold-bright); margin-bottom:8px; text-align: center;">내 핀 추가</p>
          <div class="form-group mini">
            <input type="text" id="guest-pin-label-input" class="text-input mini" placeholder="핀 라벨 (예: 아이템, 보스...)" maxlength="20">
          </div>
          <button class="btn-popup btn-popup-primary" style="margin: 6px auto 0; display: block;" id="btn-add-guest-pin">
            <i class="fa-solid fa-thumbtack"></i> 핀 배치하기
          </button>
        </div>
      `;
      
      L.popup()
        .setLatLng(latlng)
        .setContent(popupContent)
        .openOn(map);
        
      setTimeout(() => {
        const btn = document.getElementById('btn-add-guest-pin');
        const input = document.getElementById('guest-pin-label-input');
        if (input) input.focus();
        if (btn) {
          btn.onclick = () => {
            const label = (input ? input.value.trim() : '') || '핀';
            addParticipantPin(latlng.lat, latlng.lng, label);
            map.closePopup();
          };
        }
      }, 50);
    } else {
      const popupContent = `
        <div class="popup-container" style="min-width: 160px; text-align: center;">
          <p style="font-weight:700; color:var(--color-gold-bright); margin-bottom:8px;">사용자 지정 위치</p>
          <p style="font-size:0.65rem; color:var(--color-text-muted); margin-bottom:12px;">좌표: X:${Math.round(latlng.lng)}, Y:${Math.round(latlng.lat)}</p>
          <button class="btn-popup btn-popup-primary" style="margin: 0 auto;" id="btn-add-custom-route">
            <i class="fa-solid fa-plus"></i> 경로에 추가
          </button>
        </div>
      `;
      
      L.popup()
        .setLatLng(latlng)
        .setContent(popupContent)
        .openOn(map);
        
      setTimeout(() => {
        const btn = document.getElementById('btn-add-custom-route');
        if (btn) {
          btn.onclick = () => addCustomCoordToRoute(latlng);
        }
      }, 50);
    }
  });
  
  // Handle outer URL updates natively
  window.addEventListener('hashchange', () => {
    const freshRoomMatch = window.location.hash.match(/room=([^&]*)/);
    const freshHashMatch = window.location.hash.match(/state=([^&]*)/);
    
    if (freshRoomMatch) {
      const roomCode = decodeURIComponent(freshRoomMatch[1]);
      if (multiplayerState.roomCode !== roomCode) {
        state.completed = new Set();
        state.route = [];
        multiplayerState.role = 'guest';
        initMqtt(roomCode);
      }
    } else if (freshHashMatch) {
      const freshState = freshHashMatch ? deserializeState(freshHashMatch[1]) : null;
      if (freshState) {
        state.completed = freshState.completed;
        state.route = freshState.route;
        
        updateStats();
        renderMarkers();
        updateRoute();
      }
    }
  });
  });
}

// Trigger initialization safely on DOM ready or immediately
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}
