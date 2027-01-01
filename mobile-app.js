// Interfaz móvil ligera SIN WebGL / Three.js para teléfonos (<= 780px)

const ITEM_ICONS = {
  wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
  network: '<rect x="9" y="2" width="6" height="5" rx="1"/><rect x="2" y="17" width="6" height="5" rx="1"/><rect x="16" y="17" width="6" height="5" rx="1"/><path d="M12 7v5M5 17v-3a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3"/>',
  code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
  bolt: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
  map: '<polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/>',
  camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
  cpu: '<rect x="7" y="7" width="10" height="10" rx="1.5"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M1 9h3M1 15h3M20 9h3M20 15h3"/>',
  slides: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4M7 10l3 2 4-4 3 3"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  film: '<rect x="2" y="2" width="20" height="20" rx="2.2"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/>',
  play: '<circle cx="12" cy="12" r="9"/><polygon points="10 8.5 16 12 10 15.5 10 8.5" fill="currentColor" stroke="none"/>'
};

const MOBILE_ACTIVITIES = [
  { id: 'soporte-tecnico', label: 'Soporte Técnico', color: '#00f0ff', svg: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>' },
  { id: 'recuperacion-data', label: 'Recuperación de Data', color: '#00f5c4', svg: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>' },
  { id: 'investigaciones-trabajos', label: 'Investigaciones y Trabajos', color: '#c77dff', svg: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>' },
  { id: 'geolocalizacion', label: 'Geolocalización', color: '#ff9f1c', svg: '<circle cx="12" cy="12" r="9"/><polygon points="16 8 14 14 8 16 10 10 16 8"/>' },
  { id: 'archivo-investigacion', label: 'Archivo de Investigación', color: '#e9c46a', svg: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4"/>' },
  { id: 'asistencia-compras', label: 'Asistencia de Compras', color: '#00f0ff', svg: '<rect x="7" y="7" width="10" height="10" rx="1.5"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M1 9h3M1 15h3M20 9h3M20 15h3"/>' },
  { id: 'senderismo', label: 'Rutas Turísticas', color: '#2a9d8f', svg: '<path d="M3 19l6-11 4 6 3-4 5 9H3z"/>' },
  { id: 'monitor-sismico', label: 'Monitor Sísmico', color: '#ff4d6d', svg: '<polyline points="2 12 6 12 9 4 13 20 16 10 18 12 22 12"/>' }
];

function slugify(text) {
  return String(text || 'item')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'item';
}

async function fetchJsonSafe(url) {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

function buildActionButton(act, accent) {
  const btnAccent = act.tipo === 'whatsapp' ? '#25d366' : act.tipo === 'youtube' ? '#ff453a' : act.tipo === 'tiktok' ? '#00f0ff' : accent;
  const a = document.createElement(act.url ? 'a' : 'button');
  a.className = 'panel-action-btn';
  a.style.setProperty('--btn-accent', btnAccent);
  if (act.url) {
    a.href = act.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  } else {
    a.type = 'button';
  }

  const left = document.createElement('span');
  left.className = 'panel-action-left';
  const label = document.createElement('span');
  label.textContent = act.etiqueta || 'Abrir';
  left.appendChild(label);

  const badge = document.createElement('span');
  badge.className = 'panel-action-badge';
  badge.textContent = act.badge || (act.url ? 'Abrir ↗' : 'Info');

  a.append(left, badge);
  return a;
}

export async function startMobileLiteApp() {
  document.body.classList.add('is-mobile-lite');

  const loaderEl = document.getElementById('loader');
  const root = document.getElementById('mobile-lite-view');
  const screenHome = document.getElementById('ml-screen-home');
  const screenActivity = document.getElementById('ml-screen-activity');
  const screenService = document.getElementById('ml-screen-service');
  const grid = document.getElementById('ml-activities-grid');

  const showScreen = (target) => {
    [screenHome, screenActivity, screenService].forEach((s) => {
      if (s) s.hidden = s !== target;
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  let currentActivity = null;
  const actCache = new Map();

  async function openActivity(entry) {
    let data = actCache.get(entry.id);
    if (!data) {
      data = await fetchJsonSafe(`./actividades/${entry.id}/actividad.json`);
      if (data) actCache.set(entry.id, data);
    }
    if (!data) return;

    currentActivity = { ...entry, data };
    document.documentElement.style.setProperty('--station-accent', data.color || entry.color);

    document.getElementById('ml-act-code').textContent = data.codigo || 'CLÚSTER';
    document.getElementById('ml-act-title').textContent = data.nombre || entry.label;
    document.getElementById('ml-act-status').textContent = data.estado || 'En línea';
    document.getElementById('ml-act-category').textContent = data.categoria || '';
    document.getElementById('ml-act-desc').textContent = data.descripcion || '';

    const actActions = document.getElementById('ml-act-actions');
    if (actActions) {
      actActions.innerHTML = '';
      actActions.hidden = true;
    }

    const items = Array.isArray(data.items) ? data.items : [];
    document.getElementById('ml-items-count').textContent = String(items.length);
    const itemsGrid = document.getElementById('ml-items-grid');
    itemsGrid.innerHTML = '';

const AVAILABLE_SKINS = new Set([
  'soporte-tecnico/reparacion-de-equipos',
  'soporte-tecnico/verificacion-de-redes',
  'soporte-tecnico/programas-personalizados',
  'soporte-tecnico/automatizaciones',
  'recuperacion-data/rescate-de-archivos-criticos',
  'recuperacion-data/manejo-sin-riesgos',
  'investigaciones-trabajos/presentaciones-personalizadas-para-ponencias',
  'investigaciones-trabajos/trabajos-de-investigacion',
  'geolocalizacion/presencia-en-el-mapa',
  'geolocalizacion/catalogo-alcance-organico',
  'geolocalizacion/impacto-visual',
  'archivo-investigacion/libros',
  'archivo-investigacion/documentales',
  'archivo-investigacion/videos',
  'asistencia-compras/seleccion-y-compatibilidad',
  'asistencia-compras/donde-comprar-con-seguridad',
  'senderismo/rios-y-montanas-de-la-guaira',
  'monitor-sismico/mapa-de-epicentros-en-vivo',
  'monitor-sismico/magnitud-y-profundidad',
  'monitor-sismico/lectura-de-ondas-en-tiempo-real'
]);

    if (items.length === 0) {
      const soon = document.createElement('div');
      soon.className = 'task-coming-soon';
      soon.textContent = 'Próximamente';
      itemsGrid.appendChild(soon);
    }

    items.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const skinKey = `${entry.id}/${slugify(item.titulo)}`;
      const hasSkin = AVAILABLE_SKINS.has(skinKey);
      btn.className = hasSkin ? 'ml-tile-btn has-skin' : 'ml-tile-btn';
      btn.style.setProperty('--tile-color', data.color || entry.color);
      btn.setAttribute('aria-label', item.titulo || 'Servicio');

      const iconPath = (item.icono && ITEM_ICONS[item.icono]) || ITEM_ICONS.star;
      if (hasSkin) {
        const img = document.createElement('img');
        img.className = 'btn-skin-img';
        img.src = `./skin/${skinKey}.png?v=2`;
        img.alt = item.titulo || 'Servicio';
        img.loading = 'lazy';
        btn.appendChild(img);
      } else {
        const ring = document.createElement('span');
        ring.className = 'ml-tile-ring';
        ring.innerHTML = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${iconPath}</svg>`;

        const title = document.createElement('span');
        title.textContent = item.titulo || 'Servicio';
        btn.append(ring, title);
      }

      btn.addEventListener('click', () => openService(item, iconPath));
      itemsGrid.appendChild(btn);
    });

    showScreen(screenActivity);
  }

  async function openService(item, iconPath) {
    if (!currentActivity) return;
    const { data } = currentActivity;
    const slug = slugify(item.titulo);
    const folder = `./actividades/${data.id || currentActivity.id}/subtarjetas/${slug}`;
    const style = await fetchJsonSafe(`${folder}/estilo.json`);

    document.getElementById('ml-srv-tag').textContent = item.tag || data.categoria || 'Servicio';
    document.getElementById('ml-srv-title').textContent = item.titulo || '';
    document.getElementById('ml-srv-desc').textContent =
      (style && style.descripcion) || item.detalle || data.descripcion || '';

    const imgEl = document.getElementById('ml-srv-image');
    const phEl = document.getElementById('ml-srv-placeholder');
    const phIcon = document.getElementById('ml-srv-placeholder-icon');

    let imgUrl = item.imagen || (style && style.fondoImagen) || '';
    if (imgUrl && !/^https?:\/\//i.test(imgUrl) && !imgUrl.startsWith('./')) {
      imgUrl = `${folder}/${imgUrl}`;
    }

    if (imgUrl) {
      imgEl.src = imgUrl;
      imgEl.alt = item.titulo || 'Imagen referencial';
      imgEl.style.opacity = String(
        style && typeof style.fondoOpacidad === 'number'
          ? Math.max(0.25, Math.min(1, style.fondoOpacidad))
          : 1
      );
      imgEl.hidden = false;
      phEl.hidden = true;
    } else {
      imgEl.hidden = true;
      imgEl.src = '';
      phEl.hidden = false;
      phIcon.innerHTML = `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${iconPath}</svg>`;
    }

    const srvActions = document.getElementById('ml-srv-actions');
    srvActions.innerHTML = '';
    (data.acciones || []).forEach((act) => {
      srvActions.appendChild(buildActionButton(act, data.color));
    });

    showScreen(screenService);
  }

  // Poblar la grilla de inicio
  grid.innerHTML = '';
  MOBILE_ACTIVITIES.forEach((act) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ml-tile-btn';
    btn.style.setProperty('--tile-color', act.color);

    const ring = document.createElement('span');
    ring.className = 'ml-tile-ring';
    ring.innerHTML = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${act.svg}</svg>`;

    const label = document.createElement('span');
    label.textContent = act.label;

    btn.append(ring, label);
    btn.addEventListener('click', () => openActivity(act));
    grid.appendChild(btn);
  });

  document.getElementById('ml-back-home').addEventListener('click', () => showScreen(screenHome));
  document.getElementById('ml-back-activity').addEventListener('click', () => showScreen(screenActivity));

  // Botón superior para cambiar a versión PC (3D) con advertencia en teléfonos
  const btnSwitchPc = document.getElementById('btn-switch-pc');
  const warnModal = document.getElementById('pc-warning-modal');
  const btnWarnCancel = document.getElementById('btn-pc-warn-cancel');
  const btnWarnAccept = document.getElementById('btn-pc-warn-accept');

  if (btnSwitchPc) {
    btnSwitchPc.addEventListener('click', () => {
      const isPhone =
        window.matchMedia('(max-width: 780px)').matches ||
        /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      if (isPhone && warnModal) {
        warnModal.hidden = false;
      } else {
        localStorage.setItem('cluster-view-mode', 'pc');
        window.location.reload();
      }
    });
  }

  if (btnWarnCancel && warnModal) {
    btnWarnCancel.addEventListener('click', () => {
      warnModal.hidden = true;
    });
  }

  if (btnWarnAccept) {
    btnWarnAccept.addEventListener('click', () => {
      localStorage.setItem('cluster-view-mode', 'pc');
      window.location.reload();
    });
  }

  root.hidden = false;
  showScreen(screenHome);
  if (loaderEl) loaderEl.classList.add('is-hidden');
  startMobileEnergyPulses();
}

function startMobileEnergyPulses() {
  function pulse() {
    const delay = 600 + Math.random() * 950;
    setTimeout(() => {
      const activeScreen = document.querySelector('#mobile-lite-view .ml-screen:not([hidden])');
      if (activeScreen) {
        const candidates = Array.from(
          activeScreen.querySelectorAll('.ml-tile-btn, .ml-act-card, .panel-action-btn, .ml-back-btn, .subcard-media-frame')
        );
        if (candidates.length > 0) {
          const target = candidates[Math.floor(Math.random() * candidates.length)];
          const isTileOrBtn = target.matches('.ml-tile-btn, .panel-action-btn, .ml-back-btn');
          target.classList.remove('is-energized', 'is-edge-pulse');
          void target.offsetWidth;
          target.classList.add(isTileOrBtn ? 'is-energized' : 'is-edge-pulse');
          setTimeout(() => target.classList.remove('is-energized', 'is-edge-pulse'), 860);
        }
      }
      pulse();
    }, delay);
  }
  pulse();
}

startMobileLiteApp();
