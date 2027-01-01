import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/* ==========================================================================
   CONFIGURACIÓN GENERAL — CLÚSTER MEGA ESTACIÓN UNIPERSONAL
   ========================================================================== */

const DEFAULT_CAMERA = {
  position: new THREE.Vector3(12.2, 9.8, 12.6),
  target: new THREE.Vector3(0, 1.35, -0.45),
  zoom: 1.05
};

const FRUSTUM_SIZE = 14.2;

/* Estado global */
let clusterData = null;
let aspectsMap = new Map(); // id -> { data, screenGroup, frameMat, screenMat, glowLight, focusPos, focusTarget, hoverStrength, avatarYaw }
let activitiesMap = new Map(); // id -> { data, object, focusPos, focusTarget, focusZoom, hoverRingMat }
let interactiveMeshes = [];
let hoveredItem = null; // { type: 'aspect' | 'activity', id }
let hoveredAspectId = null;
let selectedAspectId = null;
let selectedActivityId = null;

/* Animación */
let soloAvatar = null;
let officeDog = null;
let officeCat = null;
let characterSpecs = null;
let animatedScreens = [];
let serverLeds = [];
let droneRig = null;
let droneCurve = null;
let droneFocus = null;      // { anchorPos, lookTarget, rightVec, zoom }
let droneCamActive = false; // cámara en primera persona montada en el dron
let vacuumRig = null;
let particlesMesh = null;
let holoRings = [];
let labAnimators = [];
let seismicMonitor = null;

/* Transición brusca de cámara (whip-pan) */
let cameraTween = null;

/* Referencias DOM */
const container = document.getElementById('canvas-container');
const loaderEl = document.getElementById('loader');
const errorBanner = document.getElementById('error-banner');
const tooltipEl = document.getElementById('hover-tooltip');
const detailPanel = document.getElementById('detail-panel');
const aspectPillsEl = document.getElementById('aspect-pills');
const btnResetCamera = document.getElementById('btn-reset-camera');
const btnClosePanel = document.getElementById('btn-close-panel');
const btnPrevAspect = document.getElementById('btn-prev-aspect');
const btnNextAspect = document.getElementById('btn-next-aspect');

/* ==========================================================================
   ESCENA, CÁMARA ORTOGRÁFICA, RENDERER Y CONTROLES
   ========================================================================== */

const scene = new THREE.Scene();
scene.background = new THREE.Color('#050914');
scene.fog = new THREE.FogExp2('#060b18', 0.017);

const aspect = window.innerWidth / window.innerHeight;
const camera = new THREE.OrthographicCamera(
  (-FRUSTUM_SIZE * aspect) / 2,
  (FRUSTUM_SIZE * aspect) / 2,
  FRUSTUM_SIZE / 2,
  -FRUSTUM_SIZE / 2,
  0.1,
  120
);
camera.position.copy(DEFAULT_CAMERA.position);
camera.zoom = DEFAULT_CAMERA.zoom;
camera.updateProjectionMatrix();

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance'
});
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

// Entorno PBR procedural para reflejos realistas en metal, cristal y pantallas
const pmremGenerator = new THREE.PMREMGenerator(renderer);
const roomEnvTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environment = roomEnvTexture;
if ('environmentIntensity' in scene) {
  scene.environmentIntensity = 0.58;
}
pmremGenerator.dispose();

// Post-procesado cinematográfico con Bloom selectivo para luces neón y pantallas
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);

const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.34,
  0.42,
  0.82
);
composer.addPass(bloomPass);

const outputPass = new OutputPass();
composer.addPass(outputPass);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(DEFAULT_CAMERA.target);
controls.enableDamping = true;
controls.dampingFactor = 0.075;
controls.enablePan = false;
controls.minZoom = 0.72;
controls.maxZoom = 3.2;
// Límites amplios para permitir el giro frontal hacia las pantallas laterales del arco
controls.minPolarAngle = Math.PI * 0.18;
controls.maxPolarAngle = Math.PI * 0.46;
controls.minAzimuthAngle = -Math.PI * 0.48;
controls.maxAzimuthAngle = Math.PI * 0.48;
controls.update();

controls.addEventListener('start', () => {
  cameraTween = null;
  droneCamActive = false;
  if (droneRig) droneRig.rig.visible = true;
});

/* Raycaster y puntero */
const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2(-10, -10);
const pointerDownPos = new THREE.Vector2();
let isPointerOverCanvas = false;

/* ==========================================================================
   ILUMINACIÓN
   ========================================================================== */

function setupLighting() {
  const ambientLight = new THREE.AmbientLight('#7a92c4', 0.46);
  scene.add(ambientLight);

  const hemiLight = new THREE.HemisphereLight('#9ec5ff', '#101528', 0.56);
  hemiLight.position.set(0, 18, 0);
  scene.add(hemiLight);

  const dirLight = new THREE.DirectionalLight('#dcebff', 1.6);
  dirLight.position.set(10, 15, 10);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.width = 2048;
  dirLight.shadow.mapSize.height = 2048;
  dirLight.shadow.camera.near = 2;
  dirLight.shadow.camera.far = 42;
  const d = 10;
  dirLight.shadow.camera.left = -d;
  dirLight.shadow.camera.right = d;
  dirLight.shadow.camera.top = d;
  dirLight.shadow.camera.bottom = -d;
  dirLight.shadow.bias = -0.0004;
  dirLight.shadow.normalBias = 0.022;
  dirLight.shadow.radius = 2.8;
  scene.add(dirLight);

  // Luz de relleno frontal suave para modelar volúmenes realistas
  const fillLight = new THREE.DirectionalLight('#6c9bff', 0.48);
  fillLight.position.set(8, 6, 12);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight('#8b5cf6', 0.92);
  rimLight.position.set(-12, 8, -10);
  scene.add(rimLight);
}

/* ==========================================================================
   TEXTURAS PROCEDURALES PARA CADA ASPECTO DE CLÚSTER
   ========================================================================== */

function createFloorGridTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#0e1424';
  ctx.fillRect(0, 0, 512, 512);

  const step = 64;
  for (let x = 0; x < 512; x += step) {
    for (let y = 0; y < 512; y += step) {
      ctx.fillStyle = (x / step + y / step) % 2 === 0 ? '#11192d' : '#0d1323';
      ctx.fillRect(x + 2, y + 2, step - 4, step - 4);
    }
  }

  ctx.strokeStyle = 'rgba(0, 240, 255, 0.14)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= 512; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createAspectScreenTexture(aspectData) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 300;
  const ctx = canvas.getContext('2d');
  const accent = aspectData.color;

  // Fondo base con sutil gradiente
  const bg = ctx.createLinearGradient(0, 0, 512, 300);
  bg.addColorStop(0, '#06101e');
  bg.addColorStop(1, '#0b162a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 300);

  // Marco interior luminoso
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, 492, 280);
  ctx.globalAlpha = 1;

  // Barra superior de ventana
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.fillRect(10, 10, 492, 40);
  ctx.fillStyle = accent;
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.fillText(aspectData.codigo, 26, 36);
  ctx.fillStyle = '#9db2d1';
  ctx.textAlign = 'right';
  ctx.font = '500 15px "JetBrains Mono", monospace';
  ctx.fillText('● EN LÍNEA', 484, 36);
  ctx.textAlign = 'left';

  // Título grande del aspecto
  ctx.fillStyle = '#f2f7ff';
  ctx.font = '700 40px "Space Grotesk", sans-serif';
  ctx.fillText(aspectData.nombre.toUpperCase(), 26, 98);

  // Línea separadora
  ctx.fillStyle = accent;
  ctx.fillRect(26, 112, 160, 4);

  // Contenido visual distinto según el aspecto
  if (aspectData.id === 'tecnologico') {
    // Panel de código + nodos DB
    const lines = [
      { y: 142, segs: [86, 52, 92] },
      { y: 162, segs: [42, 112, 48] },
      { y: 182, segs: [98, 64] },
      { y: 202, segs: [64, 88, 56] },
      { y: 222, segs: [120, 44] }
    ];
    lines.forEach((row, i) => {
      let x = 28 + (i % 2) * 18;
      row.segs.forEach((w, s) => {
        ctx.fillStyle = s === 0 ? accent : s === 1 ? '#72efdd' : '#c77dff';
        ctx.globalAlpha = 0.85;
        ctx.fillRect(x, row.y, w, 10);
        x += w + 10;
      });
    });
    ctx.globalAlpha = 1;

    // Cilindros de base de datos a la derecha
    for (let i = 0; i < 3; i++) {
      const cy = 152 + i * 32;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(415, cy, 48, 12, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#8fa3c0';
    ctx.font = '600 14px "JetBrains Mono", monospace';
    ctx.fillText('WEB • DB • GESTIÓN', 26, 268);
  } else if (aspectData.id === 'soporte') {
    // Grilla 2x2 de cámaras/diagnóstico
    const labels = ['CAM-01', 'SERVER', 'PC-LAB', 'BACKUP'];
    for (let i = 0; i < 4; i++) {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const bx = 28 + col * 145;
      const by = 132 + row * 62;
      ctx.fillStyle = 'rgba(0, 245, 196, 0.1)';
      ctx.fillRect(bx, by, 130, 50);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.strokeRect(bx, by, 130, 50);
      ctx.fillStyle = accent;
      ctx.font = '600 14px "JetBrains Mono", monospace';
      ctx.fillText(labels[i], bx + 12, by + 30);
    }
    // Medidor de recuperación a la derecha
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(412, 188, 52, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.arc(412, 188, 52, -Math.PI / 2, Math.PI * 1.2);
    ctx.stroke();
    ctx.fillStyle = '#eef6ff';
    ctx.font = '700 22px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('99%', 412, 196);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#8fa3c0';
    ctx.font = '600 14px "JetBrains Mono", monospace';
    ctx.fillText('CÁMARAS • SERVIDORES • RECUPERACIÓN', 26, 268);
  } else if (aspectData.id === 'educativo') {
    // Reproductor de video + brújula/mapa
    ctx.fillStyle = 'rgba(199, 125, 255, 0.15)';
    ctx.fillRect(28, 134, 290, 108);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(28, 134, 290, 108);

    // Botón play
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(156, 162);
    ctx.lineTo(156, 210);
    ctx.lineTo(198, 186);
    ctx.closePath();
    ctx.fill();

    // Timeline de video
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(42, 224, 262, 6);
    ctx.fillStyle = accent;
    ctx.fillRect(42, 224, 152, 6);

    // Rosa de los vientos minimalista
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(412, 188, 50, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(412, 146);
    ctx.lineTo(426, 188);
    ctx.lineTo(412, 230);
    ctx.lineTo(398, 188);
    ctx.closePath();
    ctx.fillStyle = accent;
    ctx.fill();

    ctx.fillStyle = '#8fa3c0';
    ctx.font = '600 14px "JetBrains Mono", monospace';
    ctx.fillText('HISTORIA • GEOGRAFÍA • VIDEOS', 26, 268);
  } else {
    // Turístico: paisaje low-poly + pin de geolocalización
    const sky = ctx.createLinearGradient(28, 134, 28, 240);
    sky.addColorStop(0, 'rgba(255, 159, 28, 0.25)');
    sky.addColorStop(1, 'rgba(11, 22, 42, 0.9)');
    ctx.fillStyle = sky;
    ctx.fillRect(28, 134, 456, 108);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(28, 134, 456, 108);

    // Sol
    ctx.fillStyle = '#ffbf69';
    ctx.beginPath();
    ctx.arc(385, 170, 22, 0, Math.PI * 2);
    ctx.fill();

    // Montañas
    ctx.fillStyle = '#1d2d44';
    ctx.beginPath();
    ctx.moveTo(28, 242);
    ctx.lineTo(130, 166);
    ctx.lineTo(220, 242);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#2c3e5e';
    ctx.beginPath();
    ctx.moveTo(150, 242);
    ctx.lineTo(270, 152);
    ctx.lineTo(375, 242);
    ctx.closePath();
    ctx.fill();

    // Pin de ubicación
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(270, 176, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(258, 182);
    ctx.lineTo(270, 206);
    ctx.lineTo(282, 182);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#8fa3c0';
    ctx.font = '600 14px "JetBrains Mono", monospace';
    ctx.fillText('SITIOS EMBLEMÁTICOS • NUESTRA TIERRA', 26, 268);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createVerticalMonitorTexture(side, accent) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 480;
  const ctx = canvas.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, 0, 480);
  bg.addColorStop(0, '#06101f');
  bg.addColorStop(1, '#0c1830');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 480);

  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, 240, 464);
  ctx.globalAlpha = 1;

  ctx.fillStyle = accent;
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.fillText(side === 'left' ? 'SISTEMA // LIVE' : 'RADAR // GEO', 24, 42);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(24, 56, 208, 2);

  if (side === 'left') {
    // Barras verticales / métricas de servidor y tareas
    const labels = ['WEB', 'API', 'SQL', 'CAM', 'SRV', 'VID'];
    labels.forEach((lbl, i) => {
      const y = 88 + i * 54;
      const pct = 0.58 + ((i * 19) % 38) / 100;
      ctx.fillStyle = '#9db2d1';
      ctx.font = '600 14px "JetBrains Mono", monospace';
      ctx.fillText(lbl, 24, y);
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      ctx.fillRect(24, y + 10, 208, 12);
      ctx.fillStyle = i % 2 === 0 ? accent : '#00f5c4';
      ctx.fillRect(24, y + 10, 208 * pct, 12);
    });
    // Onda inferior
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let x = 24; x <= 232; x += 6) {
      const y = 432 + Math.sin(x * 0.08) * 16;
      if (x === 24) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  } else {
    // Radar circular de geolocalización
    const cx = 128;
    const cy = 178;
    [32, 62, 88].forEach((r) => {
      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.moveTo(cx - 92, cy);
    ctx.lineTo(cx + 92, cy);
    ctx.moveTo(cx, cy - 92);
    ctx.lineTo(cx, cy + 92);
    ctx.stroke();

    // Puntos de interés
    [
      [cx - 32, cy - 28, '#00f0ff'],
      [cx + 42, cy - 18, '#ff9f1c'],
      [cx + 12, cy + 44, '#00f5c4'],
      [cx - 50, cy + 32, '#c77dff']
    ].forEach(([px, py, col]) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fill();
    });

    // Bloques de registro inferior
    for (let i = 0; i < 4; i++) {
      const y = 302 + i * 38;
      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      ctx.fillRect(24, y, 208, 26);
      ctx.fillStyle = i % 2 === 0 ? accent : '#ff9f1c';
      ctx.fillRect(24, y, 6, 26);
      ctx.fillStyle = 'rgba(238,246,255,0.68)';
      ctx.fillRect(40, y + 10, 120 - i * 16, 6);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createGiantWallScreenTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 432;
  const ctx = canvas.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, 768, 432);
  bg.addColorStop(0, '#050e1c');
  bg.addColorStop(1, '#0c1a33');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 768, 432);

  // Grilla sutil tipo mapa digital
  ctx.strokeStyle = 'rgba(0, 240, 255, 0.12)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= 768; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 432);
    ctx.stroke();
  }
  for (let y = 0; y <= 432; y += 48) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(768, y);
    ctx.stroke();
  }

  ctx.strokeStyle = '#00f0ff';
  ctx.lineWidth = 5;
  ctx.strokeRect(12, 12, 744, 408);

  // Encabezado
  ctx.fillStyle = 'rgba(0, 240, 255, 0.12)';
  ctx.fillRect(14, 14, 740, 52);
  ctx.fillStyle = '#00f0ff';
  ctx.font = '700 24px "Space Grotesk", sans-serif';
  ctx.fillText('CLÚSTER  //  CENTRO DE CONTROL GLOBAL', 34, 48);

  // Mapa / nodos conectados en el área principal
  const nodes = [
    { x: 145, y: 175, c: '#00f0ff', r: 12, lbl: 'WEB' },
    { x: 295, y: 255, c: '#00f5c4', r: 11, lbl: 'SOPORTE' },
    { x: 465, y: 165, c: '#c77dff', r: 13, lbl: 'HISTORIA' },
    { x: 615, y: 245, c: '#ff9f1c', r: 12, lbl: 'TURISMO' },
    { x: 380, y: 315, c: '#00f0ff', r: 10, lbl: 'DATA HUB' }
  ];

  ctx.strokeStyle = 'rgba(0, 240, 255, 0.48)';
  ctx.lineWidth = 2.5;
  const links = [[0, 1], [1, 2], [2, 3], [0, 4], [1, 4], [2, 4], [3, 4]];
  links.forEach(([a, b]) => {
    ctx.beginPath();
    ctx.moveTo(nodes[a].x, nodes[a].y);
    ctx.lineTo(nodes[b].x, nodes[b].y);
    ctx.stroke();
  });

  nodes.forEach((n) => {
    ctx.fillStyle = n.c;
    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    ctx.arc(n.x, n.y, n.r + 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#eef6ff';
    ctx.font = '600 15px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(n.lbl, n.x, n.y + n.r + 22);
  });
  ctx.textAlign = 'left';

  // Barra inferior de gráficos
  for (let i = 0; i < 16; i++) {
    const h = 18 + ((i * 23) % 44);
    ctx.fillStyle = i % 3 === 0 ? '#ff9f1c' : i % 2 === 0 ? '#00f0ff' : '#c77dff';
    ctx.fillRect(36 + i * 44, 404 - h, 28, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createTvScreenTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 288;
  const ctx = canvas.getContext('2d');

  // Escena cinematográfica atardecer / montañas (guiño a videos turísticos y educativos)
  const sky = ctx.createLinearGradient(0, 0, 0, 288);
  sky.addColorStop(0, '#162044');
  sky.addColorStop(0.55, '#592b6b');
  sky.addColorStop(1, '#ff9f1c');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 512, 288);

  // Sol cálido
  ctx.fillStyle = '#ffd166';
  ctx.beginPath();
  ctx.arc(365, 138, 38, 0, Math.PI * 2);
  ctx.fill();

  // Siluetas de montañas
  ctx.fillStyle = '#1d1c3b';
  ctx.beginPath();
  ctx.moveTo(0, 288);
  ctx.lineTo(130, 152);
  ctx.lineTo(265, 288);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#121329';
  ctx.beginPath();
  ctx.moveTo(175, 288);
  ctx.lineTo(315, 136);
  ctx.lineTo(485, 288);
  ctx.closePath();
  ctx.fill();

  // Interfaz de reproductor TV discreta
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.fillRect(0, 238, 512, 50);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 16px "Space Grotesk", sans-serif';
  ctx.fillText('EXPLORANDO NUESTRA TIERRA  •  HD', 20, 268);
  ctx.fillStyle = '#ff9f1c';
  ctx.fillRect(20, 240, 290, 4);

  // Badge LIVE
  ctx.fillStyle = '#ff4d6d';
  ctx.fillRect(20, 18, 58, 24);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 12px "JetBrains Mono", monospace';
  ctx.fillText('PLAY', 32, 34);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createSeismicMonitorCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 560;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  const epicenters = [
    { x: 382, y: 196, mag: '4.1', place: 'La Guaira', depth: '12 km', color: '#ff4d6d', speed: 0.72, phase: 0.0 },
    { x: 545, y: 184, mag: '3.6', place: 'Sucre', depth: '18 km', color: '#ff9f1c', speed: 0.56, phase: 0.35 },
    { x: 205, y: 274, mag: '2.8', place: 'Mérida', depth: '9 km', color: '#00f5c4', speed: 0.44, phase: 0.68 },
    { x: 432, y: 132, mag: '3.2', place: 'Mar Caribe', depth: '24 km', color: '#00f0ff', speed: 0.5, phase: 0.18 }
  ];

  let lastDraw = -1;

  function draw(elapsed) {
    // Limitar actualización a ~18 fps para máxima fluidez y bajo consumo
    if (lastDraw >= 0 && elapsed - lastDraw < 0.055) return;
    lastDraw = elapsed;

    // Fondo radar sísmico oscuro
    const bg = ctx.createLinearGradient(0, 0, 0, 560);
    bg.addColorStop(0, '#040c18');
    bg.addColorStop(0.65, '#07162a');
    bg.addColorStop(1, '#050f1d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1024, 560);

    // Área principal del mapa (izquierda)
    const mapW = 720;
    ctx.save();
    ctx.beginPath();
    ctx.rect(14, 72, mapW, 336);
    ctx.clip();

    // Cuadrícula geográfica
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.09)';
    ctx.lineWidth = 1;
    for (let x = 14; x <= 14 + mapW; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 72);
      ctx.lineTo(x, 408);
      ctx.stroke();
    }
    for (let y = 72; y <= 408; y += 48) {
      ctx.beginPath();
      ctx.moveTo(14, y);
      ctx.lineTo(14 + mapW, y);
      ctx.stroke();
    }

    // Silueta estilizada de Venezuela y arco del Caribe
    ctx.fillStyle = '#0f2833';
    ctx.strokeStyle = 'rgba(0, 245, 196, 0.55)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(118, 224);
    ctx.lineTo(175, 182);
    ctx.lineTo(245, 204);
    ctx.lineTo(318, 198);
    ctx.lineTo(385, 192);
    ctx.lineTo(468, 186);
    ctx.lineTo(548, 180);
    ctx.lineTo(628, 208);
    ctx.lineTo(615, 286);
    ctx.lineTo(545, 345);
    ctx.lineTo(448, 392);
    ctx.lineTo(336, 398);
    ctx.lineTo(255, 362);
    ctx.lineTo(182, 312);
    ctx.lineTo(122, 272);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Falla tectónica costera (línea discontinua)
    ctx.strokeStyle = 'rgba(255, 77, 109, 0.62)';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(135, 290);
    ctx.bezierCurveTo(265, 212, 415, 188, 640, 178);
    ctx.stroke();
    ctx.setLineDash([]);

    // Epicentros animados con ondas concéntricas en expansión
    epicenters.forEach((ep) => {
      for (let rIdx = 0; rIdx < 2; rIdx++) {
        const wave = (elapsed * ep.speed + ep.phase + rIdx * 0.5) % 1;
        const radius = 10 + wave * 68;
        ctx.strokeStyle = ep.color;
        ctx.globalAlpha = (1 - wave) * 0.78;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.arc(ep.x, ep.y, radius, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // Núcleo del epicentro
      ctx.fillStyle = ep.color;
      ctx.beginPath();
      ctx.arc(ep.x, ep.y, 7.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#eef6ff';
      ctx.font = '700 13px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`M${ep.mag} ${ep.place}`, ep.x, ep.y - 14);
    });

    ctx.restore();

    // Borde del mapa
    ctx.strokeStyle = 'rgba(255, 77, 109, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(14, 72, mapW, 336);

    // Panel derecho: Lista de eventos sísmicos recientes
    ctx.fillStyle = 'rgba(8, 19, 36, 0.9)';
    ctx.fillRect(748, 72, 262, 336);
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.28)';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(748, 72, 262, 336);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#00f0ff';
    ctx.font = '700 15px "JetBrains Mono", monospace';
    ctx.fillText('EVENTOS RECIENTES', 766, 102);

    epicenters.forEach((ep, i) => {
      const cy = 122 + i * 68;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
      ctx.fillRect(762, cy, 234, 56);
      ctx.fillStyle = ep.color;
      ctx.fillRect(762, cy, 5, 56);

      ctx.font = '700 18px "JetBrains Mono", monospace';
      ctx.fillText(`M ${ep.mag}`, 778, cy + 26);

      ctx.fillStyle = '#e8f1ff';
      ctx.font = '600 15px "Space Grotesk", sans-serif';
      ctx.fillText(ep.place, 858, cy + 26);

      ctx.fillStyle = '#8fa3c0';
      ctx.font = '500 12px "JetBrains Mono", monospace';
      ctx.fillText(`Prof: ${ep.depth}  •  Activo`, 778, cy + 45);
    });

    // Panel inferior: Sismograma en tiempo real
    ctx.fillStyle = 'rgba(5, 14, 26, 0.92)';
    ctx.fillRect(14, 422, 996, 124);
    ctx.strokeStyle = 'rgba(0, 245, 196, 0.35)';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(14, 422, 996, 124);

    // Línea base
    ctx.strokeStyle = 'rgba(0, 245, 196, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(28, 488);
    ctx.lineTo(996, 488);
    ctx.stroke();

    // Onda sísmica animada en tiempo real
    ctx.strokeStyle = '#00f5c4';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (let x = 28; x <= 996; x += 6) {
      const t = (x - 28) * 0.025 + elapsed * 4.2;
      const env = Math.pow(Math.max(0, Math.sin(t * 0.35)), 4);
      const y = 488 + Math.sin(t * 4.5) * (6 + env * 34) + Math.cos(t * 9.2) * (2 + env * 14);
      if (x === 28) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.fillStyle = '#00f5c4';
    ctx.font = '600 13px "JetBrains Mono", monospace';
    ctx.fillText('SISMOGRAMA EN VIVO  •  ESTACIÓN CARIBE-LG', 30, 444);

    // Encabezado superior
    ctx.fillStyle = 'rgba(255, 77, 109, 0.14)';
    ctx.fillRect(14, 14, 996, 46);
    ctx.fillStyle = '#ff4d6d';
    ctx.font = '700 22px "Space Grotesk", sans-serif';
    ctx.fillText('MONITOR SÍSMICO  //  SEGUIMIENTO EN TIEMPO REAL', 30, 44);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#9db2d1';
    ctx.font = '600 14px "JetBrains Mono", monospace';
    ctx.fillText('by EhYenma', 918, 43);

    const liveOn = Math.sin(elapsed * 4.5) > -0.2;
    ctx.fillStyle = liveOn ? '#ff4d6d' : 'rgba(255,77,109,0.28)';
    ctx.beginPath();
    ctx.arc(942, 38, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#eef6ff';
    ctx.fillText('LIVE', 994, 43);

    // Marco general
    ctx.strokeStyle = '#ff4d6d';
    ctx.lineWidth = 4;
    ctx.strokeRect(12, 12, 1000, 536);

    texture.needsUpdate = true;
  }

  draw(0);
  return { canvas, texture, draw };
}

function createLaGuairaMapTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 560;
  const ctx = canvas.getContext('2d');

  // Fondo: Mar Caribe profundo
  const sea = ctx.createLinearGradient(0, 0, 0, 560);
  sea.addColorStop(0, '#041221');
  sea.addColorStop(0.5, '#07223d');
  sea.addColorStop(1, '#0b2f4f');
  ctx.fillStyle = sea;
  ctx.fillRect(0, 0, 1024, 560);

  // Grilla de coordenadas geográficas
  ctx.strokeStyle = 'rgba(0, 240, 255, 0.09)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= 1024; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 560);
    ctx.stroke();
  }
  for (let y = 0; y <= 560; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(1024, y);
    ctx.stroke();
  }

  // Batimetría costera (líneas paralelas suaves en el mar)
  ctx.strokeStyle = 'rgba(0, 240, 255, 0.16)';
  ctx.lineWidth = 2;
  [18, 42, 74].forEach((offset) => {
    ctx.beginPath();
    ctx.moveTo(0, 282 - offset);
    ctx.bezierCurveTo(180, 268 - offset, 330, 248 - offset, 490, 244 - offset);
    ctx.bezierCurveTo(645, 240 - offset, 795, 224 - offset, 1024, 210 - offset);
    ctx.stroke();
  });

  // Territorio: Estado La Guaira y Cordillera de la Costa
  const landGrad = ctx.createLinearGradient(0, 210, 0, 560);
  landGrad.addColorStop(0, '#184e43');
  landGrad.addColorStop(0.45, '#133a37');
  landGrad.addColorStop(1, '#0b2224');

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, 286);
  ctx.bezierCurveTo(140, 276, 265, 258, 395, 252);
  ctx.bezierCurveTo(510, 247, 625, 246, 735, 234);
  ctx.bezierCurveTo(845, 222, 935, 212, 1024, 216);
  ctx.lineTo(1024, 560);
  ctx.lineTo(0, 560);
  ctx.closePath();
  ctx.fillStyle = landGrad;
  ctx.fill();

  // Contorno costero luminoso
  ctx.strokeStyle = '#00f5c4';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 286);
  ctx.bezierCurveTo(140, 276, 265, 258, 395, 252);
  ctx.bezierCurveTo(510, 247, 625, 246, 735, 234);
  ctx.bezierCurveTo(845, 222, 935, 212, 1024, 216);
  ctx.stroke();

  // Sombreado de la cordillera / Parque Nacional Waraira Repano (El Ávila)
  ctx.clip();
  ctx.fillStyle = 'rgba(42, 120, 92, 0.25)';
  ctx.beginPath();
  ctx.ellipse(540, 395, 340, 95, -0.05, 0, Math.PI * 2);
  ctx.fill();

  // Curvas de nivel topográficas (relieve montañoso)
  ctx.strokeStyle = 'rgba(130, 220, 175, 0.28)';
  ctx.lineWidth = 1.6;
  [
    { cx: 215, cy: 405, rx: 145, ry: 68 },
    { cx: 215, cy: 405, rx: 95, ry: 44 },
    { cx: 215, cy: 405, rx: 48, ry: 22 },
    { cx: 565, cy: 382, rx: 190, ry: 78 },
    { cx: 565, cy: 382, rx: 128, ry: 52 },
    { cx: 565, cy: 382, rx: 72, ry: 30 },
    { cx: 835, cy: 365, rx: 135, ry: 66 },
    { cx: 835, cy: 365, rx: 82, ry: 38 }
  ].forEach((c) => {
    ctx.beginPath();
    ctx.ellipse(c.cx, c.cy, c.rx, c.ry, -0.06, 0, Math.PI * 2);
    ctx.stroke();
  });

  // Límite sur de referencia (hacia Caracas / Miranda)
  ctx.strokeStyle = 'rgba(255, 191, 105, 0.35)';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([10, 8]);
  ctx.beginPath();
  ctx.moveTo(0, 468);
  ctx.bezierCurveTo(220, 446, 420, 442, 650, 434);
  ctx.bezierCurveTo(820, 426, 940, 412, 1024, 416);
  ctx.stroke();
  ctx.setLineDash([]);

  // Carretera / eje costero y rutas hacia los ríos y montañas
  ctx.strokeStyle = '#ff9f1c';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(220, 290);
  ctx.quadraticCurveTo(360, 266, 470, 260);
  ctx.quadraticCurveTo(605, 256, 740, 246);
  ctx.quadraticCurveTo(855, 236, 955, 230);
  ctx.stroke();

  // Rutas de senderismo / quebradas hacia el sur
  ctx.strokeStyle = 'rgba(0, 240, 255, 0.6)';
  ctx.lineWidth = 2.2;
  ctx.setLineDash([6, 6]);
  [
    [185, 286, 175, 378],
    [435, 262, 465, 355],
    [602, 258, 596, 360],
    [820, 242, 835, 345]
  ].forEach(([x1, y1, x2, y2]) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  });
  ctx.setLineDash([]);
  ctx.restore();

  // Etiqueta del Mar Caribe
  ctx.fillStyle = 'rgba(130, 212, 255, 0.55)';
  ctx.font = '600 22px "Space Grotesk", sans-serif';
  ctx.fillText('M A R   C A R I B E', 360, 148);
  ctx.font = '500 13px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(130, 212, 255, 0.45)';
  ctx.fillText('10°36′ N  ·  66°56′ O', 405, 176);

  // Etiqueta de la Cordillera / Waraira Repano
  ctx.fillStyle = 'rgba(155, 235, 195, 0.6)';
  ctx.font = '600 15px "Space Grotesk", sans-serif';
  ctx.fillText('CORDILLERA DE LA COSTA · PARQUE NACIONAL WARAIRA REPANO', 250, 488);

  // Localidades reales de Estado La Guaira (Oeste → Este)
  const towns = [
    { x: 145, y: 392, name: 'Carayaca', dy: 24, main: false },
    { x: 245, y: 286, name: 'Catia La Mar', dy: -22, main: false },
    { x: 350, y: 274, name: 'Maiquetía', dy: 26, main: false },
    { x: 438, y: 262, name: 'LA GUAIRA', dy: -26, main: true },
    { x: 515, y: 262, name: 'Macuto', dy: 26, main: false },
    { x: 602, y: 256, name: 'Caraballeda', dy: -22, main: false },
    { x: 718, y: 248, name: 'Naiguatá', dy: -22, main: false },
    { x: 845, y: 238, name: 'Caruao', dy: 26, main: false },
    { x: 942, y: 232, name: 'Chuspa', dy: -22, main: false }
  ];

  towns.forEach((t) => {
    // Halo
    ctx.fillStyle = t.main ? '#ff9f1c' : '#00f0ff';
    ctx.globalAlpha = t.main ? 0.34 : 0.22;
    ctx.beginPath();
    ctx.arc(t.x, t.y, t.main ? 16 : 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Punto central
    ctx.beginPath();
    ctx.arc(t.x, t.y, t.main ? 7.5 : 4.8, 0, Math.PI * 2);
    ctx.fill();

    // Etiqueta
    ctx.textAlign = 'center';
    ctx.font = t.main ? '700 18px "Space Grotesk", sans-serif' : '600 14px "Space Grotesk", sans-serif';
    ctx.fillStyle = t.main ? '#ffd166' : '#eaf4ff';
    ctx.fillText(t.name, t.x, t.y + t.dy);
  });

  // Pico Naiguatá (punto más alto)
  const px = 626;
  const py = 368;
  ctx.fillStyle = '#ff9f1c';
  ctx.beginPath();
  ctx.moveTo(px, py - 12);
  ctx.lineTo(px + 10, py + 8);
  ctx.lineTo(px - 10, py + 8);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ffd166';
  ctx.font = '600 13px "JetBrains Mono", monospace';
  ctx.fillText('Pico Naiguatá · 2.765 m', px, py + 26);

  // Encabezado del mapa mural
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(0, 240, 255, 0.14)';
  ctx.fillRect(14, 14, 996, 56);
  ctx.fillStyle = '#00f0ff';
  ctx.font = '700 26px "Space Grotesk", sans-serif';
  ctx.fillText('ESTADO LA GUAIRA  //  MAPA TOPOGRÁFICO & RUTAS', 34, 51);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffd166';
  ctx.font = '600 16px "JetBrains Mono", monospace';
  ctx.fillText('VENEZUELA', 986, 50);

  // Rosa de los vientos en la esquina superior derecha del mar
  const rx = 918;
  const ry = 132;
  ctx.strokeStyle = 'rgba(0, 240, 255, 0.72)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(rx, ry, 34, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ff9f1c';
  ctx.beginPath();
  ctx.moveTo(rx, ry - 30);
  ctx.lineTo(rx + 8, ry);
  ctx.lineTo(rx - 8, ry);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#9db2d1';
  ctx.beginPath();
  ctx.moveTo(rx, ry + 30);
  ctx.lineTo(rx + 8, ry);
  ctx.lineTo(rx - 8, ry);
  ctx.closePath();
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.font = '700 13px "JetBrains Mono", monospace';
  ctx.fillStyle = '#ffd166';
  ctx.fillText('N', rx, ry - 40);

  // Leyenda inferior derecha
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(4, 16, 30, 0.78)';
  ctx.fillRect(676, 500, 326, 40);
  ctx.strokeStyle = 'rgba(0, 240, 255, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(676, 500, 326, 40);
  ctx.font = '600 12px "JetBrains Mono", monospace';
  ctx.fillStyle = '#ff9f1c';
  ctx.fillText('● Capital  ▲ Cima  — Ruta  -- Río/Senda', 692, 524);

  // Marco exterior del mapa
  ctx.strokeStyle = '#00f0ff';
  ctx.lineWidth = 5;
  ctx.strokeRect(12, 12, 1000, 536);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createVenezuelanPetroglyphsTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Helper con la paleta neón general de CLÚSTER (cian, menta, violeta, ámbar)
  function carve(drawFn, color, lineW = 8, glowBlur = 18) {
    // Halo luminoso suave
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = glowBlur;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = lineW + 2;
    drawFn();
    ctx.restore();

    // Trazo principal vibrante
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.98;
    ctx.lineWidth = lineW;
    drawFn();
    ctx.restore();

    // Filo interno brillante para máxima nitidez
    ctx.save();
    ctx.strokeStyle = '#f4f9ff';
    ctx.fillStyle = '#f4f9ff';
    ctx.globalAlpha = 0.58;
    ctx.lineWidth = Math.max(2, lineW * 0.34);
    drawFn();
    ctx.restore();
  }

  // 1. Sol radiante indígena (arriba centro — ámbar / naranja #ff9f1c)
  carve(() => {
    const cx = 384;
    const cy = 195;
    ctx.beginPath();
    ctx.arc(cx, cy, 46, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 80, 0, Math.PI * 2);
    ctx.stroke();
    // Ojos y boca del rostro solar
    ctx.beginPath();
    ctx.arc(cx - 17, cy - 10, 6.5, 0, Math.PI * 2);
    ctx.arc(cx + 17, cy - 10, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx - 16, cy + 16);
    ctx.quadraticCurveTo(cx, cy + 28, cx + 16, cy + 16);
    ctx.stroke();
    // Rayos solares
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI * 2) / 12;
      const r1 = 94;
      const r2 = i % 2 === 0 ? 132 : 114;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      ctx.stroke();
    }
  }, '#ff9f1c', 8, 22);

  // 2. Espirales de agua / río (cian #00f0ff y menta #00f5c4)
  function drawSpiral(cx, cy, turns, maxR, dir, color) {
    carve(() => {
      ctx.beginPath();
      const steps = turns * 42;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const a = t * turns * Math.PI * 2 * dir;
        const r = 6 + t * maxR;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }, color, 7, 18);
  }
  drawSpiral(175, 420, 3.1, 78, 1, '#00f0ff');
  drawSpiral(595, 415, 2.7, 68, -1, '#00f5c4');

  // 3. Figura antropomorfa (chamán / danzante — violeta #c77dff)
  carve(() => {
    const cx = 384;
    const topY = 398;
    // Cabeza con tocado radial
    ctx.beginPath();
    ctx.arc(cx, topY, 34, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx - 12, topY - 6, 5, 0, Math.PI * 2);
    ctx.arc(cx + 12, topY - 6, 5, 0, Math.PI * 2);
    ctx.fill();
    [-0.55, 0, 0.55].forEach((ang) => {
      ctx.beginPath();
      ctx.moveTo(cx + Math.sin(ang) * 34, topY - Math.cos(ang) * 34);
      ctx.lineTo(cx + Math.sin(ang) * 62, topY - Math.cos(ang) * 62);
      ctx.stroke();
    });
    // Torso
    ctx.beginPath();
    ctx.moveTo(cx, topY + 34);
    ctx.lineTo(cx, topY + 148);
    ctx.stroke();
    // Brazos levantados en ángulo
    ctx.beginPath();
    ctx.moveTo(cx, topY + 62);
    ctx.lineTo(cx - 64, topY + 62);
    ctx.lineTo(cx - 64, topY + 18);
    ctx.moveTo(cx, topY + 62);
    ctx.lineTo(cx + 64, topY + 62);
    ctx.lineTo(cx + 64, topY + 18);
    ctx.stroke();
    // Piernas flexionadas
    ctx.beginPath();
    ctx.moveTo(cx, topY + 148);
    ctx.lineTo(cx - 56, topY + 178);
    ctx.lineTo(cx - 56, topY + 232);
    ctx.moveTo(cx, topY + 148);
    ctx.lineTo(cx + 56, topY + 178);
    ctx.lineTo(cx + 56, topY + 232);
    ctx.stroke();
    // Detalles de dedos
    [-1, 1].forEach((s) => {
      const fx = cx + s * 64;
      [-12, 0, 12].forEach((dx) => {
        ctx.beginPath();
        ctx.moveTo(fx, topY + 18);
        ctx.lineTo(fx + dx, topY + 2);
        ctx.stroke();
      });
    });
  }, '#c77dff', 8, 22);

  // 4. Líneas onduladas de ríos y montañas (cian #00f0ff y menta #00f5c4)
  [
    { yBase: 705, color: '#00f0ff' },
    { yBase: 745, color: '#00f5c4' }
  ].forEach(({ yBase, color }) => {
    carve(() => {
      ctx.beginPath();
      for (let x = 90; x <= 678; x += 8) {
        const y = yBase + Math.sin((x - 90) * 0.032) * 18;
        if (x === 90) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }, color, 7, 16);
  });

  // 5. Rana / figura zoomorfa estilizada (menta #00f5c4)
  carve(() => {
    const cx = 215;
    const cy = 855;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 34, 46, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy - 62, 20, 0, Math.PI * 2);
    ctx.stroke();
    [-1, 1].forEach((s) => {
      ctx.beginPath();
      ctx.moveTo(cx + s * 28, cy - 22);
      ctx.lineTo(cx + s * 66, cy - 36);
      ctx.lineTo(cx + s * 72, cy - 66);
      ctx.moveTo(cx + s * 28, cy + 28);
      ctx.lineTo(cx + s * 68, cy + 40);
      ctx.lineTo(cx + s * 56, cy + 78);
      ctx.stroke();
    });
  }, '#00f5c4', 6.5, 16);

  // 6. Máscara / cara ancestral (ámbar #ff9f1c con ojos cian)
  carve(() => {
    const cx = 560;
    const cy = 855;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 58, 66, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, cy - 10);
    ctx.lineTo(cx, cy + 16);
    ctx.moveTo(cx - 26, cy + 32);
    ctx.lineTo(cx + 26, cy + 32);
    ctx.stroke();
  }, '#ff9f1c', 6.5, 16);

  carve(() => {
    const cx = 560;
    const cy = 855;
    ctx.beginPath();
    ctx.arc(cx - 22, cy - 14, 11, 0, Math.PI * 2);
    ctx.arc(cx + 22, cy - 14, 11, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx - 22, cy - 14, 4.5, 0, Math.PI * 2);
    ctx.arc(cx + 22, cy - 14, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }, '#00f0ff', 4.5, 14);

  // Pequeños puntos rituales en los 4 colores de CLÚSTER
  const dots = [
    [135, 130, '#00f0ff'], [165, 165, '#c77dff'], [610, 125, '#00f5c4'], [645, 175, '#ff9f1c'],
    [130, 610, '#ff9f1c'], [635, 610, '#c77dff'], [384, 945, '#00f0ff'], [384, 90, '#00f5c4']
  ];
  dots.forEach(([x, y, col]) => {
    carve(() => {
      ctx.beginPath();
      ctx.arc(x, y, 7.5, 0, Math.PI * 2);
      ctx.fill();
    }, col, 3, 12);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createOrtunoMatoMuralTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 440;
  const ctx = canvas.getContext('2d');

  // Fondo totalmente transparente para que parezca pintado directo en la pared
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Función auxiliar para dibujar texto con efecto de brocha artesanal
  function drawBrushLine(text, cx, cy, fontSize, tilt = 0, weight = 700, extraSpacing = 1.5, scaleX = 0.88) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(tilt);
    ctx.scale(scaleX, 1);

    const fontStack = `${weight} ${fontSize}px "Space Grotesk", "Segoe Print", "Comic Sans MS", sans-serif`;
    ctx.font = fontStack;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Medir ancho total carácter por carácter para aplicar leve irregularidad manual
    const chars = Array.from(text);
    const widths = chars.map((ch) => ctx.measureText(ch).width + extraSpacing);
    const totalW = widths.reduce((a, b) => a + b, 0);
    let x = -totalW / 2;

    chars.forEach((ch, idx) => {
      const seed = (idx * 19.7 + cy * 0.37) % 1;
      const jy = (Math.sin(idx * 2.4 + cy * 0.1) * fontSize) * 0.045;
      const jr = Math.cos(idx * 3.1 + cy * 0.07) * 0.045;
      const sc = 0.94 + seed * 0.1;

      ctx.save();
      ctx.translate(x + widths[idx] / 2, jy);
      ctx.rotate(jr);
      ctx.scale(1, sc);
      ctx.textAlign = 'center';

      // Pasada seca de brocha (sutil aura irregular)
      ctx.globalAlpha = 0.28;
      ctx.strokeStyle = '#d7e2ff';
      ctx.lineWidth = Math.max(2.5, fontSize * 0.085);
      ctx.strokeText(ch, 1.5, 1.2);

      // Pasada principal de pintura blanca
      ctx.globalAlpha = 0.94;
      ctx.fillStyle = '#f2f5ff';
      ctx.fillText(ch, 0, 0);

      // Refuerzo central tipo marcador/brocha gruesa
      ctx.globalAlpha = 0.52;
      ctx.strokeStyle = '#f8faff';
      ctx.lineWidth = Math.max(1.2, fontSize * 0.03);
      ctx.strokeText(ch, -0.6, -0.5);

      ctx.restore();
      x += widths[idx];
    });

    ctx.restore();
  }

  // Línea 1 — mezcla característica de mayúsculas con "de" y "l" estilo Ortuño Mató
  drawBrushLine('DESPUES de DARlE lA VUElTA', 512, 66, 56, -0.012, 700, 1.2, 0.88);
  // Línea 2
  drawBrushLine('Al MUNDO. El FINAl', 488, 128, 56, -0.008, 700, 1.6, 0.9);
  // Línea 3
  drawBrushLine('SIEMPRE SERA...', 528, 190, 56, -0.016, 700, 2.2, 0.92);
  // Línea 4 — protagonismo total para LA GUAIRA!
  drawBrushLine('lA GUAIRA!', 514, 266, 82, -0.012, 800, 2.8, 0.92);

  // Subrayado curvo tipo brochazo bajo "LA GUAIRA!"
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#eef3ff';
  ctx.globalAlpha = 0.88;
  ctx.lineWidth = 7.5;
  ctx.beginPath();
  ctx.moveTo(318, 326);
  ctx.quadraticCurveTo(516, 294, 710, 322);
  ctx.stroke();

  // Segunda pasada fina tipo cerda seca
  ctx.globalAlpha = 0.38;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(334, 333);
  ctx.quadraticCurveTo(516, 304, 694, 329);
  ctx.stroke();
  ctx.restore();

  // Firma del artista
  drawBrushLine('BY - ORTUÑO MATÓ', 466, 372, 42, -0.014, 700, 1.6, 0.88);

  // Trazo rápido bajo "ORTUÑO MATÓ"
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#f2f5ff';
  ctx.globalAlpha = 0.86;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(525, 405);
  ctx.quadraticCurveTo(600, 398, 668, 394);
  ctx.stroke();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/* ==========================================================================
   HELPERS DE GEOMETRÍA LOW-POLY
   ========================================================================== */

function createMicroGrainMap(size = 256, contrast = 28, horizontalStretch = false) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const imgData = ctx.createImageData(size, size);
  const d = imgData.data;

  for (let y = 0; y < size; y++) {
    const rowJitter = horizontalStretch ? (Math.random() - 0.5) * contrast * 0.9 : 0;
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const n = 128 + rowJitter + (Math.random() - 0.5) * contrast * (horizontalStretch ? 0.35 : 1.0);
      const v = Math.max(0, Math.min(255, n));
      d[idx] = v;
      d[idx + 1] = v;
      d[idx + 2] = v;
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

const concreteBumpTex = createMicroGrainMap(256, 36, false);
concreteBumpTex.repeat.set(3, 3);

const brushedMetalBumpTex = createMicroGrainMap(256, 26, true);
brushedMetalBumpTex.repeat.set(2, 2);

const floorRoughnessTex = createMicroGrainMap(256, 48, false);
floorRoughnessTex.repeat.set(4, 4);

const sharedMaterials = {
  darkMetal: new THREE.MeshPhysicalMaterial({
    color: '#1b2337',
    roughness: 0.34,
    metalness: 0.82,
    bumpMap: brushedMetalBumpTex,
    bumpScale: 0.008,
    clearcoat: 0.35,
    clearcoatRoughness: 0.28
  }),
  deskTop: new THREE.MeshPhysicalMaterial({
    color: '#182135',
    roughness: 0.24,
    metalness: 0.65,
    bumpMap: brushedMetalBumpTex,
    bumpScale: 0.006,
    clearcoat: 0.62,
    clearcoatRoughness: 0.16
  }),
  chairDark: new THREE.MeshPhysicalMaterial({
    color: '#171d2f',
    roughness: 0.72,
    metalness: 0.12,
    sheen: 0.55,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color('#3b4c78')
  }),
  wallMat: new THREE.MeshStandardMaterial({
    color: '#131b2e',
    roughness: 0.84,
    metalness: 0.12,
    bumpMap: concreteBumpTex,
    bumpScale: 0.018
  }),
  wallTrim: new THREE.MeshPhysicalMaterial({
    color: '#222d4a',
    roughness: 0.36,
    metalness: 0.76,
    clearcoat: 0.3
  })
};

function makeShadowMesh(geo, mat, cast = true, receive = true) {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  return mesh;
}

function createLowPolyPlant(x, z, accentHex = '#00f5c4') {
  const group = new THREE.Group();
  group.position.set(x, 0, z);

  const pot = makeShadowMesh(
    new THREE.CylinderGeometry(0.32, 0.24, 0.55, 6),
    new THREE.MeshStandardMaterial({ color: '#212b42', roughness: 0.6, metalness: 0.4 })
  );
  pot.position.y = 0.275;
  group.add(pot);

  const rim = new THREE.Mesh(
    new THREE.CylinderGeometry(0.34, 0.34, 0.05, 6),
    new THREE.MeshStandardMaterial({
      color: accentHex,
      emissive: accentHex,
      emissiveIntensity: 0.65,
      roughness: 0.25
    })
  );
  rim.position.y = 0.55;
  group.add(rim);

  const leafMat = new THREE.MeshStandardMaterial({
    color: '#0d7f6e',
    emissive: '#063d35',
    emissiveIntensity: 0.3,
    roughness: 0.65,
    flatShading: true
  });

  const foliage1 = makeShadowMesh(new THREE.DodecahedronGeometry(0.36, 0), leafMat);
  foliage1.position.set(0, 0.88, 0);
  foliage1.scale.set(1, 1.15, 1);
  group.add(foliage1);

  const foliage2 = makeShadowMesh(new THREE.DodecahedronGeometry(0.24, 0), leafMat);
  foliage2.position.set(0.18, 1.12, 0.12);
  group.add(foliage2);

  return group;
}

function createHeroChair() {
  const chair = new THREE.Group();

  const basePole = makeShadowMesh(new THREE.CylinderGeometry(0.06, 0.075, 0.44, 6), sharedMaterials.darkMetal);
  basePole.position.y = 0.24;
  chair.add(basePole);

  for (let i = 0; i < 5; i++) {
    const leg = makeShadowMesh(new THREE.BoxGeometry(0.68, 0.055, 0.075), sharedMaterials.darkMetal);
    leg.position.y = 0.05;
    leg.rotation.y = (i * Math.PI * 2) / 5;
    chair.add(leg);
  }

  const seat = makeShadowMesh(new THREE.BoxGeometry(0.76, 0.12, 0.68), sharedMaterials.chairDark);
  seat.position.y = 0.5;
  chair.add(seat);

  const back = makeShadowMesh(new THREE.BoxGeometry(0.68, 0.9, 0.12), sharedMaterials.chairDark);
  back.position.set(0, 0.96, 0.32);
  back.rotation.x = 0.08;
  chair.add(back);

  const trim = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.045, 0.135),
    new THREE.MeshStandardMaterial({
      color: '#00f0ff',
      emissive: '#00f0ff',
      emissiveIntensity: 1.4
    })
  );
  trim.position.set(0, 1.24, 0.34);
  chair.add(trim);

  return chair;
}

function createSoloCreatorAvatar(spec) {
  const colors = spec?.colores || {
    piel: '#e6b89c',
    chaqueta: '#132a4f',
    franjaNeon: '#00f0ff',
    pantalon: '#1b2236',
    cabello: '#1b1721'
  };
  const mats = spec?.materiales || {};
  const pos = spec?.pose?.posicionLocal || [0, 0.56, 0.02];

  const avatar = new THREE.Group();
  // Posición mundial sentado en la silla (station en 0,0,0.4 + chair en 0,0,0.65)
  avatar.position.set(pos[0], pos[1], 1.05 + pos[2]);

  const skinMat = new THREE.MeshPhysicalMaterial({
    color: colors.piel,
    roughness: mats.pielRoughness ?? 0.56,
    metalness: 0.02,
    sheen: 0.22,
    sheenColor: new THREE.Color('#ffd6c2')
  });
  const jacketMat = new THREE.MeshPhysicalMaterial({
    color: colors.chaqueta,
    roughness: mats.chaquetaRoughness ?? 0.52,
    metalness: 0.14,
    sheen: 0.65,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color('#4285f4')
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: colors.franjaNeon,
    emissive: colors.franjaNeon,
    emissiveIntensity: mats.franjaEmissiveIntensity ?? 1.15,
    roughness: 0.2
  });
  const pantsMat = new THREE.MeshPhysicalMaterial({
    color: colors.pantalon,
    roughness: mats.pantalonRoughness ?? 0.72,
    sheen: 0.35,
    sheenColor: new THREE.Color('#2c3a5e')
  });
  const hairMat = new THREE.MeshPhysicalMaterial({
    color: colors.cabello,
    roughness: mats.cabelloRoughness ?? 0.42,
    sheen: 0.4,
    sheenColor: new THREE.Color('#3b3a50')
  });

  // Piernas (modo sentado — formas orgánicas suaves)
  const seatedLegs = new THREE.Group();
  [-0.13, 0.13].forEach((lx) => {
    const thigh = makeShadowMesh(new THREE.CapsuleGeometry(0.095, 0.28, 10, 16), pantsMat);
    thigh.rotation.x = Math.PI / 2;
    thigh.position.set(lx, 0.08, -0.16);
    seatedLegs.add(thigh);
    const calf = makeShadowMesh(new THREE.CapsuleGeometry(0.08, 0.26, 10, 16), pantsMat);
    calf.position.set(lx, -0.14, -0.34);
    seatedLegs.add(calf);
  });
  avatar.add(seatedLegs);

  // Piernas articuladas (modo caminar / interactuar de pie)
  const standingLegs = new THREE.Group();
  standingLegs.visible = false;
  const leftLegPivot = new THREE.Group();
  leftLegPivot.position.set(-0.12, 0.06, 0);
  const leftLegMesh = makeShadowMesh(new THREE.CapsuleGeometry(0.082, 0.46, 10, 16), pantsMat);
  leftLegMesh.position.y = -0.31;
  leftLegPivot.add(leftLegMesh);
  standingLegs.add(leftLegPivot);

  const rightLegPivot = new THREE.Group();
  rightLegPivot.position.set(0.12, 0.06, 0);
  const rightLegMesh = makeShadowMesh(new THREE.CapsuleGeometry(0.082, 0.46, 10, 16), pantsMat);
  rightLegMesh.position.y = -0.31;
  rightLegPivot.add(rightLegMesh);
  standingLegs.add(rightLegPivot);
  avatar.add(standingLegs);

  // Torso pivot (gira levemente hacia la pantalla seleccionada)
  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 0.16, 0);
  avatar.add(torsoPivot);

  const torso = makeShadowMesh(new THREE.CapsuleGeometry(0.21, 0.3, 12, 20), jacketMat);
  torso.scale.set(1.16, 1.0, 0.72);
  torso.position.y = 0.28;
  torsoPivot.add(torso);

  // Cuello y franja neón
  const neck = makeShadowMesh(new THREE.CylinderGeometry(0.075, 0.09, 0.14, 16), skinMat);
  neck.position.set(0, 0.56, -0.01);
  torsoPivot.add(neck);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.36, 0.04), accentMat);
  stripe.position.set(0, 0.3, -0.155);
  torsoPivot.add(stripe);

  // Cabeza esculpida
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.62, -0.02);
  torsoPivot.add(headPivot);

  const head = makeShadowMesh(new THREE.SphereGeometry(0.185, 24, 24), skinMat);
  head.scale.set(0.95, 1.08, 1.0);
  head.position.y = 0.15;
  headPivot.add(head);

  const hairTop = makeShadowMesh(new THREE.SphereGeometry(0.195, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat);
  hairTop.position.set(0, 0.185, 0.01);
  hairTop.rotation.x = 0.25;
  headPivot.add(hairTop);

  // Auriculares de estudio con aro neón
  const band = makeShadowMesh(
    new THREE.TorusGeometry(0.2, 0.018, 10, 24, Math.PI),
    sharedMaterials.darkMetal
  );
  band.position.set(0, 0.18, 0);
  headPivot.add(band);

  [-0.195, 0.195].forEach((hx) => {
    const cup = makeShadowMesh(new THREE.CylinderGeometry(0.068, 0.068, 0.055, 16), sharedMaterials.darkMetal);
    cup.rotation.z = Math.PI / 2;
    cup.position.set(hx, 0.15, 0);
    headPivot.add(cup);

    const cupGlow = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.008, 8, 18), accentMat);
    cupGlow.rotation.y = Math.PI / 2;
    cupGlow.position.set(hx + (hx > 0 ? 0.03 : -0.03), 0.15, 0);
    headPivot.add(cupGlow);
  });

  // Brazos (modo sentado — hacia el teclado)
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.27, 0.44, -0.02);
  const leftMesh = makeShadowMesh(new THREE.CapsuleGeometry(0.068, 0.34, 10, 16), jacketMat);
  leftMesh.rotation.x = Math.PI / 2 - 0.18;
  leftMesh.position.set(0.04, -0.08, -0.2);
  leftArm.add(leftMesh);
  const leftHand = makeShadowMesh(new THREE.SphereGeometry(0.055, 12, 12), skinMat);
  leftHand.position.set(0.05, -0.11, -0.4);
  leftArm.add(leftHand);
  torsoPivot.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.27, 0.44, -0.02);
  const rightMesh = makeShadowMesh(new THREE.CapsuleGeometry(0.068, 0.34, 10, 16), jacketMat);
  rightMesh.rotation.x = Math.PI / 2 - 0.18;
  rightMesh.position.set(-0.04, -0.08, -0.2);
  rightArm.add(rightMesh);
  const rightHand = makeShadowMesh(new THREE.SphereGeometry(0.055, 12, 12), skinMat);
  rightHand.position.set(-0.05, -0.11, -0.4);
  rightArm.add(rightHand);
  torsoPivot.add(rightArm);

  // Brazos articulados (modo caminar / interactuar de pie)
  const leftStandArm = new THREE.Group();
  leftStandArm.position.set(-0.32, 0.46, 0);
  leftStandArm.visible = false;
  const leftStandMesh = makeShadowMesh(new THREE.CapsuleGeometry(0.064, 0.36, 10, 16), jacketMat);
  leftStandMesh.position.y = -0.2;
  leftStandArm.add(leftStandMesh);
  torsoPivot.add(leftStandArm);

  const rightStandArm = new THREE.Group();
  rightStandArm.position.set(0.32, 0.46, 0);
  rightStandArm.visible = false;
  const rightStandMesh = makeShadowMesh(new THREE.CapsuleGeometry(0.064, 0.36, 10, 16), jacketMat);
  rightStandMesh.position.y = -0.2;
  rightStandArm.add(rightStandMesh);
  torsoPivot.add(rightStandArm);

  soloAvatar = {
    root: avatar,
    torsoPivot,
    headPivot,
    leftArm,
    rightArm,
    leftStandArm,
    rightStandArm,
    seatedLegs,
    standingLegs,
    leftLegPivot,
    rightLegPivot,
    homePos: new THREE.Vector3(pos[0], pos[1], 1.05 + pos[2]),
    standY: 0.6,
    mode: 'seated', // 'seated' | 'walking' | 'interacting' | 'returning'
    waypoints: [],
    currentWaypointIdx: 0,
    interactLookAt: null,
    interactKind: 'inspect',
    currentRootYaw: 0,
    targetYaw: 0,
    currentYaw: 0
  };

  return avatar;
}

/* ==========================================================================
   MASCOTAS DE LA OFICINA: PERRO Y GATO LOW-POLY
   ========================================================================== */

function buildOfficeDog(spec, activityData) {
  const c = spec?.colores || {
    pelajePrincipal: '#f2f0ea',
    pelajePecho: '#f7f5f0',
    manchasCabeza: '#8f4d28',
    hocico: '#f0eee8',
    nariz: '#181514',
    orejas: '#6a371d',
    ojos: '#12100f',
    collar: '#00f0ff',
    cama: '#1b2640',
    camaBorde: '#00f0ff'
  };
  const loc = spec?.ubicacion || { posicion: [3.55, 0, 2.75], rotacionY: -0.78 };

  const group = new THREE.Group();
  group.position.set(loc.posicion[0], loc.posicion[1], loc.posicion[2]);
  group.rotation.y = loc.rotacionY;

  // Cama circular afelpada con ribete neón
  const bed = makeShadowMesh(
    new THREE.CylinderGeometry(0.68, 0.75, 0.14, 32),
    new THREE.MeshPhysicalMaterial({
      color: c.cama,
      roughness: 0.85,
      sheen: 0.75,
      sheenRoughness: 0.7,
      sheenColor: new THREE.Color('#3a528c')
    })
  );
  bed.position.y = 0.07;
  group.add(bed);

  const bedRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.66, 0.028, 12, 40),
    new THREE.MeshBasicMaterial({ color: c.camaBorde, transparent: true, opacity: 0.82 })
  );
  bedRim.rotation.x = Math.PI / 2;
  bedRim.position.y = 0.14;
  group.add(bedRim);

  const furMat = new THREE.MeshPhysicalMaterial({
    color: c.pelajePrincipal,
    roughness: 0.8,
    sheen: 0.78,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color('#ffffff')
  });
  const chestMat = new THREE.MeshPhysicalMaterial({
    color: c.pelajePecho,
    roughness: 0.82,
    sheen: 0.72,
    sheenColor: new THREE.Color('#ffffff')
  });
  const patchMat = new THREE.MeshPhysicalMaterial({
    color: c.manchasCabeza || '#8f4d28',
    roughness: 0.8,
    sheen: 0.65,
    sheenColor: new THREE.Color('#d49663')
  });
  const earMat = new THREE.MeshPhysicalMaterial({
    color: c.orejas,
    roughness: 0.84,
    sheen: 0.6,
    sheenColor: new THREE.Color('#c78556')
  });
  const darkMat = new THREE.MeshPhysicalMaterial({
    color: c.nariz,
    roughness: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.12
  });
  const snoutShadeMat = new THREE.MeshStandardMaterial({ color: '#d8d5cf', roughness: 0.8 });
  const eyeMat = new THREE.MeshPhysicalMaterial({
    color: c.ojos,
    roughness: 0.05,
    clearcoat: 1.0,
    metalness: 0.15
  });
  const glintMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const collarMat = new THREE.MeshStandardMaterial({
    color: c.collar,
    emissive: c.collar,
    emissiveIntensity: 1.25
  });

  const bodyPivot = new THREE.Group();
  bodyPivot.position.y = 0.14;
  group.add(bodyPivot);

  // Cuerpo sentado suave (blanco como Sanji)
  const body = makeShadowMesh(new THREE.CapsuleGeometry(0.2, 0.34, 14, 24), furMat);
  body.rotation.x = -0.35 + Math.PI / 2;
  body.position.set(0, 0.28, -0.04);
  bodyPivot.add(body);

  const chest = makeShadowMesh(new THREE.SphereGeometry(0.185, 18, 18), chestMat);
  chest.scale.set(0.85, 1.15, 0.66);
  chest.position.set(0, 0.31, 0.19);
  bodyPivot.add(chest);

  // Mancha marrón característica en el muslo trasero derecho
  const hipPatch = makeShadowMesh(new THREE.SphereGeometry(0.135, 16, 16), patchMat);
  hipPatch.scale.set(0.62, 0.9, 1.15);
  hipPatch.position.set(-0.15, 0.22, -0.17);
  bodyPivot.add(hipPatch);

  // Patas delanteras y traseras redondeadas
  [-0.135, 0.135].forEach((px) => {
    const frontLeg = makeShadowMesh(new THREE.CapsuleGeometry(0.058, 0.24, 10, 16), furMat);
    frontLeg.position.set(px, 0.18, 0.2);
    bodyPivot.add(frontLeg);

    const backHaunch = makeShadowMesh(new THREE.SphereGeometry(0.13, 14, 14), furMat);
    backHaunch.scale.set(0.76, 0.88, 1.2);
    backHaunch.position.set(px * 1.15, 0.125, -0.15);
    bodyPivot.add(backHaunch);
  });

  // Collar neón
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.028, 10, 24), collarMat);
  collar.rotation.x = Math.PI / 2 - 0.15;
  collar.position.set(0, 0.51, 0.16);
  bodyPivot.add(collar);

  // Cabeza pivot (máscara marrón castaño dividida por franja blanca central)
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.57, 0.18);
  bodyPivot.add(headPivot);

  const head = makeShadowMesh(new THREE.SphereGeometry(0.195, 24, 24), furMat);
  head.scale.set(0.98, 0.92, 1.02);
  head.position.y = 0.14;
  headPivot.add(head);

  [-0.095, 0.095].forEach((mx) => {
    const mask = makeShadowMesh(new THREE.SphereGeometry(0.118, 16, 16), patchMat);
    mask.scale.set(0.78, 1.02, 1.15);
    mask.position.set(mx, 0.165, 0.032);
    headPivot.add(mask);
  });

  // Franja blanca central entre las manchas marrones
  const blaze = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.16, 8, 14), chestMat);
  blaze.position.set(0, 0.185, 0.135);
  blaze.rotation.x = -0.35;
  headPivot.add(blaze);

  // Hocico blanco alargado y fino tipo terrier
  const muzzle = makeShadowMesh(new THREE.SphereGeometry(0.11, 16, 16), chestMat);
  muzzle.scale.set(0.9, 0.68, 1.32);
  muzzle.position.set(0, 0.085, 0.22);
  headPivot.add(muzzle);

  const muzzleTip = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 12), snoutShadeMat);
  muzzleTip.scale.set(1.0, 0.68, 0.85);
  muzzleTip.position.set(0, 0.075, 0.315);
  headPivot.add(muzzleTip);

  const nose = makeShadowMesh(new THREE.SphereGeometry(0.048, 12, 12), darkMat);
  nose.scale.set(1.15, 0.78, 0.88);
  nose.position.set(0, 0.118, 0.345);
  headPivot.add(nose);

  [-0.088, 0.088].forEach((ex) => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.036, 14, 14), eyeMat);
    eye.position.set(ex, 0.188, 0.175);
    headPivot.add(eye);

    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 8), glintMat);
    glint.position.set(ex + 0.012, 0.2, 0.205);
    headPivot.add(glint);
  });

  // Orejas oscuras semi-caídas hacia los lados (estilo terrier de Sanji)
  [-0.21, 0.21].forEach((ex) => {
    const ear = makeShadowMesh(new THREE.CapsuleGeometry(0.052, 0.11, 8, 14), earMat);
    ear.scale.set(1.0, 0.72, 0.9);
    ear.position.set(ex, 0.22, 0.01);
    ear.rotation.z = ex < 0 ? 1.1 : -1.1;
    ear.rotation.y = ex < 0 ? -0.18 : 0.18;
    headPivot.add(ear);
  });

  // Cola pivot (blanca erguida hacia arriba)
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.24, -0.33);
  bodyPivot.add(tailPivot);

  const tail = makeShadowMesh(new THREE.CapsuleGeometry(0.045, 0.24, 8, 14), furMat);
  tail.position.set(0, 0.16, -0.06);
  tail.rotation.x = -0.32;
  tailPivot.add(tail);

  // Hitbox interactivo para Sanji
  const hitbox = new THREE.Mesh(
    new THREE.BoxGeometry(1.42, 1.15, 1.42),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitbox.position.y = 0.56;
  hitbox.userData.activityId = 'sanji';
  group.add(hitbox);
  interactiveMeshes.push(hitbox);

  officeDog = {
    group,
    bodyPivot,
    headPivot,
    tailPivot,
    spec
  };

  if (activityData) {
    activitiesMap.set('sanji', {
      data: activityData,
      object: group,
      focusPos: new THREE.Vector3(6.6, 3.1, 6.2),
      focusTarget: new THREE.Vector3(3.65, 0.55, 2.75),
      focusZoom: 2.55,
      rimMat: bedRim.material,
      baseOpacity: 0.75
    });
  }

  scene.add(group);
}

function buildOfficeCat(spec, activityData) {
  const c = spec?.colores || {
    pelajePrincipal: '#f4a62a',
    pelajeOscuro: '#d97706',
    pelajePecho: '#fff7e6',
    orejasInterior: '#f4b6ad',
    ojos: '#a4c67d',
    nariz: '#d9826c',
    collar: '#c77dff',
    cojin: '#1d1b38',
    cojinBorde: '#c77dff'
  };
  const loc = spec?.ubicacion || { posicion: [-3.65, 0, 2.65], rotacionY: 0.68 };

  const group = new THREE.Group();
  group.position.set(loc.posicion[0], loc.posicion[1], loc.posicion[2]);
  group.rotation.y = loc.rotacionY;

  // Cojín afelpado con borde violeta neón
  const cushion = makeShadowMesh(
    new THREE.CylinderGeometry(0.54, 0.6, 0.14, 28),
    new THREE.MeshPhysicalMaterial({
      color: c.cojin,
      roughness: 0.85,
      sheen: 0.78,
      sheenRoughness: 0.65,
      sheenColor: new THREE.Color('#6a4c93')
    })
  );
  cushion.position.y = 0.07;
  group.add(cushion);

  const cushionRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.52, 0.024, 12, 36),
    new THREE.MeshBasicMaterial({ color: c.cojinBorde, transparent: true, opacity: 0.82 })
  );
  cushionRim.rotation.x = Math.PI / 2;
  cushionRim.position.y = 0.14;
  group.add(cushionRim);

  const furMat = new THREE.MeshPhysicalMaterial({
    color: c.pelajePrincipal,
    roughness: 0.76,
    sheen: 0.85,
    sheenRoughness: 0.58,
    sheenColor: new THREE.Color('#ffd485')
  });
  const stripeMat = new THREE.MeshPhysicalMaterial({
    color: c.pelajeOscuro || '#d97706',
    roughness: 0.78,
    sheen: 0.65,
    sheenColor: new THREE.Color('#f59e0b')
  });
  const chestMat = new THREE.MeshPhysicalMaterial({
    color: c.pelajePecho,
    roughness: 0.82,
    sheen: 0.72,
    sheenColor: new THREE.Color('#ffffff')
  });
  const innerEarMat = new THREE.MeshStandardMaterial({
    color: c.orejasInterior,
    roughness: 0.6
  });
  const eyeMat = new THREE.MeshPhysicalMaterial({
    color: c.ojos,
    roughness: 0.05,
    clearcoat: 1.0,
    metalness: 0.1
  });
  const noseMat = new THREE.MeshPhysicalMaterial({ color: c.nariz, roughness: 0.25, clearcoat: 0.85 });
  const glintMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const collarMat = new THREE.MeshStandardMaterial({
    color: c.collar,
    emissive: c.collar,
    emissiveIntensity: 1.25
  });

  const bodyPivot = new THREE.Group();
  bodyPivot.position.y = 0.14;
  group.add(bodyPivot);

  // Cuerpo estilizado sentado (lomo naranja atigrado como Bingo)
  const body = makeShadowMesh(new THREE.CapsuleGeometry(0.14, 0.22, 14, 22), furMat);
  body.position.set(0, 0.22, -0.02);
  body.rotation.x = -0.14;
  bodyPivot.add(body);

  // Franjas suaves atigradas en el lomo
  [-0.06, 0.04].forEach((sz) => {
    const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.132, 0.016, 8, 18, Math.PI), stripeMat);
    stripe.position.set(0, 0.26, sz - 0.02);
    stripe.rotation.y = Math.PI / 2;
    bodyPivot.add(stripe);
  });

  // Pecho y vientre blanco crema
  const chest = makeShadowMesh(new THREE.SphereGeometry(0.12, 16, 16), chestMat);
  chest.scale.set(0.84, 1.18, 0.62);
  chest.position.set(0, 0.22, 0.105);
  bodyPivot.add(chest);

  // Patitas delanteras blancas redondeadas
  [-0.075, 0.075].forEach((px) => {
    const leg = makeShadowMesh(new THREE.CapsuleGeometry(0.042, 0.15, 8, 14), chestMat);
    leg.position.set(px, 0.12, 0.11);
    bodyPivot.add(leg);

    const paw = makeShadowMesh(new THREE.SphereGeometry(0.048, 10, 10), chestMat);
    paw.scale.set(0.95, 0.6, 1.15);
    paw.position.set(px, 0.03, 0.14);
    bodyPivot.add(paw);
  });

  // Collar neón
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.022, 10, 22), collarMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 0.375, 0.02);
  bodyPivot.add(collar);

  // Cabeza pivot (naranja atigrado arriba + mejillas/hocico blanco crema)
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.42, 0.05);
  bodyPivot.add(headPivot);

  const head = makeShadowMesh(new THREE.SphereGeometry(0.158, 22, 22), furMat);
  head.scale.set(1.06, 0.92, 0.96);
  head.position.y = 0.11;
  headPivot.add(head);

  const cheek = makeShadowMesh(new THREE.SphereGeometry(0.095, 16, 16), chestMat);
  cheek.scale.set(1.08, 0.62, 0.85);
  cheek.position.set(0, 0.068, 0.095);
  headPivot.add(cheek);

  const foreheadMark = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 10), stripeMat);
  foreheadMark.scale.set(1.2, 0.7, 0.4);
  foreheadMark.position.set(0, 0.185, 0.12);
  headPivot.add(foreheadMark);

  // Orejas puntiagudas naranjas con interior rosado suave
  [-0.095, 0.095].forEach((ex) => {
    const ear = makeShadowMesh(new THREE.ConeGeometry(0.064, 0.145, 16), furMat);
    ear.position.set(ex, 0.255, 0);
    ear.rotation.z = ex < 0 ? 0.18 : -0.18;
    headPivot.add(ear);

    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.095, 12), innerEarMat);
    inner.position.set(ex, 0.245, 0.028);
    inner.rotation.z = ex < 0 ? 0.18 : -0.18;
    headPivot.add(inner);
  });

  // Ojos verde amarillento con brillo especular
  [-0.065, 0.065].forEach((ex) => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 12), eyeMat);
    eye.position.set(ex, 0.132, 0.135);
    headPivot.add(eye);

    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.009, 8, 8), glintMat);
    glint.position.set(ex + 0.01, 0.144, 0.16);
    headPivot.add(glint);
  });

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 10), noseMat);
  nose.scale.set(1.2, 0.8, 0.8);
  nose.position.set(0, 0.088, 0.155);
  headPivot.add(nose);

  // Cola larga erguida naranja atigrada
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.12, -0.16);
  bodyPivot.add(tailPivot);

  const tailSeg1 = makeShadowMesh(new THREE.CapsuleGeometry(0.035, 0.24, 8, 12), furMat);
  tailSeg1.position.set(0, 0.14, -0.05);
  tailSeg1.rotation.x = -0.36;
  tailPivot.add(tailSeg1);

  const tailSeg2 = makeShadowMesh(new THREE.CapsuleGeometry(0.03, 0.19, 8, 12), stripeMat);
  tailSeg2.position.set(0, 0.34, -0.1);
  tailSeg2.rotation.x = 0.24;
  tailPivot.add(tailSeg2);

  // Hitbox interactivo para Bingo
  const hitbox = new THREE.Mesh(
    new THREE.BoxGeometry(1.18, 1.05, 1.18),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitbox.position.y = 0.52;
  hitbox.userData.activityId = 'bingo';
  group.add(hitbox);
  interactiveMeshes.push(hitbox);

  officeCat = {
    group,
    bodyPivot,
    headPivot,
    tailPivot,
    spec
  };

  if (activityData) {
    activitiesMap.set('bingo', {
      data: activityData,
      object: group,
      focusPos: new THREE.Vector3(-0.2, 3.0, 6.2),
      focusTarget: new THREE.Vector3(-3.4, 0.52, 2.65),
      focusZoom: 2.65,
      rimMat: cushionRim.material,
      baseOpacity: 0.75
    });
  }

  scene.add(group);
}

/* ==========================================================================
   DIORAMA: PISO ELEVADO, PAREDES CORTADAS Y LOGO CLÚSTER
   ========================================================================== */

function buildDioramaBase() {
  const diorama = new THREE.Group();

  // Plataforma elevada (12 x 12)
  const deckGeo = new THREE.BoxGeometry(12, 0.6, 12);
  const floorGridTex = createFloorGridTexture();
  const topMat = new THREE.MeshPhysicalMaterial({
    map: floorGridTex,
    bumpMap: concreteBumpTex,
    bumpScale: 0.014,
    roughnessMap: floorRoughnessTex,
    roughness: 0.44,
    metalness: 0.32,
    clearcoat: 0.42,
    clearcoatRoughness: 0.28
  });
  const sideMat = new THREE.MeshStandardMaterial({
    color: '#0e1424',
    roughness: 0.45,
    metalness: 0.72
  });

  const deck = new THREE.Mesh(deckGeo, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]);
  deck.position.y = -0.3;
  deck.receiveShadow = true;
  deck.castShadow = true;
  diorama.add(deck);

  const subPlinth = makeShadowMesh(
    new THREE.BoxGeometry(12.6, 0.36, 12.6),
    new THREE.MeshStandardMaterial({ color: '#090d19', roughness: 0.55, metalness: 0.8 }),
    true,
    true
  );
  subPlinth.position.y = -0.78;
  diorama.add(subPlinth);

  // Bordes neón
  const edgeMat = new THREE.MeshBasicMaterial({ color: '#00f0ff', transparent: true, opacity: 0.55 });
  const frontEdge = new THREE.Mesh(new THREE.BoxGeometry(12.06, 0.045, 0.05), edgeMat);
  frontEdge.position.set(0, -0.02, 6.02);
  diorama.add(frontEdge);

  const rightEdge = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.045, 12.06), edgeMat);
  rightEdge.position.set(6.02, -0.02, 0);
  diorama.add(rightEdge);

  // Paredes cortadas traseras (L)
  const wallHeight = 5.2;
  const wallThick = 0.35;

  const backWall = makeShadowMesh(new THREE.BoxGeometry(12, wallHeight, wallThick), sharedMaterials.wallMat);
  backWall.position.set(0, wallHeight / 2, -6 + wallThick / 2);
  diorama.add(backWall);

  const leftWall = makeShadowMesh(new THREE.BoxGeometry(wallThick, wallHeight, 12), sharedMaterials.wallMat);
  leftWall.position.set(-6 + wallThick / 2, wallHeight / 2, 0);
  diorama.add(leftWall);

  const capBack = makeShadowMesh(new THREE.BoxGeometry(12.04, 0.14, wallThick + 0.08), sharedMaterials.wallTrim);
  capBack.position.set(0, wallHeight + 0.05, -6 + wallThick / 2);
  diorama.add(capBack);

  const capLeft = makeShadowMesh(new THREE.BoxGeometry(wallThick + 0.08, 0.14, 12.04), sharedMaterials.wallTrim);
  capLeft.position.set(-6 + wallThick / 2, wallHeight + 0.05, 0);
  diorama.add(capLeft);

  // Pared izquierda: Monitor Sísmico animado (proyecto de EhYenma) + Frase pintada de Ortuño Mató
  const mapFrame = makeShadowMesh(new THREE.BoxGeometry(0.14, 2.88, 5.02), sharedMaterials.darkMetal);
  mapFrame.position.set(-5.57, 2.95, -2.55);
  diorama.add(mapFrame);

  const mapBezel = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 2.92, 5.06),
    new THREE.MeshBasicMaterial({ color: '#ff4d6d', transparent: true, opacity: 0.24 })
  );
  mapBezel.position.set(-5.58, 2.95, -2.55);
  diorama.add(mapBezel);

  seismicMonitor = createSeismicMonitorCanvas();
  const seismicMat = new THREE.MeshStandardMaterial({
    map: seismicMonitor.texture,
    emissive: new THREE.Color('#ffffff'),
    emissiveMap: seismicMonitor.texture,
    emissiveIntensity: 0.62,
    roughness: 0.24
  });
  const seismicScreen = new THREE.Mesh(new THREE.PlaneGeometry(4.78, 2.68), seismicMat);
  seismicScreen.rotation.y = Math.PI / 2;
  seismicScreen.position.set(-5.49, 2.95, -2.55);
  diorama.add(seismicScreen);

  // Hitbox interactivo para el Monitor Sísmico
  const seismicHitbox = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 2.88, 4.98),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  seismicHitbox.position.set(-5.48, 2.95, -2.55);
  seismicHitbox.userData.activityId = 'monitor-sismico';
  diorama.add(seismicHitbox);
  interactiveMeshes.push(seismicHitbox);

  // Mural pintado directamente en la pared (en el lugar del televisor, +50% tamaño) — Frase de Ortuño Mató (La Guaira)
  const muralTex = createOrtunoMatoMuralTexture();
  const muralMat = new THREE.MeshStandardMaterial({
    map: muralTex,
    transparent: true,
    roughness: 0.92,
    metalness: 0.02,
    depthWrite: false,
    emissive: new THREE.Color('#dbe7ff'),
    emissiveMap: muralTex,
    emissiveIntensity: 0.36
  });
  const muralPlane = new THREE.Mesh(new THREE.PlaneGeometry(5.475, 2.52), muralMat);
  muralPlane.rotation.y = Math.PI / 2;
  muralPlane.position.set(-5.635, 3.05, 2.86);
  diorama.add(muralPlane);

  // Franjas neón inferiores en las paredes
  const wallGlowCyan = new THREE.Mesh(
    new THREE.BoxGeometry(11.4, 0.05, 0.05),
    new THREE.MeshBasicMaterial({ color: '#00f0ff' })
  );
  wallGlowCyan.position.set(0, 0.18, -5.62);
  diorama.add(wallGlowCyan);

  const wallGlowOrange = new THREE.Mesh(
    new THREE.BoxGeometry(0.05, 0.05, 11.4),
    new THREE.MeshBasicMaterial({ color: '#c77dff' })
  );
  wallGlowOrange.position.set(-5.62, 0.18, 0);
  diorama.add(wallGlowOrange);

  // Logo CLÚSTER transparente en la pared trasera (alto y visible sobre las pantallas)
  const textureLoader = new THREE.TextureLoader();
  const logoTex = textureLoader.load('./Cluster/logo-cluster.png');
  logoTex.colorSpace = THREE.SRGBColorSpace;
  logoTex.anisotropy = 4;

  const logoMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(3.25, 3.25),
    new THREE.MeshBasicMaterial({
      map: logoTex,
      transparent: true,
      depthWrite: false
    })
  );
  logoMesh.position.set(0, 3.35, -5.58);
  diorama.add(logoMesh);

  // Mural de petroglifos venezolanos en la esquina trasera derecha (detrás de la mochila de senderismo)
  const petroTex = createVenezuelanPetroglyphsTexture();
  const petroMat = new THREE.MeshStandardMaterial({
    map: petroTex,
    transparent: true,
    roughness: 0.25,
    metalness: 0.08,
    depthWrite: false,
    emissive: new THREE.Color('#ffffff'),
    emissiveMap: petroTex,
    emissiveIntensity: 0.95
  });
  const petroPlane = new THREE.Mesh(new THREE.PlaneGeometry(2.28, 3.04), petroMat);
  petroPlane.position.set(4.72, 3.08, -5.63);
  diorama.add(petroPlane);

  // Hitbox interactivo sobre el mural de petroglifos
  const petroHitbox = new THREE.Mesh(
    new THREE.BoxGeometry(2.38, 2.7, 0.25),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  petroHitbox.position.set(4.72, 3.18, -5.56);
  petroHitbox.userData.activityId = 'petroglifos';
  diorama.add(petroHitbox);
  interactiveMeshes.push(petroHitbox);

  // Cuadro adaptado estéticamente de Búnker Digital 4.0 (esquina trasera izquierda, sobre el estante en L)
  const bunkerCanvas = document.createElement('canvas');
  bunkerCanvas.width = 768;
  bunkerCanvas.height = 1024;
  const bctx = bunkerCanvas.getContext('2d');
  const bunkerTex = new THREE.CanvasTexture(bunkerCanvas);
  bunkerTex.colorSpace = THREE.SRGBColorSpace;
  bunkerTex.anisotropy = 4;

  function renderBunkerFrame(sourceImg) {
    const W = bunkerCanvas.width;
    const H = bunkerCanvas.height;

    // Fondo oscuro estilo CLÚSTER
    const bg = bctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#071121');
    bg.addColorStop(1, '#0d1930');
    bctx.fillStyle = bg;
    bctx.fillRect(0, 0, W, H);

    // Recortar el marco de madera antiguo y la pared gris externa de la imagen original
    if (sourceImg) {
      const sx = sourceImg.width * 0.195;
      const sy = sourceImg.height * 0.17;
      const sw = sourceImg.width * 0.61;
      const sh = sourceImg.height * 0.66;
      bctx.save();
      bctx.beginPath();
      bctx.roundRect(34, 34, W - 68, H - 150, 16);
      bctx.clip();
      bctx.drawImage(sourceImg, sx, sy, sw, sh, 34, 34, W - 68, H - 150);

      // Gradación de color cyberpunk (integrar con la paleta azul/cian/menta/violeta del cuarto)
      bctx.fillStyle = 'rgba(0, 22, 48, 0.32)';
      bctx.fillRect(34, 34, W - 68, H - 150);

      const tint = bctx.createLinearGradient(34, 34, W - 34, H - 116);
      tint.addColorStop(0, 'rgba(0, 240, 255, 0.22)');
      tint.addColorStop(0.5, 'rgba(199, 125, 255, 0.08)');
      tint.addColorStop(1, 'rgba(0, 245, 196, 0.24)');
      bctx.globalCompositeOperation = 'screen';
      bctx.fillStyle = tint;
      bctx.fillRect(34, 34, W - 68, H - 150);
      bctx.globalCompositeOperation = 'source-over';

      // Scanlines sutiles
      bctx.fillStyle = 'rgba(0, 240, 255, 0.045)';
      for (let y = 34; y < H - 116; y += 6) {
        bctx.fillRect(34, y, W - 68, 2);
      }

      // Viñeta oscura en bordes internos
      const vig = bctx.createRadialGradient(W / 2, H * 0.44, W * 0.2, W / 2, H * 0.44, W * 0.65);
      vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vig.addColorStop(1, 'rgba(4, 10, 22, 0.56)');
      bctx.fillStyle = vig;
      bctx.fillRect(34, 34, W - 68, H - 150);

      // Brillo e iluminación neón en las pastillas roja y azul
      function drawPillGlow(px, py, coreCol, midCol, outerCol) {
        bctx.save();
        bctx.globalCompositeOperation = 'screen';

        // Halo amplio reflejándose sobre la palma y los dedos
        const wide = bctx.createRadialGradient(px, py, 4, px, py, 118);
        wide.addColorStop(0, midCol);
        wide.addColorStop(0.45, outerCol);
        wide.addColorStop(1, 'rgba(0, 0, 0, 0)');
        bctx.fillStyle = wide;
        bctx.beginPath();
        bctx.arc(px, py, 118, 0, Math.PI * 2);
        bctx.fill();

        // Resplandor concentrado alrededor de la cápsula
        const tight = bctx.createRadialGradient(px, py, 2, px, py, 42);
        tight.addColorStop(0, '#ffffff');
        tight.addColorStop(0.32, coreCol);
        tight.addColorStop(1, 'rgba(0, 0, 0, 0)');
        bctx.fillStyle = tight;
        bctx.beginPath();
        bctx.arc(px, py, 42, 0, Math.PI * 2);
        bctx.fill();

        bctx.restore();
      }

      const drawW = W - 68;
      const drawH = H - 150;
      const redX = 34 + 0.307 * drawW;
      const redY = 34 + 0.841 * drawH;
      const blueX = 34 + 0.602 * drawW;
      const blueY = 34 + 0.841 * drawH;

      drawPillGlow(redX, redY, '#ff2e55', 'rgba(255, 59, 85, 0.72)', 'rgba(255, 30, 66, 0.22)');
      drawPillGlow(blueX, blueY, '#00f0ff', 'rgba(0, 224, 255, 0.72)', 'rgba(0, 174, 255, 0.22)');

      bctx.restore();
    }

    // Borde interior luminoso
    bctx.strokeStyle = 'rgba(0, 245, 196, 0.72)';
    bctx.lineWidth = 4;
    bctx.beginPath();
    bctx.roundRect(34, 34, W - 68, H - 150, 16);
    bctx.stroke();

    // Esquinas neón tipo HUD (cian y menta)
    const drawCorner = (x, y, dx, dy, col) => {
      bctx.strokeStyle = col;
      bctx.lineWidth = 7;
      bctx.lineCap = 'round';
      bctx.beginPath();
      bctx.moveTo(x + dx * 44, y);
      bctx.lineTo(x, y);
      bctx.lineTo(x, y + dy * 44);
      bctx.stroke();
    };
    drawCorner(18, 18, 1, 1, '#00f0ff');
    drawCorner(W - 18, 18, -1, 1, '#c77dff');
    drawCorner(18, H - 100, 1, -1, '#00f5c4');
    drawCorner(W - 18, H - 100, -1, -1, '#ff9f1c');

    // Placa inferior integrada
    bctx.fillStyle = 'rgba(6, 14, 28, 0.92)';
    bctx.beginPath();
    bctx.roundRect(34, H - 96, W - 68, 72, 12);
    bctx.fill();
    bctx.strokeStyle = 'rgba(0, 240, 255, 0.45)';
    bctx.lineWidth = 2.5;
    bctx.stroke();

    bctx.textAlign = 'center';
    bctx.fillStyle = '#00f5c4';
    bctx.font = '700 32px "Space Grotesk", sans-serif';
    bctx.fillText('BÚNKER DIGITAL 4.0', W / 2, H - 56);
    bctx.fillStyle = '#9db2d1';
    bctx.font = '600 17px "JetBrains Mono", monospace';
    bctx.fillText('CASA MATRIZ  ·  ORIGEN CLÚSTER', W / 2, H - 34);

    bunkerTex.needsUpdate = true;
  }

  renderBunkerFrame(null);
  const bunkerImg = new Image();
  bunkerImg.crossOrigin = 'anonymous';
  bunkerImg.onload = () => renderBunkerFrame(bunkerImg);
  bunkerImg.src = './decoracion/bunker-digital-40/bunker-digital-40.jpeg';

  const bunkerFrame = makeShadowMesh(new THREE.BoxGeometry(1.68, 2.22, 0.1), sharedMaterials.darkMetal);
  bunkerFrame.position.set(-4.55, 3.12, -5.6);
  diorama.add(bunkerFrame);

  const bunkerBezel = new THREE.Mesh(
    new THREE.BoxGeometry(1.74, 2.28, 0.06),
    new THREE.MeshBasicMaterial({ color: '#00f5c4', transparent: true, opacity: 0.36 })
  );
  bunkerBezel.position.set(-4.55, 3.12, -5.61);
  diorama.add(bunkerBezel);

  const bunkerArt = new THREE.Mesh(
    new THREE.PlaneGeometry(1.56, 2.08),
    new THREE.MeshStandardMaterial({
      map: bunkerTex,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: bunkerTex,
      emissiveIntensity: 0.58,
      roughness: 0.28
    })
  );
  bunkerArt.position.set(-4.55, 3.12, -5.545);
  diorama.add(bunkerArt);

  const bunkerLight = new THREE.PointLight('#00f5c4', 0.9, 3.2, 2);
  bunkerLight.position.set(-4.55, 3.12, -5.05);
  diorama.add(bunkerLight);

  const bunkerHitbox = new THREE.Mesh(
    new THREE.BoxGeometry(1.8, 2.32, 0.3),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  bunkerHitbox.position.set(-4.55, 3.12, -5.5);
  bunkerHitbox.userData.activityId = 'bunker-digital';
  diorama.add(bunkerHitbox);
  interactiveMeshes.push(bunkerHitbox);

  // Monitores verticales a ambos lados del logo CLÚSTER
  [
    { x: -2.75, side: 'left', color: '#00f0ff', phase: 0.4 },
    { x: 2.75, side: 'right', color: '#c77dff', phase: 1.9 }
  ].forEach((m) => {
    const vFrame = makeShadowMesh(new THREE.BoxGeometry(1.38, 2.48, 0.1), sharedMaterials.darkMetal);
    vFrame.position.set(m.x, 3.22, -5.56);
    diorama.add(vFrame);

    const vBezel = new THREE.Mesh(
      new THREE.BoxGeometry(1.42, 0.04, 0.115),
      new THREE.MeshBasicMaterial({ color: m.color })
    );
    vBezel.position.set(m.x, 4.46, -5.56);
    diorama.add(vBezel);

    const vBezelBottom = vBezel.clone();
    vBezelBottom.position.y = 1.98;
    diorama.add(vBezelBottom);

    const vTex = createVerticalMonitorTexture(m.side, m.color);
    const vMat = new THREE.MeshStandardMaterial({
      map: vTex,
      emissive: new THREE.Color(m.color),
      emissiveMap: vTex,
      emissiveIntensity: 0.95,
      roughness: 0.2
    });
    const vScreen = new THREE.Mesh(new THREE.PlaneGeometry(1.24, 2.3), vMat);
    vScreen.position.set(m.x, 3.22, -5.5);
    diorama.add(vScreen);
    animatedScreens.push({ mat: vMat, baseIntensity: 0.95, phase: m.phase });
  });

  // Plantas geométricas en las esquinas
  diorama.add(createLowPolyPlant(-5.0, 4.85, '#00f0ff'));
  diorama.add(createLowPolyPlant(5.05, 4.8, '#ff9f1c'));

  scene.add(diorama);
}

/* ==========================================================================
   RACK DE SERVIDORES (ESQUINA TRASERA DERECHA — APOYO A SOPORTE)
   ========================================================================== */

function buildServerRack(x, z, rotY = 0) {
  const rack = new THREE.Group();
  rack.position.set(x, 0, z);
  rack.rotation.y = rotY;

  const cabinet = makeShadowMesh(new THREE.BoxGeometry(1.15, 2.9, 0.88), sharedMaterials.darkMetal);
  cabinet.position.y = 1.45;
  rack.add(cabinet);

  const frontGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(0.96, 2.6),
    new THREE.MeshStandardMaterial({
      color: '#090d1a',
      roughness: 0.15,
      metalness: 0.85,
      transparent: true,
      opacity: 0.85
    })
  );
  frontGlass.position.set(0, 1.46, 0.445);
  rack.add(frontGlass);

  const ledColors = ['#00f5c4', '#00f0ff', '#ff9f1c', '#c77dff'];
  for (let row = 0; row < 7; row++) {
    const y = 0.48 + row * 0.33;
    const blade = makeShadowMesh(
      new THREE.BoxGeometry(0.94, 0.22, 0.08),
      new THREE.MeshStandardMaterial({ color: '#1b2438', roughness: 0.4, metalness: 0.7 })
    );
    blade.position.set(0, y, 0.42);
    rack.add(blade);

    for (let col = 0; col < 5; col++) {
      const color = ledColors[(row + col) % ledColors.length];
      const ledMat = new THREE.MeshBasicMaterial({ color });
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.04), ledMat);
      led.position.set(-0.32 + col * 0.14, y, 0.475);
      rack.add(led);

      serverLeds.push({
        mat: ledMat,
        baseColor: new THREE.Color(color),
        speed: 2.2 + Math.random() * 4.2,
        phase: Math.random() * Math.PI * 2
      });
    }
  }

  return rack;
}

/* ==========================================================================
   MEGA ESTACIÓN CENTRAL UNIPERSONAL CON 4 PANTALLAS EN ARCO
   ========================================================================== */

function buildMegaStation(aspectos) {
  const station = new THREE.Group();
  station.position.set(0, 0, 0.4);

  // Alfombra / plataforma circular luminosa bajo la mega estación
  const platformRing = new THREE.Mesh(
    new THREE.RingGeometry(3.35, 3.5, 48),
    new THREE.MeshBasicMaterial({
      color: '#00f0ff',
      transparent: true,
      opacity: 0.4,
      side: THREE.DoubleSide
    })
  );
  platformRing.rotation.x = -Math.PI / 2;
  platformRing.position.y = 0.015;
  station.add(platformRing);

  const platformDisc = new THREE.Mesh(
    new THREE.CircleGeometry(3.36, 48),
    new THREE.MeshStandardMaterial({
      color: '#0b1324',
      emissive: '#071a2d',
      emissiveIntensity: 0.45,
      roughness: 0.4,
      metalness: 0.55
    })
  );
  platformDisc.rotation.x = -Math.PI / 2;
  platformDisc.position.y = 0.01;
  platformDisc.receiveShadow = true;
  station.add(platformDisc);

  // Diseño del logo CLÚSTER integrado en la alfombra circular principal
  const rugLogoLoader = new THREE.TextureLoader();
  const rugLogoTex = rugLogoLoader.load('./Cluster/logo-cluster.png');
  rugLogoTex.colorSpace = THREE.SRGBColorSpace;
  rugLogoTex.anisotropy = 4;

  const rugLogoMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(5.55, 5.55),
    new THREE.MeshStandardMaterial({
      map: rugLogoTex,
      transparent: true,
      opacity: 0.82,
      roughness: 0.85,
      metalness: 0.08,
      depthWrite: false,
      emissive: new THREE.Color('#00f0ff'),
      emissiveMap: rugLogoTex,
      emissiveIntensity: 0.18
    })
  );
  rugLogoMesh.rotation.x = -Math.PI / 2;
  rugLogoMesh.position.y = 0.017;
  rugLogoMesh.receiveShadow = true;
  station.add(rugLogoMesh);

  // Escritorio panorámico en forma de arco / ala
  const centerDesk = makeShadowMesh(new THREE.BoxGeometry(3.5, 0.11, 1.35), sharedMaterials.deskTop);
  centerDesk.position.set(0, 0.9, -0.78);
  station.add(centerDesk);

  const leftWing = makeShadowMesh(new THREE.BoxGeometry(2.3, 0.11, 1.2), sharedMaterials.deskTop);
  leftWing.position.set(-2.35, 0.9, -0.18);
  leftWing.rotation.y = 0.52;
  station.add(leftWing);

  const rightWing = makeShadowMesh(new THREE.BoxGeometry(2.3, 0.11, 1.2), sharedMaterials.deskTop);
  rightWing.position.set(2.35, 0.9, -0.18);
  rightWing.rotation.y = -0.52;
  station.add(rightWing);

  // Tiras LED frontales del escritorio
  const centerLed = new THREE.Mesh(
    new THREE.BoxGeometry(3.4, 0.035, 0.04),
    new THREE.MeshBasicMaterial({ color: '#00f0ff' })
  );
  centerLed.position.set(0, 0.9, -0.1);
  station.add(centerLed);

  // Soportes / patas robustas
  [
    [-3.15, 0.15],
    [-1.4, -1.2],
    [1.4, -1.2],
    [3.15, 0.15]
  ].forEach(([lx, lz]) => {
    const leg = makeShadowMesh(new THREE.BoxGeometry(0.14, 0.88, 0.14), sharedMaterials.darkMetal);
    leg.position.set(lx, 0.44, lz);
    station.add(leg);
  });

  // Teclado mecánico central con retroiluminación RGB
  const keyboard = makeShadowMesh(
    new THREE.BoxGeometry(0.84, 0.04, 0.28),
    new THREE.MeshStandardMaterial({
      color: '#0e1526',
      emissive: '#00f0ff',
      emissiveIntensity: 0.38
    })
  );
  keyboard.position.set(-0.08, 0.98, -0.34);
  station.add(keyboard);

  // Mouse + mousepad
  const mouse = makeShadowMesh(new THREE.BoxGeometry(0.12, 0.04, 0.18), sharedMaterials.darkMetal);
  mouse.position.set(0.56, 0.98, -0.32);
  station.add(mouse);

  // Controlador / Stream Deck con botones iluminados
  const deck = makeShadowMesh(
    new THREE.BoxGeometry(0.32, 0.12, 0.22),
    new THREE.MeshStandardMaterial({ color: '#111829', emissive: '#c77dff', emissiveIntensity: 0.45 })
  );
  deck.position.set(-0.76, 1.0, -0.38);
  deck.rotation.x = 0.35;
  station.add(deck);

  // Micrófono de estudio en brazo (para videos educativos y turísticos)
  const micArm = makeShadowMesh(new THREE.BoxGeometry(0.05, 0.55, 0.05), sharedMaterials.darkMetal);
  micArm.position.set(-1.32, 1.2, -0.45);
  micArm.rotation.z = -0.38;
  station.add(micArm);

  const micBody = makeShadowMesh(new THREE.CylinderGeometry(0.06, 0.06, 0.24, 8), sharedMaterials.darkMetal);
  micBody.position.set(-1.05, 1.42, -0.36);
  micBody.rotation.z = Math.PI / 4;
  station.add(micBody);

  // Cámara web / DSLR sobre mini trípode (guiño a Soporte y producción de video)
  const camTripod = makeShadowMesh(new THREE.CylinderGeometry(0.04, 0.12, 0.34, 6), sharedMaterials.darkMetal);
  camTripod.position.set(1.25, 1.12, -0.45);
  station.add(camTripod);
  const camBody = makeShadowMesh(new THREE.BoxGeometry(0.24, 0.16, 0.18), sharedMaterials.darkMetal);
  camBody.position.set(1.25, 1.32, -0.45);
  station.add(camBody);
  const camLens = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.055, 0.08, 12),
    new THREE.MeshBasicMaterial({ color: '#00f5c4' })
  );
  camLens.rotation.x = Math.PI / 2;
  camLens.position.set(1.25, 1.32, -0.34);
  station.add(camLens);

  // Única silla de comando + único creador (Leonardo Morales — CLÚSTER)
  const chair = createHeroChair();
  chair.position.set(0, 0, 0.65);
  const avatar = createSoloCreatorAvatar(characterSpecs?.creador);
  // Añadir el avatar directamente a scene para que pueda caminar libremente por todo el cuarto
  scene.add(avatar);

  // Hitbox interactivo sobre el personaje de Leonardo Morales (en la silla)
  const creatorHitbox = new THREE.Mesh(
    new THREE.BoxGeometry(0.95, 1.55, 0.95),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  creatorHitbox.position.set(0, 0.9, 0.02);
  creatorHitbox.userData.activityId = 'leonardo-morales';
  chair.add(creatorHitbox);
  interactiveMeshes.push(creatorHitbox);

  station.add(chair);

  // 2 retratos enmarcados sobre el desk: Alexander (marco azul) y Dimas (marco rojo)
  function createChildPortraitTexture(name, bgTop, bgBottom, shirtColor, hairColor) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 320;
    const ctx = canvas.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, 0, 320);
    grad.addColorStop(0, bgTop);
    grad.addColorStop(1, bgBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 320);

    // Hombros / camiseta
    ctx.fillStyle = shirtColor;
    ctx.beginPath();
    ctx.ellipse(128, 258, 72, 62, 0, Math.PI, Math.PI * 2);
    ctx.lineTo(200, 272);
    ctx.lineTo(56, 272);
    ctx.closePath();
    ctx.fill();

    // Cuello y rostro estilizado
    ctx.fillStyle = '#e8be9e';
    ctx.fillRect(112, 182, 32, 28);
    ctx.beginPath();
    ctx.arc(128, 138, 52, 0, Math.PI * 2);
    ctx.fill();

    // Cabello
    ctx.fillStyle = hairColor;
    ctx.beginPath();
    ctx.arc(128, 122, 54, Math.PI * 0.96, Math.PI * 2.04);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(128, 92, 46, 22, -0.1, 0, Math.PI * 2);
    ctx.fill();

    // Ojos y sonrisa
    ctx.fillStyle = '#1b1d24';
    ctx.beginPath();
    ctx.arc(110, 140, 5.5, 0, Math.PI * 2);
    ctx.arc(146, 140, 5.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#6c3e26';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(128, 152, 16, 0.2, Math.PI - 0.2);
    ctx.stroke();

    // Placa con el nombre
    ctx.fillStyle = 'rgba(8, 14, 26, 0.8)';
    ctx.fillRect(0, 264, 256, 56);
    ctx.fillStyle = '#f8fbff';
    ctx.font = '700 26px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(name.toUpperCase(), 128, 300);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  function createFramedPortrait(name, frameHex, bgTop, bgBottom, shirtColor, hairColor) {
    const frameGroup = new THREE.Group();
    const frameMat = new THREE.MeshStandardMaterial({
      color: frameHex,
      emissive: frameHex,
      emissiveIntensity: 0.22,
      roughness: 0.35,
      metalness: 0.32
    });

    const outer = makeShadowMesh(new THREE.BoxGeometry(0.28, 0.34, 0.032), frameMat);
    outer.position.y = 0.17;
    outer.rotation.x = -0.14;
    frameGroup.add(outer);

    const picTex = createChildPortraitTexture(name, bgTop, bgBottom, shirtColor, hairColor);
    const pic = new THREE.Mesh(
      new THREE.PlaneGeometry(0.22, 0.275),
      new THREE.MeshBasicMaterial({ map: picTex })
    );
    pic.position.set(0, 0.172, 0.018);
    pic.rotation.x = -0.14;
    frameGroup.add(pic);

    // Soporte trasero tipo caballete
    const stand = makeShadowMesh(new THREE.BoxGeometry(0.06, 0.22, 0.02), sharedMaterials.darkMetal);
    stand.position.set(0, 0.1, -0.055);
    stand.rotation.x = 0.38;
    frameGroup.add(stand);

    return frameGroup;
  }

  const portraitsGroup = new THREE.Group();
  portraitsGroup.position.set(2.26, 0.955, 0.18);
  portraitsGroup.rotation.y = -0.45;

  const alexanderFrame = createFramedPortrait('Alexander', '#2563eb', '#1d4ed8', '#0f172a', '#3b82f6', '#1e1916');
  alexanderFrame.position.set(-0.18, 0, 0.02);
  alexanderFrame.rotation.y = 0.16;
  portraitsGroup.add(alexanderFrame);

  const dimasFrame = createFramedPortrait('Dimas', '#e11d48', '#be123c', '#1a0b12', '#f43f5e', '#261d17');
  dimasFrame.position.set(0.18, 0, -0.02);
  dimasFrame.rotation.y = -0.14;
  portraitsGroup.add(dimasFrame);

  // Hitbox interactivo compartido para ambos retratos
  const portraitsHitbox = new THREE.Mesh(
    new THREE.BoxGeometry(0.76, 0.48, 0.34),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  portraitsHitbox.position.set(0, 0.2, 0);
  portraitsHitbox.userData.activityId = 'alexander-y-dimas';
  portraitsGroup.add(portraitsHitbox);
  interactiveMeshes.push(portraitsHitbox);

  station.add(portraitsGroup);

  // Luz de estudio / ring light detrás a la izquierda
  const lightStand = makeShadowMesh(new THREE.CylinderGeometry(0.035, 0.045, 2.35, 6), sharedMaterials.darkMetal);
  lightStand.position.set(-3.95, 1.175, -1.65);
  station.add(lightStand);

  const ringLight = new THREE.Mesh(
    new THREE.TorusGeometry(0.32, 0.04, 10, 24),
    new THREE.MeshBasicMaterial({ color: '#dcebff' })
  );
  ringLight.position.set(-3.95, 2.45, -1.65);
  ringLight.rotation.y = 0.62;
  station.add(ringLight);

  // Las 4 grandes pantallas panorámicas dispuestas en arco alrededor del creador
  const screenConfigs = {
    tecnologico: {
      pos: new THREE.Vector3(-2.65, 1.88, -0.28),
      rotY: 0.62,
      avatarYaw: 0.56
    },
    soporte: {
      pos: new THREE.Vector3(-1.02, 1.92, -1.25),
      rotY: 0.16,
      avatarYaw: 0.18
    },
    educativo: {
      pos: new THREE.Vector3(1.02, 1.92, -1.25),
      rotY: -0.16,
      avatarYaw: -0.18
    },
    turistico: {
      pos: new THREE.Vector3(2.65, 1.88, -0.28),
      rotY: -0.62,
      avatarYaw: -0.56
    }
  };

  aspectos.forEach((aspectData) => {
    const cfg = screenConfigs[aspectData.id];
    if (!cfg) return;

    const screenGroup = new THREE.Group();
    screenGroup.position.copy(cfg.pos);
    screenGroup.rotation.y = cfg.rotY;

    // Brazo / soporte de la pantalla hacia el escritorio
    const neck = makeShadowMesh(new THREE.BoxGeometry(0.11, 0.92, 0.1), sharedMaterials.darkMetal);
    neck.position.set(0, -0.62, -0.12);
    screenGroup.add(neck);

    // Marco metálico
    const frameW = 1.92;
    const frameH = 1.16;
    const frameMat = new THREE.MeshStandardMaterial({
      color: '#131b2f',
      emissive: new THREE.Color(aspectData.color),
      emissiveIntensity: 0.25,
      roughness: 0.35,
      metalness: 0.72
    });
    const frame = makeShadowMesh(new THREE.BoxGeometry(frameW, frameH, 0.08), frameMat);
    screenGroup.add(frame);

    // Borde neón frontal
    const bezelMat = new THREE.MeshBasicMaterial({
      color: aspectData.color,
      transparent: true,
      opacity: 0.72
    });
    const bezelTop = new THREE.Mesh(new THREE.BoxGeometry(frameW + 0.03, 0.035, 0.09), bezelMat);
    bezelTop.position.y = frameH / 2 + 0.015;
    const bezelBottom = new THREE.Mesh(new THREE.BoxGeometry(frameW + 0.03, 0.035, 0.09), bezelMat);
    bezelBottom.position.y = -frameH / 2 - 0.015;
    screenGroup.add(bezelTop, bezelBottom);

    // Superficie de pantalla con textura personalizada de alta resolución
    const screenTex = createAspectScreenTexture(aspectData);
    const screenMat = new THREE.MeshStandardMaterial({
      map: screenTex,
      emissive: new THREE.Color(aspectData.color),
      emissiveMap: screenTex,
      emissiveIntensity: 1.15,
      roughness: 0.18
    });
    const screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.78, 1.04), screenMat);
    screenMesh.position.z = 0.045;
    screenGroup.add(screenMesh);

    // Hitbox cómodo para hacer click fácilmente
    const hitbox = new THREE.Mesh(
      new THREE.BoxGeometry(frameW * 1.08, frameH * 1.18, 0.45),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hitbox.userData.aspectId = aspectData.id;
    screenGroup.add(hitbox);
    interactiveMeshes.push(hitbox);

    // Registrar también los meshes visibles de la pantalla
    screenGroup.traverse((child) => {
      if (child.isMesh && !child.userData.aspectId) {
        child.userData.aspectId = aspectData.id;
        interactiveMeshes.push(child);
      }
    });

    // Luz puntual de acento por cada pantalla
    const glowLight = new THREE.PointLight(aspectData.color, 1.85, 4.4, 1.8);
    glowLight.position.set(0, 0, 0.55);
    screenGroup.add(glowLight);

    animatedScreens.push({
      mat: screenMat,
      baseIntensity: 1.15,
      phase: Math.random() * Math.PI * 2
    });

    station.add(screenGroup);

    aspectsMap.set(aspectData.id, {
      data: aspectData,
      screenGroup,
      frameMat,
      bezelMat,
      glowLight,
      baseLightIntensity: 1.85,
      hoverStrength: 0,
      avatarYaw: cfg.avatarYaw
    });
  });

  // Pequeño emblema holográfico flotante sobre el frente del escritorio
  const holoRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.24, 0.018, 8, 24),
    new THREE.MeshBasicMaterial({ color: '#00f0ff', transparent: true, opacity: 0.78 })
  );
  holoRing.position.set(1.72, 1.25, -0.15);
  station.add(holoRing);

  const holoCore = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.11, 0),
    new THREE.MeshStandardMaterial({
      color: '#ff9f1c',
      emissive: '#ff9f1c',
      emissiveIntensity: 1.6,
      flatShading: true
    })
  );
  holoCore.position.set(1.72, 1.25, -0.15);
  station.add(holoCore);
  holoRings.push({ ring: holoRing, core: holoCore });

  scene.add(station);
}

function createOscilloscopeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#041410';
  ctx.fillRect(0, 0, 256, 160);

  ctx.strokeStyle = 'rgba(0, 245, 196, 0.22)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= 256; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 160);
    ctx.stroke();
  }
  for (let y = 0; y <= 160; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  ctx.strokeStyle = '#00f5c4';
  ctx.lineWidth = 4;
  ctx.beginPath();
  for (let x = 0; x <= 256; x += 4) {
    const y = 80 + Math.sin(x * 0.09) * 34 * Math.cos(x * 0.02);
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  ctx.fillStyle = '#00f5c4';
  ctx.font = '600 12px "JetBrains Mono", monospace';
  ctx.fillText('CH1 5.0V  •  120Hz', 10, 18);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTopoMapTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 384;
  const ctx = canvas.getContext('2d');

  // Papel pergamino suave
  ctx.fillStyle = '#e7ddc3';
  ctx.fillRect(0, 0, 512, 384);

  // Sutil textura/cuadrícula cartográfica
  ctx.strokeStyle = 'rgba(70, 88, 70, 0.2)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= 512; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 384);
    ctx.stroke();
  }
  for (let y = 0; y <= 384; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  // Zona de bosque verde suave
  ctx.fillStyle = 'rgba(84, 130, 92, 0.28)';
  ctx.beginPath();
  ctx.ellipse(140, 120, 110, 72, -0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(370, 270, 95, 65, 0.3, 0, Math.PI * 2);
  ctx.fill();

  // Curvas de nivel topográficas (montaña principal)
  ctx.strokeStyle = '#8b6a44';
  ctx.lineWidth = 2;
  [120, 92, 66, 42, 22].forEach((r, i) => {
    ctx.beginPath();
    ctx.ellipse(310, 150, r * 1.15, r * 0.78, 0.35 + i * 0.04, 0, Math.PI * 2);
    ctx.stroke();
  });

  // Curvas de nivel secundarias
  [78, 52, 28].forEach((r) => {
    ctx.beginPath();
    ctx.ellipse(125, 250, r, r * 0.65, -0.35, 0, Math.PI * 2);
    ctx.stroke();
  });

  // Río sinuoso
  ctx.strokeStyle = '#3b82b6';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 320);
  ctx.bezierCurveTo(110, 290, 180, 180, 240, 165);
  ctx.bezierCurveTo(320, 145, 390, 50, 512, 35);
  ctx.stroke();

  // Ruta de senderismo punteada en naranja/rojo
  ctx.strokeStyle = '#d9480f';
  ctx.lineWidth = 5;
  ctx.setLineDash([12, 8]);
  ctx.beginPath();
  ctx.moveTo(46, 330);
  ctx.quadraticCurveTo(160, 235, 225, 195);
  ctx.quadraticCurveTo(285, 160, 316, 148);
  ctx.quadraticCurveTo(385, 128, 460, 190);
  ctx.stroke();
  ctx.setLineDash([]);

  // Puntos de campamento / cima
  ctx.fillStyle = '#d9480f';
  ctx.beginPath();
  ctx.arc(46, 330, 8, 0, Math.PI * 2);
  ctx.arc(316, 148, 9, 0, Math.PI * 2);
  ctx.arc(460, 190, 8, 0, Math.PI * 2);
  ctx.fill();

  // Mini rosa de los vientos en la esquina
  const cx = 74;
  const cy = 68;
  ctx.strokeStyle = '#2d3748';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 28, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#d9480f';
  ctx.beginPath();
  ctx.moveTo(cx, cy - 26);
  ctx.lineTo(cx + 8, cy);
  ctx.lineTo(cx - 8, cy);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#2d3748';
  ctx.beginPath();
  ctx.moveTo(cx, cy + 26);
  ctx.lineTo(cx + 8, cy);
  ctx.lineTo(cx - 8, cy);
  ctx.closePath();
  ctx.fill();
  ctx.font = '700 14px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('N', cx, cy - 33);

  // Marco del mapa
  ctx.strokeStyle = '#4a3d2d';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, 492, 364);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createCompassDialTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f3eee0';
  ctx.beginPath();
  ctx.arc(128, 128, 124, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#2b241c';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(128, 128, 114, 0, Math.PI * 2);
  ctx.stroke();

  // Marcas de grados
  for (let i = 0; i < 36; i++) {
    const a = (i * Math.PI * 2) / 36;
    const r0 = i % 9 === 0 ? 84 : i % 3 === 0 ? 94 : 102;
    ctx.strokeStyle = '#3b3328';
    ctx.lineWidth = i % 9 === 0 ? 5 : 2;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * r0, 128 + Math.sin(a) * r0);
    ctx.lineTo(128 + Math.cos(a) * 110, 128 + Math.sin(a) * 110);
    ctx.stroke();
  }

  // Letras cardinales
  ctx.fillStyle = '#1f1a14';
  ctx.font = '700 28px "Space Grotesk", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#c92a2a';
  ctx.fillText('N', 128, 56);
  ctx.fillStyle = '#1f1a14';
  ctx.fillText('S', 128, 200);
  ctx.fillText('E', 198, 128);
  ctx.fillText('O', 58, 128);

  // Aguja magnética
  ctx.save();
  ctx.translate(128, 128);
  ctx.rotate(-0.42);
  ctx.fillStyle = '#e03131';
  ctx.beginPath();
  ctx.moveTo(0, -68);
  ctx.lineTo(14, 0);
  ctx.lineTo(-14, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#2b3445';
  ctx.beginPath();
  ctx.moveTo(0, 68);
  ctx.lineTo(14, 0);
  ctx.lineTo(-14, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#d4af37';
  ctx.beginPath();
  ctx.arc(0, 0, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/* ==========================================================================
   AMBIENTACIÓN FREAKY / LAB: APARATOS, CÁMARAS, PRUEBAS Y LUCES LED
   ========================================================================== */

function createCameraOnTripod(x, z, targetX, targetZ, accentHex = '#00f0ff') {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.lookAt(targetX, 0, targetZ);

  // Trípode de 3 patas abiertas
  for (let i = 0; i < 3; i++) {
    const angle = (i * Math.PI * 2) / 3 + 0.4;
    const leg = makeShadowMesh(new THREE.CylinderGeometry(0.022, 0.018, 1.48, 6), sharedMaterials.darkMetal);
    leg.position.set(Math.sin(angle) * 0.24, 0.68, Math.cos(angle) * 0.24);
    leg.rotation.z = -Math.sin(angle) * 0.28;
    leg.rotation.x = Math.cos(angle) * 0.28;
    group.add(leg);
  }

  // Columna central
  const col = makeShadowMesh(new THREE.CylinderGeometry(0.032, 0.038, 0.42, 6), sharedMaterials.darkMetal);
  col.position.y = 1.46;
  group.add(col);

  // Cuerpo de cámara de grabación
  const camHead = new THREE.Group();
  camHead.position.y = 1.66;
  group.add(camHead);

  const body = makeShadowMesh(new THREE.BoxGeometry(0.32, 0.24, 0.4), sharedMaterials.darkMetal);
  camHead.add(body);

  // Lente largo con aro neón
  const lens = makeShadowMesh(new THREE.CylinderGeometry(0.095, 0.105, 0.28, 12), sharedMaterials.darkMetal);
  lens.rotation.x = Math.PI / 2;
  lens.position.z = 0.28;
  camHead.add(lens);

  const lensRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.098, 0.012, 8, 18),
    new THREE.MeshBasicMaterial({ color: accentHex })
  );
  lensRing.position.z = 0.36;
  camHead.add(lensRing);

  // Micrófono shotgun superior
  const mic = makeShadowMesh(new THREE.CylinderGeometry(0.03, 0.03, 0.24, 8), sharedMaterials.chairDark);
  mic.rotation.x = Math.PI / 2;
  mic.position.set(0, 0.18, 0.06);
  camHead.add(mic);

  // Pantalla lateral encendida
  const flipScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.22, 0.14),
    new THREE.MeshBasicMaterial({ color: '#1b3b5f' })
  );
  flipScreen.position.set(0.23, 0.02, 0);
  flipScreen.rotation.y = Math.PI / 2 - 0.25;
  camHead.add(flipScreen);

  // LED rojo REC parpadeando
  const recMat = new THREE.MeshBasicMaterial({ color: '#ff2e55' });
  const recLed = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8), recMat);
  recLed.position.set(-0.12, 0.13, 0.19);
  camHead.add(recLed);
  labAnimators.push({ type: 'blink', mat: recMat, speed: 3.4, phase: Math.random() * 6 });

  scene.add(group);
}

function createLedTubeStand(x, z, colorHex) {
  const stand = new THREE.Group();
  stand.position.set(x, 0, z);

  const base = makeShadowMesh(new THREE.CylinderGeometry(0.2, 0.24, 0.08, 8), sharedMaterials.darkMetal);
  base.position.y = 0.04;
  stand.add(base);

  const tubeMat = new THREE.MeshBasicMaterial({ color: colorHex });
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 2.05, 8), tubeMat);
  tube.position.y = 1.1;
  stand.add(tube);

  const pt = new THREE.PointLight(colorHex, 1.35, 4.2, 1.9);
  pt.position.y = 1.4;
  stand.add(pt);

  labAnimators.push({ type: 'glowLight', light: pt, base: 1.35, speed: 2.1, phase: Math.random() * 6 });
  scene.add(stand);
}

function buildFreakyLabProps() {
  // 3. Cámaras de grabación en trípode apuntando a la mega estación
  createCameraOnTripod(-1.95, 3.55, 0, 0.25, '#00f0ff');
  createCameraOnTripod(2.25, 3.35, 0.1, 0.25, '#ff9f1c');

  // 4. Mesa / banco de herramientas para probar equipos (lado derecho)
  const bench = new THREE.Group();
  bench.position.set(4.55, 0, 0.75);
  bench.rotation.y = -Math.PI / 2;

  const benchTop = makeShadowMesh(new THREE.BoxGeometry(2.15, 0.09, 0.92), sharedMaterials.deskTop);
  benchTop.position.y = 0.84;
  bench.add(benchTop);

  [[-0.95, -0.36], [0.95, -0.36], [-0.95, 0.36], [0.95, 0.36]].forEach(([lx, lz]) => {
    const leg = makeShadowMesh(new THREE.BoxGeometry(0.08, 0.82, 0.08), sharedMaterials.darkMetal);
    leg.position.set(lx, 0.41, lz);
    bench.add(leg);
  });

  // Repisa inferior con caja de herramientas
  const shelf = makeShadowMesh(new THREE.BoxGeometry(1.98, 0.05, 0.78), sharedMaterials.chairDark);
  shelf.position.y = 0.26;
  bench.add(shelf);

  const toolbox = makeShadowMesh(
    new THREE.BoxGeometry(0.56, 0.28, 0.3),
    new THREE.MeshStandardMaterial({ color: '#a4161a', roughness: 0.45, metalness: 0.55 })
  );
  toolbox.position.set(-0.55, 0.42, 0.04);
  bench.add(toolbox);

  // Osciloscopio con pantalla fosforescente
  const scopeBox = makeShadowMesh(new THREE.BoxGeometry(0.62, 0.4, 0.4), sharedMaterials.darkMetal);
  scopeBox.position.set(-0.52, 1.09, -0.14);
  bench.add(scopeBox);

  const scopeTex = createOscilloscopeTexture();
  const scopeMat = new THREE.MeshStandardMaterial({
    map: scopeTex,
    emissive: '#00f5c4',
    emissiveMap: scopeTex,
    emissiveIntensity: 1.25
  });
  const scopeScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.28), scopeMat);
  scopeScreen.position.set(-0.52, 1.11, 0.065);
  bench.add(scopeScreen);
  animatedScreens.push({ mat: scopeMat, baseIntensity: 1.25, phase: 1.4 });

  // Multímetro ámbar
  const multimeter = makeShadowMesh(
    new THREE.BoxGeometry(0.24, 0.06, 0.34),
    new THREE.MeshStandardMaterial({ color: '#ffb703', roughness: 0.42 })
  );
  multimeter.position.set(0.18, 0.915, 0.14);
  multimeter.rotation.y = 0.25;
  bench.add(multimeter);

  // Fuente de laboratorio / probador de poder
  const psu = makeShadowMesh(new THREE.BoxGeometry(0.48, 0.34, 0.36), sharedMaterials.darkMetal);
  psu.position.set(0.58, 1.06, -0.16);
  bench.add(psu);
  const psuDisp = new THREE.Mesh(
    new THREE.PlaneGeometry(0.26, 0.1),
    new THREE.MeshBasicMaterial({ color: '#ff4d6d' })
  );
  psuDisp.position.set(0.58, 1.12, 0.025);
  bench.add(psuDisp);

  // Placa de circuito de pruebas (PCB verde con chip luminoso)
  const pcb = makeShadowMesh(
    new THREE.BoxGeometry(0.42, 0.03, 0.32),
    new THREE.MeshStandardMaterial({ color: '#0f5132', roughness: 0.5 })
  );
  pcb.position.set(-0.08, 0.9, -0.12);
  bench.add(pcb);
  const chip = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 0.035, 0.1),
    new THREE.MeshBasicMaterial({ color: '#00f0ff' })
  );
  chip.position.set(-0.08, 0.92, -0.12);
  bench.add(chip);

  scene.add(bench);

  // 5. Estante flotante bajo el televisor con adornos freaky y lámpara de lava
  const tvShelf = new THREE.Group();
  tvShelf.position.set(-5.22, 1.05, 2.65);

  const board = makeShadowMesh(new THREE.BoxGeometry(0.58, 0.07, 2.65), sharedMaterials.deskTop);
  tvShelf.add(board);

  // Lámpara de lava neón
  const lavaBase = makeShadowMesh(new THREE.CylinderGeometry(0.12, 0.15, 0.16, 8), sharedMaterials.darkMetal);
  lavaBase.position.set(0, 0.12, -0.78);
  tvShelf.add(lavaBase);

  const lavaTube = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.12, 0.44, 10),
    new THREE.MeshBasicMaterial({ color: '#c77dff', transparent: true, opacity: 0.38 })
  );
  lavaTube.position.set(0, 0.42, -0.78);
  tvShelf.add(lavaTube);

  const lavaBlob = new THREE.Mesh(
    new THREE.SphereGeometry(0.075, 10, 10),
    new THREE.MeshBasicMaterial({ color: '#ff9f1c' })
  );
  lavaBlob.position.set(0, 0.36, -0.78);
  tvShelf.add(lavaBlob);
  labAnimators.push({ type: 'bob', mesh: lavaBlob, baseY: 0.4, amp: 0.11, speed: 1.5 });

  // Mini robot / cubo coleccionable con ojos LED
  const miniBot = makeShadowMesh(
    new THREE.BoxGeometry(0.24, 0.24, 0.24),
    new THREE.MeshStandardMaterial({ color: '#2b3a67', roughness: 0.4, flatShading: true })
  );
  miniBot.position.set(0, 0.16, 0.12);
  tvShelf.add(miniBot);
  [-0.05, 0.05].forEach((ez) => {
    const botEye = new THREE.Mesh(
      new THREE.BoxGeometry(0.02, 0.04, 0.04),
      new THREE.MeshBasicMaterial({ color: '#00f5c4' })
    );
    botEye.position.set(0.125, 0.19, 0.12 + ez);
    tvShelf.add(botEye);
  });

  // Mini disco / torre de discos duros con LEDs
  const driveStack = makeShadowMesh(new THREE.BoxGeometry(0.26, 0.3, 0.42), sharedMaterials.darkMetal);
  driveStack.position.set(0, 0.18, 0.85);
  tvShelf.add(driveStack);
  const driveLed = new THREE.Mesh(
    new THREE.BoxGeometry(0.02, 0.03, 0.26),
    new THREE.MeshBasicMaterial({ color: '#00f0ff' })
  );
  driveLed.position.set(0.135, 0.24, 0.85);
  tvShelf.add(driveLed);

  scene.add(tvShelf);

  // 6. Tubo de luz LED vertical (estética cuarto streamer/freaky)
  createLedTubeStand(5.15, -0.35, '#00f0ff');

  // 7. Guirnalda de nodos LED en la parte superior de ambas paredes
  const ledPalette = ['#00f0ff', '#c77dff', '#ff9f1c', '#00f5c4'];
  for (let i = 0; i < 12; i++) {
    const col = ledPalette[i % ledPalette.length];
    const mBack = new THREE.MeshBasicMaterial({ color: col });
    const bulbBack = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.07, 0.06), mBack);
    bulbBack.position.set(-5.0 + i * 0.92, 4.92, -5.56);
    scene.add(bulbBack);
    labAnimators.push({
      type: 'chaser',
      mat: mBack,
      baseColor: new THREE.Color(col),
      phase: i * 0.55
    });

    const mLeft = new THREE.MeshBasicMaterial({ color: col });
    const bulbLeft = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.18), mLeft);
    bulbLeft.position.set(-5.56, 4.92, -5.0 + i * 0.92);
    scene.add(bulbLeft);
    labAnimators.push({
      type: 'chaser',
      mat: mLeft,
      baseColor: new THREE.Color(col),
      phase: i * 0.55 + 1.1
    });
  }
}

/* ==========================================================================
   RINCÓN DE ACAMPADA Y SENDERISMO (ESQUINA DELANTERA DERECHA)
   ========================================================================== */

function createHikingBoot(isLeft = true) {
  const boot = new THREE.Group();
  const leatherMat = new THREE.MeshStandardMaterial({ color: '#7a4b2a', roughness: 0.72, flatShading: true });
  const darkLeatherMat = new THREE.MeshStandardMaterial({ color: '#4c2f1b', roughness: 0.78, flatShading: true });
  const soleMat = new THREE.MeshStandardMaterial({ color: '#1b1d22', roughness: 0.9, flatShading: true });
  const collarMat = new THREE.MeshStandardMaterial({ color: '#2f3d32', roughness: 0.85, flatShading: true });
  const laceMat = new THREE.MeshStandardMaterial({ color: '#ff9f1c', roughness: 0.55 });

  // Suela gruesa dentada
  const sole = makeShadowMesh(new THREE.BoxGeometry(0.145, 0.048, 0.34), soleMat);
  sole.position.set(0, 0.024, 0.02);
  boot.add(sole);

  // Cuerpo del pie
  const vamp = makeShadowMesh(new THREE.BoxGeometry(0.132, 0.095, 0.25), leatherMat);
  vamp.position.set(0, 0.092, 0.01);
  boot.add(vamp);

  // Puntera reforzada
  const toe = makeShadowMesh(new THREE.BoxGeometry(0.134, 0.082, 0.09), darkLeatherMat);
  toe.position.set(0, 0.084, 0.145);
  boot.add(toe);

  // Caña / tobillo
  const ankle = makeShadowMesh(new THREE.BoxGeometry(0.13, 0.14, 0.14), leatherMat);
  ankle.position.set(0, 0.165, -0.055);
  boot.add(ankle);

  // Cuello acolchado superior
  const cuff = makeShadowMesh(new THREE.BoxGeometry(0.142, 0.045, 0.152), collarMat);
  cuff.position.set(0, 0.235, -0.055);
  boot.add(cuff);

  // Cordones naranjas
  for (let i = 0; i < 3; i++) {
    const lace = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.014, 0.018), laceMat);
    lace.position.set(0, 0.12 + i * 0.036, 0.065 - i * 0.036);
    lace.rotation.x = 0.25;
    boot.add(lace);
  }

  boot.scale.x = isLeft ? 1 : -1;
  return boot;
}

function buildCampingCorner(activityData) {
  const corner = new THREE.Group();
  // Alineado en la esquina trasera derecha, justo frente al mural de petroglifos venezolanos
  corner.position.set(4.78, 0, -4.85);
  corner.rotation.y = 0;

  // Materiales del equipo de acampada y senderismo
  const matFabric = new THREE.MeshStandardMaterial({ color: '#1b2432', roughness: 0.9, flatShading: true });
  const trimOrange = new THREE.MeshStandardMaterial({ color: '#ff9f1c', roughness: 0.45, emissive: '#5a2d00', emissiveIntensity: 0.25 });
  const packGreen = new THREE.MeshStandardMaterial({ color: '#3b5941', roughness: 0.78, flatShading: true });
  const packDark = new THREE.MeshStandardMaterial({ color: '#26382b', roughness: 0.82, flatShading: true });
  const strapMat = new THREE.MeshStandardMaterial({ color: '#171b22', roughness: 0.72 });
  const steelMat = new THREE.MeshStandardMaterial({ color: '#a8b6c9', roughness: 0.32, metalness: 0.8 });
  const brassMat = new THREE.MeshStandardMaterial({ color: '#d4a64a', roughness: 0.3, metalness: 0.82 });
  const crateWood = new THREE.MeshStandardMaterial({ color: '#6b4f35', roughness: 0.82, flatShading: true });
  const shelfWood = new THREE.MeshStandardMaterial({ color: '#4d3a28', roughness: 0.78, flatShading: true });
  const crateTrim = new THREE.MeshStandardMaterial({ color: '#212936', roughness: 0.48, metalness: 0.68 });
  const ropeOrangeMat = new THREE.MeshStandardMaterial({ color: '#e76f51', roughness: 0.88, flatShading: true });
  const ropeGreenMat = new THREE.MeshStandardMaterial({ color: '#2a9d8f', roughness: 0.86, flatShading: true });

  // 1. Tapete táctico base que unifica el estante y el equipo del suelo
  const matH = 0.024;
  const campMat = makeShadowMesh(new THREE.BoxGeometry(2.18, matH, 1.56), matFabric, false, true);
  campMat.position.set(0, matH / 2, 0.08);
  corner.add(campMat);

  const matBorder = new THREE.Mesh(
    new THREE.BoxGeometry(2.22, 0.012, 1.6),
    new THREE.MeshBasicMaterial({ color: '#ff9f1c', transparent: true, opacity: 0.35 })
  );
  matBorder.position.set(0, 0.008, 0.08);
  corner.add(matBorder);

  // 2. Estante metálico y madera de 3 niveles (pegado a la pared de petroglifos)
  const shelfW = 2.02;
  const shelfD = 0.58;
  const shelfZ = -0.38;
  const shelfH = 1.62;
  const y1 = 0.24; // Nivel inferior
  const y2 = 0.84; // Nivel medio
  const y3 = 1.42; // Nivel superior

  // 4 parales verticales del estante
  [
    [-shelfW / 2 + 0.035, shelfZ - shelfD / 2 + 0.035],
    [shelfW / 2 - 0.035, shelfZ - shelfD / 2 + 0.035],
    [-shelfW / 2 + 0.035, shelfZ + shelfD / 2 - 0.035],
    [shelfW / 2 - 0.035, shelfZ + shelfD / 2 - 0.035]
  ].forEach(([px, pz]) => {
    const post = makeShadowMesh(new THREE.BoxGeometry(0.055, shelfH, 0.055), crateTrim);
    post.position.set(px, shelfH / 2, pz);
    corner.add(post);
  });

  // Tablas de los 3 niveles
  [y1, y2, y3].forEach((sy) => {
    const plank = makeShadowMesh(new THREE.BoxGeometry(shelfW - 0.02, 0.04, shelfD - 0.02), shelfWood);
    plank.position.set(0, sy, shelfZ);
    corner.add(plank);
  });

  // --- NIVEL INFERIOR DEL ESTANTE (y1 + 0.02) ---
  const t1 = y1 + 0.02;

  // Caja de expedición de madera
  const crate = new THREE.Group();
  crate.position.set(-0.62, t1, shelfZ + 0.02);
  const cBody = makeShadowMesh(new THREE.BoxGeometry(0.56, 0.28, 0.42), crateWood);
  cBody.position.y = 0.14;
  crate.add(cBody);
  const cRim = makeShadowMesh(new THREE.BoxGeometry(0.58, 0.03, 0.44), crateTrim);
  cRim.position.y = 0.27;
  crate.add(cRim);
  corner.add(crate);

  // Estuche rígido impermeable tipo Pelican (negro con broches amarillos)
  const hardCase = new THREE.Group();
  hardCase.position.set(-0.08, t1, shelfZ + 0.04);
  const hcBody = makeShadowMesh(new THREE.BoxGeometry(0.4, 0.16, 0.34), strapMat);
  hcBody.position.y = 0.08;
  hardCase.add(hcBody);
  [-0.1, 0.1].forEach((lx) => {
    const latch = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.05, 0.015), trimOrange);
    latch.position.set(lx, 0.11, 0.174);
    hardCase.add(latch);
  });
  corner.add(hardCase);

  // Dos rollos de cuerda de escalada (naranja y verde)
  [
    { x: 0.34, z: shelfZ + 0.06, mat: ropeOrangeMat, r: 0.12 },
    { x: 0.68, z: shelfZ + 0.04, mat: ropeGreenMat, r: 0.11 }
  ].forEach((rp) => {
    for (let i = 0; i < 3; i++) {
      const loop = makeShadowMesh(new THREE.TorusGeometry(rp.r - i * 0.018, 0.022, 6, 14), rp.mat);
      loop.rotation.x = Math.PI / 2;
      loop.position.set(rp.x, t1 + 0.022 + i * 0.022, rp.z);
      corner.add(loop);
    }
  });

  // Saco de dormir extra enrollado en el extremo derecho del nivel 1
  const roll1 = makeShadowMesh(
    new THREE.CylinderGeometry(0.115, 0.115, 0.48, 12),
    new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.82, flatShading: true })
  );
  roll1.rotation.x = Math.PI / 2;
  roll1.position.set(0.84, t1 + 0.115, shelfZ + 0.02);
  corner.add(roll1);

  // --- NIVEL MEDIO DEL ESTANTE (y2 + 0.02) ---
  const t2 = y2 + 0.02;

  // Mapa topográfico desplegado
  const mapTex = createTopoMapTexture();
  const mapMat = new THREE.MeshStandardMaterial({ map: mapTex, roughness: 0.78, side: THREE.DoubleSide });
  const flatMap = makeShadowMesh(new THREE.PlaneGeometry(0.54, 0.38), mapMat, false, true);
  flatMap.rotation.x = -Math.PI / 2;
  flatMap.rotation.z = 0.08;
  flatMap.position.set(-0.62, t2 + 0.008, shelfZ + 0.04);
  corner.add(flatMap);

  // Brújula metálica sobre el mapa
  const compass = new THREE.Group();
  compass.position.set(-0.48, t2 + 0.024, shelfZ + 0.12);
  compass.rotation.y = 0.32;
  compass.add(makeShadowMesh(new THREE.CylinderGeometry(0.068, 0.072, 0.03, 16), brassMat));
  const compDial = new THREE.Mesh(
    new THREE.CircleGeometry(0.054, 18),
    new THREE.MeshStandardMaterial({ map: createCompassDialTexture(), roughness: 0.22 })
  );
  compDial.rotation.x = -Math.PI / 2;
  compDial.position.y = 0.016;
  compass.add(compDial);
  corner.add(compass);

  // Dos mapas enrollados con banda naranja
  [
    { x: -0.18, z: shelfZ - 0.04, len: 0.42, rotY: 0.15, color: '#e6dcc2' },
    { x: -0.06, z: shelfZ + 0.08, len: 0.38, rotY: -0.08, color: '#dcd0b2' }
  ].forEach((m) => {
    const scroll = makeShadowMesh(
      new THREE.CylinderGeometry(0.042, 0.042, m.len, 10),
      new THREE.MeshStandardMaterial({ color: m.color, roughness: 0.8 })
    );
    scroll.rotation.x = Math.PI / 2;
    scroll.rotation.z = m.rotY;
    scroll.position.set(m.x, t2 + 0.042, m.z);
    corner.add(scroll);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.008, 6, 12), trimOrange);
    band.position.set(m.x, t2 + 0.042, m.z);
    band.rotation.y = -m.rotY;
    corner.add(band);
  });

  // Cámara GoPro sobre mini trípode (con LED REC parpadeante)
  const gopro = new THREE.Group();
  gopro.position.set(0.18, t2, shelfZ + 0.06);
  gopro.rotation.y = 0.2;
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3 + 0.3;
    const leg = makeShadowMesh(new THREE.CylinderGeometry(0.01, 0.008, 0.15, 6), strapMat);
    leg.position.set(Math.sin(a) * 0.042, 0.064, Math.cos(a) * 0.042);
    leg.rotation.z = -Math.sin(a) * 0.4;
    leg.rotation.x = Math.cos(a) * 0.4;
    gopro.add(leg);
  }
  const goBody = makeShadowMesh(
    new THREE.BoxGeometry(0.135, 0.1, 0.07),
    new THREE.MeshStandardMaterial({ color: '#1b2029', roughness: 0.45, metalness: 0.35 })
  );
  goBody.position.y = 0.17;
  gopro.add(goBody);
  const goGlass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, 0.016, 12),
    new THREE.MeshStandardMaterial({ color: '#1b4965', emissive: '#00f0ff', emissiveIntensity: 0.5, metalness: 0.9 })
  );
  goGlass.rotation.x = Math.PI / 2;
  goGlass.position.set(-0.03, 0.176, 0.04);
  gopro.add(goGlass);
  const goShutter = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.014, 0.022), trimOrange);
  goShutter.position.set(0.032, 0.226, 0);
  gopro.add(goShutter);
  const goRecMat = new THREE.MeshBasicMaterial({ color: '#ff2e55' });
  const goRec = new THREE.Mesh(new THREE.SphereGeometry(0.01, 8, 8), goRecMat);
  goRec.position.set(0.042, 0.2, 0.037);
  gopro.add(goRec);
  labAnimators.push({ type: 'blink', mat: goRecMat, speed: 4.1, phase: 0.8 });
  corner.add(gopro);

  // Farol / linterna de campamento con luz cálida iluminando el estante y los petroglifos
  const lantern = new THREE.Group();
  lantern.position.set(0.48, t2, shelfZ + 0.04);
  const lBase = makeShadowMesh(new THREE.CylinderGeometry(0.1, 0.11, 0.068, 10), strapMat);
  lBase.position.y = 0.034;
  lantern.add(lBase);
  const lGlass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.08, 0.19, 10),
    new THREE.MeshStandardMaterial({ color: '#ffd166', emissive: '#ff9f1c', emissiveIntensity: 2.0, roughness: 0.2 })
  );
  lGlass.position.y = 0.16;
  lantern.add(lGlass);
  const lCap = makeShadowMesh(new THREE.CylinderGeometry(0.106, 0.098, 0.056, 10), strapMat);
  lCap.position.y = 0.285;
  lantern.add(lCap);
  const lHandle = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.009, 6, 14, Math.PI), steelMat);
  lHandle.position.y = 0.31;
  lantern.add(lHandle);
  const lanternLight = new THREE.PointLight('#ffaa44', 1.65, 4.2, 1.8);
  lanternLight.position.y = 0.22;
  lantern.add(lanternLight);
  labAnimators.push({ type: 'glowLight', light: lanternLight, base: 1.65, speed: 3.1, phase: 0.5 });
  corner.add(lantern);

  // Dos tazas esmaltadas de campamento
  [
    { x: 0.68, col: '#2a9d8f' },
    { x: 0.84, col: '#e76f51' }
  ].forEach((m) => {
    const mug = new THREE.Group();
    mug.position.set(m.x, t2 + 0.055, shelfZ + 0.08);
    mug.add(makeShadowMesh(
      new THREE.CylinderGeometry(0.052, 0.048, 0.11, 10),
      new THREE.MeshStandardMaterial({ color: m.col, roughness: 0.32, metalness: 0.28 })
    ));
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.007, 6, 12), steelMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.055;
    mug.add(rim);
    corner.add(mug);
  });

  // Botiquín de primeros auxilios (cruz blanca)
  const medkit = new THREE.Group();
  medkit.position.set(0.76, t2 + 0.06, shelfZ - 0.12);
  medkit.add(makeShadowMesh(
    new THREE.BoxGeometry(0.24, 0.12, 0.16),
    new THREE.MeshStandardMaterial({ color: '#c92a2a', roughness: 0.52 })
  ));
  const whiteCrossMat = new THREE.MeshBasicMaterial({ color: '#f8f9fa' });
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.012, 0.022), whiteCrossMat);
  crossH.position.y = 0.064;
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.012, 0.078), whiteCrossMat);
  crossV.position.y = 0.064;
  medkit.add(crossH, crossV);
  corner.add(medkit);

  // --- NIVEL SUPERIOR DEL ESTANTE (y3 + 0.02) ---
  const t3 = y3 + 0.02;

  // Dos termos / cantimploras metálicas
  [
    { x: -0.82, col: '#457b9d', h: 0.3 },
    { x: -0.64, col: '#3b5941', h: 0.24 }
  ].forEach((th) => {
    const body = makeShadowMesh(
      new THREE.CylinderGeometry(0.058, 0.058, th.h, 10),
      new THREE.MeshStandardMaterial({ color: th.col, roughness: 0.34, metalness: 0.5 })
    );
    body.position.set(th.x, t3 + th.h / 2, shelfZ + 0.04);
    corner.add(body);
    const cap = makeShadowMesh(new THREE.CylinderGeometry(0.048, 0.054, 0.055, 10), steelMat);
    cap.position.set(th.x, t3 + th.h + 0.025, shelfZ + 0.04);
    corner.add(cap);
  });

  // Cocinilla / hornillo portátil de gas
  const stove = new THREE.Group();
  stove.position.set(-0.38, t3, shelfZ + 0.05);
  const canister = makeShadowMesh(
    new THREE.CylinderGeometry(0.075, 0.075, 0.14, 12),
    new THREE.MeshStandardMaterial({ color: '#e63946', roughness: 0.42, metalness: 0.45 })
  );
  canister.position.y = 0.07;
  stove.add(canister);
  const burner = makeShadowMesh(new THREE.CylinderGeometry(0.045, 0.028, 0.055, 8), steelMat);
  burner.position.y = 0.165;
  stove.add(burner);
  corner.add(stove);

  // Bolsa estanca (dry bag) naranja enrollada
  const dryBag = makeShadowMesh(
    new THREE.CylinderGeometry(0.09, 0.105, 0.28, 10),
    new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.58, flatShading: true })
  );
  dryBag.position.set(-0.1, t3 + 0.14, shelfZ);
  corner.add(dryBag);

  // Binoculares compactos
  const binos = new THREE.Group();
  binos.position.set(0.18, t3 + 0.04, shelfZ + 0.08);
  binos.rotation.y = 0.28;
  [-0.044, 0.044].forEach((bx) => {
    const barrel = makeShadowMesh(new THREE.CylinderGeometry(0.03, 0.04, 0.16, 10), strapMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(bx, 0, 0);
    binos.add(barrel);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.028, 10), new THREE.MeshBasicMaterial({ color: '#38bdf8' }));
    lens.position.set(bx, 0, 0.082);
    binos.add(lens);
  });
  binos.add(makeShadowMesh(new THREE.BoxGeometry(0.055, 0.026, 0.055), strapMat));
  corner.add(binos);

  // Par de walkie-talkies parados con antena
  [0.44, 0.58].forEach((rx) => {
    const r = new THREE.Group();
    r.position.set(rx, t3, shelfZ + 0.04);
    const rb = makeShadowMesh(new THREE.BoxGeometry(0.085, 0.16, 0.05), strapMat);
    rb.position.y = 0.08;
    r.add(rb);
    const ant = makeShadowMesh(new THREE.CylinderGeometry(0.007, 0.009, 0.13, 6), strapMat);
    ant.position.set(-0.022, 0.22, 0);
    r.add(ant);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.01, 6, 6), new THREE.MeshBasicMaterial({ color: '#00f5c4' }));
    led.position.set(0.02, 0.13, 0.028);
    r.add(led);
    corner.add(r);
  });

  // Panel / power bank solar con indicador cian
  const solar = makeShadowMesh(
    new THREE.BoxGeometry(0.24, 0.022, 0.3),
    new THREE.MeshStandardMaterial({ color: '#0d2238', roughness: 0.2, metalness: 0.72 })
  );
  solar.position.set(0.82, t3 + 0.011, shelfZ + 0.02);
  corner.add(solar);
  const solarLed = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.008, 0.02), new THREE.MeshBasicMaterial({ color: '#00f0ff' }));
  solarLed.position.set(0.82, t3 + 0.026, shelfZ + 0.12);
  corner.add(solarLed);

  // --- EN EL SUELO FRENTE AL ESTANTE ---

  // 3. Mochila / bolso de acampada de gran tamaño (frente izquierda)
  const backpack = new THREE.Group();
  backpack.position.set(-0.62, matH, 0.34);
  backpack.rotation.y = 0.28;
  backpack.rotation.x = -0.05;

  const packBase = makeShadowMesh(new THREE.BoxGeometry(0.64, 0.2, 0.42), packDark);
  packBase.position.y = 0.1;
  backpack.add(packBase);
  const packBody = makeShadowMesh(new THREE.BoxGeometry(0.62, 0.86, 0.4), packGreen);
  packBody.position.y = 0.59;
  backpack.add(packBody);
  const packLid = makeShadowMesh(new THREE.BoxGeometry(0.64, 0.19, 0.42), packDark);
  packLid.position.set(0, 1.04, 0.01);
  backpack.add(packLid);
  const frontPocketLower = makeShadowMesh(new THREE.BoxGeometry(0.48, 0.32, 0.13), packDark);
  frontPocketLower.position.set(0, 0.36, 0.22);
  backpack.add(frontPocketLower);
  const frontPocketUpper = makeShadowMesh(new THREE.BoxGeometry(0.44, 0.26, 0.11), packGreen);
  frontPocketUpper.position.set(0, 0.74, 0.22);
  backpack.add(frontPocketUpper);
  const reflectiveStrip = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.038, 0.02), trimOrange);
  reflectiveStrip.position.set(0, 0.8, 0.28);
  backpack.add(reflectiveStrip);
  [-0.34, 0.34].forEach((sx) => {
    const sidePocket = makeShadowMesh(new THREE.BoxGeometry(0.11, 0.42, 0.26), packDark);
    sidePocket.position.set(sx, 0.44, 0.01);
    backpack.add(sidePocket);
  });
  const pocketBottle = makeShadowMesh(
    new THREE.CylinderGeometry(0.044, 0.044, 0.2, 10),
    new THREE.MeshStandardMaterial({ color: '#00a896', roughness: 0.35, metalness: 0.55 })
  );
  pocketBottle.position.set(0.34, 0.7, 0.01);
  backpack.add(pocketBottle);
  [-0.19, 0.19].forEach((sx) => {
    const strap = makeShadowMesh(new THREE.BoxGeometry(0.05, 0.92, 0.024), strapMat);
    strap.position.set(sx, 0.65, 0.218);
    backpack.add(strap);
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.058, 0.034), trimOrange);
    buckle.position.set(sx, 0.92, 0.232);
    backpack.add(buckle);
  });
  const topRoll = makeShadowMesh(
    new THREE.CylinderGeometry(0.11, 0.11, 0.68, 12),
    new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.8, flatShading: true })
  );
  topRoll.rotation.z = Math.PI / 2;
  topRoll.position.set(0, 1.22, -0.02);
  backpack.add(topRoll);
  corner.add(backpack);

  // 4. Par de botas de senderismo (centro frente)
  const leftBoot = createHikingBoot(true);
  leftBoot.position.set(-0.02, matH, 0.46);
  leftBoot.rotation.y = 0.2;
  corner.add(leftBoot);

  const rightBoot = createHikingBoot(false);
  rightBoot.position.set(0.24, matH, 0.5);
  rightBoot.rotation.y = -0.14;
  corner.add(rightBoot);

  // 5. Bolsa larga de carpa / tienda de campaña (derecha frente)
  const tentBag = makeShadowMesh(
    new THREE.CylinderGeometry(0.115, 0.115, 0.78, 10),
    new THREE.MeshStandardMaterial({ color: '#2b5954', roughness: 0.82, flatShading: true })
  );
  tentBag.rotation.x = Math.PI / 2;
  tentBag.rotation.z = -0.22;
  tentBag.position.set(0.68, matH + 0.115, 0.34);
  corner.add(tentBag);
  [-0.2, 0.2].forEach((dz) => {
    const tStrap = new THREE.Mesh(new THREE.TorusGeometry(0.122, 0.015, 6, 12), strapMat);
    tStrap.position.set(0.68 + dz * 0.22, matH + 0.115, 0.34 + dz);
    tStrap.rotation.y = 0.22;
    corner.add(tStrap);
  });

  // 6. Bastones de senderismo (par) apoyados contra el lateral derecho del estante
  [-0.04, 0.05].forEach((offset, idx) => {
    const pole = new THREE.Group();
    pole.position.set(0.96 + offset * 0.6, matH, 0.14 + idx * 0.05);
    pole.rotation.z = 0.16 + idx * 0.04;
    pole.rotation.x = -0.24;
    const shaft = makeShadowMesh(new THREE.CylinderGeometry(0.015, 0.012, 1.28, 6), steelMat);
    shaft.position.y = 0.64;
    pole.add(shaft);
    const grip = makeShadowMesh(
      new THREE.CylinderGeometry(0.026, 0.022, 0.18, 8),
      new THREE.MeshStandardMaterial({ color: '#8d5b34', roughness: 0.82 })
    );
    grip.position.y = 1.24;
    pole.add(grip);
    const wristStrap = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.008, 6, 10), trimOrange);
    wristStrap.position.set(0.032, 1.26, 0);
    pole.add(wristStrap);
    const basket = makeShadowMesh(new THREE.CylinderGeometry(0.052, 0.052, 0.014, 10), strapMat);
    basket.position.y = 0.09;
    pole.add(basket);
    corner.add(pole);
  });

  // Hitbox interactivo que cubre todo el estante y los implementos del suelo
  const campHitbox = new THREE.Mesh(
    new THREE.BoxGeometry(2.35, 1.9, 1.7),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  campHitbox.position.set(0, 0.92, 0.06);
  campHitbox.userData.activityId = 'senderismo';
  corner.add(campHitbox);
  interactiveMeshes.push(campHitbox);

  if (activityData) {
    activitiesMap.set('senderismo', {
      data: activityData,
      object: corner,
      focusPos: new THREE.Vector3(7.6, 3.8, -0.5),
      focusTarget: new THREE.Vector3(4.78, 0.86, -4.85),
      focusZoom: 2.15,
      rimMat: matBorder.material,
      baseOpacity: 0.35
    });
  }

  scene.add(corner);
}

/* ==========================================================================
   MESA DE TRABAJO DE HARDWARE (FRENTE A LA PARED DEL LOGO CLÚSTER)
   ========================================================================== */

function createMotherboardProp(pcbColor = '#0f4c3a', accentHex = '#00f0ff') {
  const mobo = new THREE.Group();
  const pcb = makeShadowMesh(
    new THREE.BoxGeometry(0.46, 0.022, 0.36),
    new THREE.MeshStandardMaterial({ color: pcbColor, roughness: 0.52, metalness: 0.18 })
  );
  mobo.add(pcb);

  // Socket CPU metálico
  const socket = makeShadowMesh(
    new THREE.BoxGeometry(0.11, 0.018, 0.11),
    new THREE.MeshStandardMaterial({ color: '#cfd8e3', roughness: 0.32, metalness: 0.78 })
  );
  socket.position.set(-0.08, 0.018, -0.05);
  mobo.add(socket);

  // 4 ranuras paralelas de memoria RAM
  const ramMat = new THREE.MeshStandardMaterial({ color: '#1b263b', roughness: 0.45 });
  for (let i = 0; i < 4; i++) {
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.018, 0.15), ramMat);
    slot.position.set(0.05 + i * 0.024, 0.018, -0.045);
    mobo.add(slot);
  }

  // Ranuras PCIe
  const pcieMat = new THREE.MeshStandardMaterial({ color: accentHex, emissive: accentHex, emissiveIntensity: 0.28, roughness: 0.35 });
  [0.06, 0.115].forEach((pz) => {
    const pcie = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.018, 0.02), pcieMat);
    pcie.position.set(-0.04, 0.018, pz);
    mobo.add(pcie);
  });

  // Disipador VRM / Chipset
  const heatsink = makeShadowMesh(
    new THREE.BoxGeometry(0.075, 0.032, 0.13),
    new THREE.MeshStandardMaterial({ color: '#2b3648', roughness: 0.35, metalness: 0.72 })
  );
  heatsink.position.set(-0.18, 0.024, -0.04);
  mobo.add(heatsink);

  // Batería CMOS
  const cmos = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, 0.012, 10),
    new THREE.MeshStandardMaterial({ color: '#d8e2ec', roughness: 0.2, metalness: 0.9 })
  );
  cmos.position.set(0.14, 0.018, 0.1);
  mobo.add(cmos);

  return mobo;
}

function createPowerSupplyProp(accentHex = '#ff9f1c') {
  const psu = new THREE.Group();
  const body = makeShadowMesh(
    new THREE.BoxGeometry(0.32, 0.18, 0.28),
    new THREE.MeshStandardMaterial({ color: '#1b2230', roughness: 0.42, metalness: 0.68 })
  );
  body.position.y = 0.09;
  psu.add(body);

  // Rejilla superior del ventilador
  const grille = new THREE.Mesh(
    new THREE.CylinderGeometry(0.095, 0.095, 0.012, 14),
    new THREE.MeshStandardMaterial({ color: '#0f141e', roughness: 0.6, metalness: 0.4 })
  );
  grille.position.y = 0.182;
  psu.add(grille);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.095, 0.008, 6, 16),
    new THREE.MeshStandardMaterial({ color: '#7b8aa1', roughness: 0.3, metalness: 0.85 })
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.185;
  psu.add(ring);

  // Etiqueta lateral de potencia
  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(0.2, 0.07),
    new THREE.MeshBasicMaterial({ color: accentHex })
  );
  label.position.set(0, 0.09, 0.142);
  psu.add(label);

  return psu;
}

function createHardDriveProp(ledColor = '#00f5c4') {
  const hdd = new THREE.Group();
  const chassis = makeShadowMesh(
    new THREE.BoxGeometry(0.06, 0.22, 0.28),
    new THREE.MeshStandardMaterial({ color: '#1c2433', roughness: 0.45, metalness: 0.62 })
  );
  chassis.position.y = 0.11;
  hdd.add(chassis);

  // Tapa metálica plateada
  const topPlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.012, 0.19, 0.24),
    new THREE.MeshStandardMaterial({ color: '#cfd8e3', roughness: 0.25, metalness: 0.85 })
  );
  topPlate.position.set(0.029, 0.11, 0);
  hdd.add(topPlate);

  // Etiqueta blanca/azul minimalista
  const sticker = new THREE.Mesh(
    new THREE.BoxGeometry(0.014, 0.09, 0.14),
    new THREE.MeshBasicMaterial({ color: '#0ea5e9' })
  );
  sticker.position.set(0.031, 0.115, 0.01);
  hdd.add(sticker);

  // Mini LED frontal de estado
  const led = new THREE.Mesh(
    new THREE.BoxGeometry(0.018, 0.016, 0.012),
    new THREE.MeshBasicMaterial({ color: ledColor })
  );
  led.position.set(0, 0.04, 0.142);
  hdd.add(led);

  return hdd;
}

function createPcCaseProp(width, height, depth, accentHex = '#00f0ff', bodyColor = '#141c2b') {
  const pc = new THREE.Group();
  const body = makeShadowMesh(
    new THREE.BoxGeometry(width, height, depth),
    new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.36, metalness: 0.72 })
  );
  body.position.y = height / 2;
  pc.add(body);

  // Panel frontal con franja LED limpia
  const frontStrip = new THREE.Mesh(
    new THREE.BoxGeometry(0.024, height * 0.78, 0.018),
    new THREE.MeshBasicMaterial({ color: accentHex })
  );
  frontStrip.position.set(width * 0.34, height * 0.5, depth / 2 + 0.008);
  pc.add(frontStrip);

  // Botón de encendido superior
  const powerBtn = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016, 0.016, 0.012, 10),
    new THREE.MeshBasicMaterial({ color: accentHex })
  );
  powerBtn.position.set(0, height + 0.005, depth * 0.34);
  pc.add(powerBtn);

  // Ventana lateral sutil
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(depth * 0.72, height * 0.68),
    new THREE.MeshStandardMaterial({
      color: '#09111f',
      emissive: accentHex,
      emissiveIntensity: 0.14,
      roughness: 0.12,
      metalness: 0.85,
      transparent: true,
      opacity: 0.82
    })
  );
  glass.rotation.y = -Math.PI / 2;
  glass.position.set(-width / 2 - 0.005, height * 0.54, 0);
  pc.add(glass);

  return pc;
}

function buildHardwareWorkbench(activityData) {
  const bench = new THREE.Group();
  // Centrada justo frente a la pared del logo CLÚSTER
  bench.position.set(0, 0, -5.05);

  const tableW = 3.9;
  const tableD = 0.92;
  const mainY = 0.88;
  const lowerY = 0.24;
  const upperY = 1.32;

  const frameMat = sharedMaterials.darkMetal;
  const surfaceMat = sharedMaterials.deskTop;
  const trimMat = new THREE.MeshBasicMaterial({ color: '#00f0ff', transparent: true, opacity: 0.7 });

  // Estructura de patas / parales laterales e intermedios
  const legX = [-tableW / 2 + 0.08, -0.62, 0.62, tableW / 2 - 0.08];
  legX.forEach((lx) => {
    const frontLeg = makeShadowMesh(new THREE.BoxGeometry(0.07, mainY, 0.07), frameMat);
    frontLeg.position.set(lx, mainY / 2, tableD / 2 - 0.07);
    bench.add(frontLeg);

    const backLeg = makeShadowMesh(new THREE.BoxGeometry(0.07, upperY, 0.07), frameMat);
    backLeg.position.set(lx, upperY / 2, -tableD / 2 + 0.07);
    bench.add(backLeg);
  });

  // Tramo inferior (repisa baja)
  const lowerShelf = makeShadowMesh(new THREE.BoxGeometry(tableW - 0.08, 0.05, tableD - 0.08), surfaceMat);
  lowerShelf.position.y = lowerY;
  bench.add(lowerShelf);

  // Superficie principal de trabajo
  const mainTop = makeShadowMesh(new THREE.BoxGeometry(tableW, 0.065, tableD), surfaceMat);
  mainTop.position.y = mainY;
  bench.add(mainTop);

  // Tira LED frontal limpia
  const ledEdge = new THREE.Mesh(new THREE.BoxGeometry(tableW - 0.1, 0.024, 0.022), trimMat);
  ledEdge.position.set(0, mainY, tableD / 2 + 0.008);
  bench.add(ledEdge);

  // Tramo superior escalonado (bajo el logo CLÚSTER sin taparlo)
  const upperShelf = makeShadowMesh(new THREE.BoxGeometry(tableW - 0.16, 0.045, 0.44), surfaceMat);
  upperShelf.position.set(0, upperY, -tableD / 2 + 0.24);
  bench.add(upperShelf);

  const upperEdge = new THREE.Mesh(
    new THREE.BoxGeometry(tableW - 0.22, 0.018, 0.018),
    new THREE.MeshBasicMaterial({ color: '#00f5c4', transparent: true, opacity: 0.65 })
  );
  upperEdge.position.set(0, upperY, -tableD / 2 + 0.465);
  bench.add(upperEdge);

  // --- TRAMO INFERIOR (y = lowerY + 0.025) ---
  const lTop = lowerY + 0.025;
  // Izquierda: 3 fuentes de poder de respaldo ordenadas en fila
  [-1.55, -1.12, -0.69].forEach((px, i) => {
    const psu = createPowerSupplyProp(i === 1 ? '#00f5c4' : '#ff9f1c');
    psu.position.set(px, lTop, 0.04);
    bench.add(psu);
  });

  // Centro: 2 bandejas ordenadas con discos duros de archivo
  const caddyMat = new THREE.MeshStandardMaterial({ color: '#243046', roughness: 0.5, metalness: 0.6 });
  const lowerCaddy = makeShadowMesh(new THREE.BoxGeometry(0.76, 0.04, 0.34), caddyMat);
  lowerCaddy.position.set(0.02, lTop + 0.02, 0.06);
  bench.add(lowerCaddy);
  for (let i = 0; i < 6; i++) {
    const hdd = createHardDriveProp(i % 2 === 0 ? '#00f0ff' : '#00f5c4');
    hdd.position.set(-0.28 + i * 0.12, lTop + 0.04, 0.06);
    bench.add(hdd);
  }

  // Esquina derecha: 3 cases / gabinetes (cages) perfectamente alineados
  const pc1 = createPcCaseProp(0.24, 0.52, 0.48, '#00f0ff', '#131a29');
  pc1.position.set(0.96, lTop, 0.02);
  bench.add(pc1);

  const pc2 = createPcCaseProp(0.22, 0.44, 0.42, '#00f5c4', '#1d2638');
  pc2.position.set(1.28, lTop, 0.04);
  bench.add(pc2);

  const pc3 = createPcCaseProp(0.26, 0.36, 0.38, '#c77dff', '#263147');
  pc3.position.set(1.62, lTop, 0.06);
  bench.add(pc3);

  // --- SUPERFICIE PRINCIPAL (y = mainY + 0.032) ---
  const mTop = mainY + 0.032;
  // Izquierda: 2 tarjetas madres organizadas sobre tapetes antiestáticos
  [-1.44, -0.84].forEach((mx, i) => {
    const antiMat = new THREE.Mesh(
      new THREE.BoxGeometry(0.52, 0.008, 0.42),
      new THREE.MeshStandardMaterial({ color: '#101824', roughness: 0.9 })
    );
    antiMat.position.set(mx, mTop + 0.004, 0.14);
    bench.add(antiMat);

    const mobo = createMotherboardProp(i === 0 ? '#0f4c3a' : '#1b2a4a', i === 0 ? '#00f5c4' : '#00f0ff');
    mobo.position.set(mx, mTop + 0.019, 0.14);
    bench.add(mobo);
  });

  // Centro: 3 fuentes de poder alineadas con separación uniforme
  [-0.26, 0.18, 0.62].forEach((px, i) => {
    const psu = createPowerSupplyProp(i === 0 ? '#00f0ff' : i === 1 ? '#ff9f1c' : '#c77dff');
    psu.position.set(px, mTop, 0.14);
    bench.add(psu);
  });

  // Derecha: 5 discos duros en base organizadora vertical
  const topCaddy = makeShadowMesh(new THREE.BoxGeometry(0.68, 0.036, 0.34), caddyMat);
  topCaddy.position.set(1.36, mTop + 0.018, 0.14);
  bench.add(topCaddy);
  for (let i = 0; i < 5; i++) {
    const hdd = createHardDriveProp(i % 2 === 0 ? '#00f5c4' : '#ff9f1c');
    hdd.position.set(1.12 + i * 0.12, mTop + 0.036, 0.14);
    bench.add(hdd);
  }

  // --- TRAMO SUPERIOR (y = upperY + 0.022) ---
  const uTop = upperY + 0.022;
  const uZ = -tableD / 2 + 0.24;
  // Izquierda: 2 tarjetas madres inclinadas en soporte expositor
  [-1.35, -0.7].forEach((mx, i) => {
    const moboStand = createMotherboardProp(i === 0 ? '#183a37' : '#231f42', i === 0 ? '#00f5c4' : '#c77dff');
    moboStand.position.set(mx, uTop + 0.17, uZ);
    moboStand.rotation.x = 1.18;
    bench.add(moboStand);
  });

  // Centro: 4 SSD / discos compactos ordenados en línea
  for (let i = 0; i < 4; i++) {
    const ssd = makeShadowMesh(
      new THREE.BoxGeometry(0.14, 0.026, 0.2),
      new THREE.MeshStandardMaterial({ color: i % 2 === 0 ? '#1d2b44' : '#27344f', roughness: 0.38, metalness: 0.65 })
    );
    ssd.position.set(-0.18 + i * 0.2, uTop + 0.013, uZ + 0.02);
    bench.add(ssd);

    const ssdStripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.008, 0.04),
      new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? '#00f0ff' : '#ff9f1c' })
    );
    ssdStripe.position.set(-0.18 + i * 0.2, uTop + 0.028, uZ + 0.05);
    bench.add(ssdStripe);
  }

  // Derecha del tramo superior: 2 mini cases (cages compactos) en esquina
  const miniCase1 = createPcCaseProp(0.24, 0.28, 0.3, '#00f0ff', '#162032');
  miniCase1.position.set(1.18, uTop, uZ);
  bench.add(miniCase1);

  const miniCase2 = createPcCaseProp(0.24, 0.24, 0.28, '#ff9f1c', '#1f293c');
  miniCase2.position.set(1.52, uTop, uZ);
  bench.add(miniCase2);

  // Hitbox interactivo de la mesa de hardware (Asistencia de compras)
  const benchHitbox = new THREE.Mesh(
    new THREE.BoxGeometry(tableW + 0.16, 1.65, tableD + 0.2),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  benchHitbox.position.set(0, 0.84, 0.04);
  benchHitbox.userData.activityId = 'asistencia-compras';
  bench.add(benchHitbox);
  interactiveMeshes.push(benchHitbox);

  if (activityData) {
    activitiesMap.set('asistencia-compras', {
      data: activityData,
      object: bench,
      focusPos: new THREE.Vector3(0.4, 3.6, 0.6),
      focusTarget: new THREE.Vector3(0, 0.92, -5.05),
      focusZoom: 2.05
    });
  }

  scene.add(bench);
}

/* ==========================================================================
   ESTANTE EN L DE ARCHIVO HISTÓRICO (ESQUINA TRASERA IZQUIERDA)
   ========================================================================== */

function createHistoricalPlanTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 384;
  const ctx = canvas.getContext('2d');

  // Fondo pergamino antiguo
  ctx.fillStyle = '#e5d5b5';
  ctx.fillRect(0, 0, 512, 384);

  // Marco doble tinta sepia
  ctx.strokeStyle = '#4a3520';
  ctx.lineWidth = 4;
  ctx.strokeRect(12, 12, 488, 360);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(20, 20, 472, 344);

  // Grilla fina de estudio
  ctx.strokeStyle = 'rgba(74, 53, 32, 0.16)';
  ctx.lineWidth = 1;
  for (let x = 20; x <= 492; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 20);
    ctx.lineTo(x, 364);
    ctx.stroke();
  }
  for (let y = 20; y <= 364; y += 48) {
    ctx.beginPath();
    ctx.moveTo(20, y);
    ctx.lineTo(492, y);
    ctx.stroke();
  }

  // Plano geométrico tipo fortificación / costa histórica
  ctx.strokeStyle = '#5c3d22';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(95, 195);
  ctx.lineTo(145, 125);
  ctx.lineTo(245, 125);
  ctx.lineTo(285, 195);
  ctx.lineTo(245, 265);
  ctx.lineTo(145, 265);
  ctx.closePath();
  ctx.stroke();

  // Ejes internos
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(145, 125);
  ctx.lineTo(245, 265);
  ctx.moveTo(245, 125);
  ctx.lineTo(145, 265);
  ctx.stroke();

  // Rosa de los vientos pequeña a la derecha
  ctx.strokeStyle = '#6b4226';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(395, 140, 36, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#8b2f23';
  ctx.beginPath();
  ctx.moveTo(395, 108);
  ctx.lineTo(404, 140);
  ctx.lineTo(386, 140);
  ctx.closePath();
  ctx.fill();

  // Líneas simulando anotaciones históricas
  ctx.fillStyle = 'rgba(74, 53, 32, 0.55)';
  [215, 232, 249, 266].forEach((y, i) => {
    ctx.fillRect(330, y, 130 - i * 16, 4);
  });

  ctx.fillStyle = '#3e2c1a';
  ctx.font = '700 16px "Space Grotesk", serif';
  ctx.fillText('PLANO HISTÓRICO · ARCHIVO', 38, 52);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function buildHistoricalArchiveShelf(activityData) {
  const archive = new THREE.Group();
  // Esquina trasera izquierda (bajo el mapa de La Guaira y junto al monitor vertical)
  const metalMat = sharedMaterials.darkMetal;
  const woodMat = new THREE.MeshStandardMaterial({ color: '#4a3525', roughness: 0.78, flatShading: true });
  const woodDarkMat = new THREE.MeshStandardMaterial({ color: '#332419', roughness: 0.82, flatShading: true });
  const parchmentMat = new THREE.MeshStandardMaterial({ color: '#e6d5b2', roughness: 0.82 });
  const blueprintMat = new THREE.MeshStandardMaterial({ color: '#2b6cb0', roughness: 0.65 });
  const brassMat = new THREE.MeshStandardMaterial({ color: '#d4a64a', roughness: 0.3, metalness: 0.8 });
  const ribbonMat = new THREE.MeshStandardMaterial({ color: '#a4161a', roughness: 0.55 });

  const shelfLevels = [0.24, 0.78, 1.28];
  const shelfThick = 0.04;
  const totalH = 1.32;

  // Ala trasera (a lo largo de X): x in [-5.55, -3.58], z in [-5.55, -4.97]
  const backW = 1.97;
  const wingD = 0.58;
  const backCenterX = -5.55 + backW / 2; // -4.565
  const backCenterZ = -5.55 + wingD / 2; // -5.26

  // Ala izquierda (a lo largo de Z): x in [-5.55, -4.97], z in [-4.97, -3.05]
  const leftL = 1.92;
  const leftCenterX = -5.55 + wingD / 2; // -5.26
  const leftCenterZ = -4.97 + leftL / 2; // -4.01

  // Tablas de los 3 niveles en forma de L
  shelfLevels.forEach((sy) => {
    const backBoard = makeShadowMesh(new THREE.BoxGeometry(backW, shelfThick, wingD), woodMat);
    backBoard.position.set(backCenterX, sy, backCenterZ);
    archive.add(backBoard);

    const leftBoard = makeShadowMesh(new THREE.BoxGeometry(wingD, shelfThick, leftL), woodMat);
    leftBoard.position.set(leftCenterX, sy, leftCenterZ);
    archive.add(leftBoard);
  });

  // Parales verticales metálicos
  const posts = [
    [-5.52, -5.52],
    [-3.62, -5.52],
    [-3.62, -5.0],
    [-5.0, -5.0],
    [-5.52, -3.08],
    [-5.0, -3.08],
    [-4.56, -5.52],
    [-5.52, -4.05]
  ];
  posts.forEach(([px, pz]) => {
    const p = makeShadowMesh(new THREE.BoxGeometry(0.05, totalH, 0.05), metalMat);
    p.position.set(px, totalH / 2, pz);
    archive.add(p);
  });

  // Helper para fila ordenada de libros
  const bookColors = ['#6b2d2d', '#2b4c3f', '#243b55', '#7f5539', '#4a3f55', '#8a6d3b', '#1d3557', '#582f0e'];
  function addBookRow(x, y, z, count, alongX = true) {
    let offset = 0;
    for (let i = 0; i < count; i++) {
      const thick = 0.052 + (i % 3) * 0.012;
      const h = 0.25 + ((i * 7) % 5) * 0.018;
      const d = 0.22;
      const mat = new THREE.MeshStandardMaterial({
        color: bookColors[(i + Math.round(x * 3)) % bookColors.length],
        roughness: 0.72,
        flatShading: true
      });
      const geo = alongX
        ? new THREE.BoxGeometry(thick, h, d)
        : new THREE.BoxGeometry(d, h, thick);
      const book = makeShadowMesh(geo, mat);
      if (alongX) {
        book.position.set(x + offset + thick / 2, y + h / 2, z);
      } else {
        book.position.set(x, y + h / 2, z + offset + thick / 2);
      }
      archive.add(book);
      offset += thick + 0.008;
    }
  }

  // Helper para pergamino o plano enrollado
  function addScroll(x, y, z, len = 0.42, rotY = 0, isBlueprint = false) {
    const s = makeShadowMesh(
      new THREE.CylinderGeometry(0.036, 0.036, len, 10),
      isBlueprint ? blueprintMat : parchmentMat
    );
    s.rotation.x = Math.PI / 2;
    s.rotation.z = rotY;
    s.position.set(x, y + 0.036, z);
    archive.add(s);

    const tie = new THREE.Mesh(
      new THREE.TorusGeometry(0.038, 0.007, 6, 12),
      isBlueprint ? parchmentMat : ribbonMat
    );
    tie.position.set(x, y + 0.036, z);
    tie.rotation.y = -rotY;
    archive.add(tie);
  }

  // Helper para caja de archivo histórico
  function addArchiveBox(x, y, z, color, rotY = 0) {
    const box = new THREE.Group();
    box.position.set(x, y, z);
    box.rotation.y = rotY;
    const body = makeShadowMesh(
      new THREE.BoxGeometry(0.32, 0.24, 0.36),
      new THREE.MeshStandardMaterial({ color, roughness: 0.78 })
    );
    body.position.y = 0.12;
    box.add(body);
    const label = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 0.012), brassMat);
    label.position.set(0, 0.15, 0.184);
    box.add(label);
    archive.add(box);
  }

  const y1 = shelfLevels[0] + shelfThick / 2;
  const y2 = shelfLevels[1] + shelfThick / 2;
  const y3 = shelfLevels[2] + shelfThick / 2;

  // --- NIVEL INFERIOR: cajas de archivo, libros grandes y porta-planos ---
  addArchiveBox(-4.62, y1, -5.26, '#3d405b', 0);
  addArchiveBox(-4.22, y1, -5.26, '#6d597a', 0);
  addArchiveBox(-3.82, y1, -5.26, '#3b5941', 0);

  // Porta-pergaminos / tubo cilíndrico de planos en la esquina interior
  const holder = makeShadowMesh(new THREE.CylinderGeometry(0.15, 0.14, 0.34, 10), woodDarkMat);
  holder.position.set(-5.24, y1 + 0.17, -4.62);
  archive.add(holder);
  [
    { dx: -0.05, dz: -0.03, h: 0.56, bp: false },
    { dx: 0.05, dz: -0.04, h: 0.62, bp: true },
    { dx: -0.02, dz: 0.05, h: 0.52, bp: true },
    { dx: 0.06, dz: 0.04, h: 0.5, bp: false }
  ].forEach((r) => {
    const tube = makeShadowMesh(
      new THREE.CylinderGeometry(0.034, 0.034, r.h, 10),
      r.bp ? blueprintMat : parchmentMat
    );
    tube.position.set(-5.24 + r.dx, y1 + r.h / 2 + 0.05, -4.62 + r.dz);
    archive.add(tube);
  });

  // Cajas de documentos y libros en el ala izquierda inferior
  addArchiveBox(-5.26, y1, -3.95, '#5c4632', Math.PI / 2);
  addArchiveBox(-5.26, y1, -3.45, '#2b4c3f', Math.PI / 2);

  // --- NIVEL MEDIO: filas de libros, carpetas de documentos y pergaminos ---
  addBookRow(-4.88, y2, -5.28, 9, true);
  // Pila de carpetas de documentos históricos (manila / crema)
  for (let i = 0; i < 4; i++) {
    const folder = makeShadowMesh(
      new THREE.BoxGeometry(0.32, 0.034, 0.24),
      new THREE.MeshStandardMaterial({ color: i % 2 === 0 ? '#d8c39e' : '#c9b28a', roughness: 0.85 })
    );
    folder.position.set(-3.92, y2 + 0.017 + i * 0.034, -5.26);
    folder.rotation.y = (i % 2 === 0 ? 1 : -1) * 0.06;
    archive.add(folder);
  }

  // Libros + pergaminos en el ala izquierda media
  addBookRow(-5.28, y2, -4.68, 8, false);
  addScroll(-5.24, y2, -3.72, 0.44, 1.48, false);
  addScroll(-5.15, y2, -3.6, 0.4, 1.56, true);
  addScroll(-5.28, y2 + 0.062, -3.66, 0.38, 1.52, false);

  // --- NIVEL SUPERIOR: plano histórico desplegado, lupa, libros y lámpara ---
  const planTex = createHistoricalPlanTexture();
  const planSheet = makeShadowMesh(
    new THREE.PlaneGeometry(0.58, 0.44),
    new THREE.MeshStandardMaterial({ map: planTex, roughness: 0.8, side: THREE.DoubleSide }),
    false,
    true
  );
  planSheet.rotation.x = -Math.PI / 2;
  planSheet.rotation.z = 0.08;
  planSheet.position.set(-4.35, y3 + 0.008, -5.24);
  archive.add(planSheet);

  // Lupa de investigación junto al plano
  const lensRim = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.009, 6, 16), brassMat);
  lensRim.rotation.x = Math.PI / 2;
  lensRim.position.set(-4.1, y3 + 0.014, -5.12);
  archive.add(lensRim);
  const handle = makeShadowMesh(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 6), woodDarkMat);
  handle.rotation.z = Math.PI / 2;
  handle.rotation.y = -0.6;
  handle.position.set(-4.04, y3 + 0.014, -5.06);
  archive.add(handle);

  // Planos azules enrollados en el ala trasera derecha
  addScroll(-3.82, y3, -5.26, 0.42, 0.05, true);
  addScroll(-3.72, y3, -5.24, 0.4, -0.04, true);

  // Lámpara cálida de lectura en la esquina del estante
  const lamp = new THREE.Group();
  lamp.position.set(-5.26, y3, -5.24);
  lamp.add(makeShadowMesh(new THREE.CylinderGeometry(0.08, 0.095, 0.035, 10), brassMat));
  const stem = makeShadowMesh(new THREE.CylinderGeometry(0.014, 0.014, 0.28, 8), brassMat);
  stem.position.y = 0.15;
  lamp.add(stem);
  const shade = new THREE.Mesh(
    new THREE.ConeGeometry(0.11, 0.1, 10),
    new THREE.MeshStandardMaterial({ color: '#1b6b50', emissive: '#144d3a', emissiveIntensity: 0.4, roughness: 0.35 })
  );
  shade.position.y = 0.3;
  lamp.add(shade);
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.038, 8, 8),
    new THREE.MeshBasicMaterial({ color: '#ffe39f' })
  );
  bulb.position.y = 0.25;
  lamp.add(bulb);
  const readLight = new THREE.PointLight('#ffd27d', 1.15, 3.6, 1.9);
  readLight.position.set(0.18, 0.28, 0.18);
  lamp.add(readLight);
  archive.add(lamp);

  // Libros + documentos en el ala izquierda superior
  addBookRow(-5.28, y3, -4.72, 6, false);
  for (let i = 0; i < 3; i++) {
    const doc = makeShadowMesh(
      new THREE.BoxGeometry(0.32, 0.026, 0.26),
      new THREE.MeshStandardMaterial({ color: i === 1 ? '#e6d5b2' : '#d6c198', roughness: 0.85 })
    );
    doc.position.set(-5.26, y3 + 0.013 + i * 0.026, -3.55);
    doc.rotation.y = (i - 1) * 0.08;
    archive.add(doc);
  }

  scene.add(archive);

  // Hitbox interactivo del estante en L (Archivo de investigación)
  const backHit = new THREE.Mesh(
    new THREE.BoxGeometry(backW + 0.14, totalH + 0.25, wingD + 0.16),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  backHit.position.set(backCenterX, totalH / 2 + 0.08, backCenterZ);
  backHit.userData.activityId = 'archivo-investigacion';
  archive.add(backHit);

  const leftHit = new THREE.Mesh(
    new THREE.BoxGeometry(wingD + 0.16, totalH + 0.25, leftL + 0.14),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  leftHit.position.set(leftCenterX, totalH / 2 + 0.08, leftCenterZ);
  leftHit.userData.activityId = 'archivo-investigacion';
  archive.add(leftHit);

  interactiveMeshes.push(backHit, leftHit);

  if (activityData) {
    activitiesMap.set('archivo-investigacion', {
      data: activityData,
      object: archive,
      focusPos: new THREE.Vector3(-0.6, 3.5, -0.5),
      focusTarget: new THREE.Vector3(-4.65, 0.78, -4.45),
      focusZoom: 2.15
    });
  }
}

/* ==========================================================================
   DRON FLOTANTE Y PARTÍCULAS AMBIENTALES
   ========================================================================== */

function buildRobotVacuum() {
  const group = new THREE.Group();

  // Cuerpo circular bajo estilo aspiradora robótica moderna
  const body = makeShadowMesh(
    new THREE.CylinderGeometry(0.31, 0.32, 0.11, 20),
    new THREE.MeshStandardMaterial({ color: '#1a2335', roughness: 0.34, metalness: 0.65 })
  );
  body.position.y = 0.055;
  group.add(body);

  // Tapa superior mate con detalle sutil
  const topPlate = new THREE.Mesh(
    new THREE.CylinderGeometry(0.25, 0.27, 0.025, 20),
    new THREE.MeshStandardMaterial({ color: '#26334d', roughness: 0.42, metalness: 0.55 })
  );
  topPlate.position.y = 0.115;
  group.add(topPlate);

  // Aro frontal / parachoques LED cian
  const bumper = new THREE.Mesh(
    new THREE.TorusGeometry(0.305, 0.012, 6, 28),
    new THREE.MeshBasicMaterial({ color: '#00f0ff', transparent: true, opacity: 0.85 })
  );
  bumper.rotation.x = Math.PI / 2;
  bumper.position.y = 0.068;
  group.add(bumper);

  // Barra de luz frontal para detectar el frente del robot
  const frontLight = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.02, 0.03),
    new THREE.MeshBasicMaterial({ color: '#00f5c4' })
  );
  frontLight.position.set(0, 0.08, 0.31);
  group.add(frontLight);

  // Torreta LIDAR superior
  const lidar = makeShadowMesh(
    new THREE.CylinderGeometry(0.08, 0.085, 0.05, 14),
    new THREE.MeshStandardMaterial({ color: '#0f1624', roughness: 0.25, metalness: 0.8 })
  );
  lidar.position.set(0, 0.145, 0.02);
  group.add(lidar);

  const lidarRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.082, 0.009, 6, 16),
    new THREE.MeshBasicMaterial({ color: '#00f5c4' })
  );
  lidarRing.rotation.x = Math.PI / 2;
  lidarRing.position.set(0, 0.165, 0.02);
  group.add(lidarRing);

  // Cepillos laterales giratorios (izquierdo y derecho al frente)
  const brushes = [];
  [-0.2, 0.2].forEach((bx) => {
    const brushPivot = new THREE.Group();
    brushPivot.position.set(bx, 0.025, 0.24);
    for (let i = 0; i < 3; i++) {
      const bristle = new THREE.Mesh(
        new THREE.BoxGeometry(0.014, 0.012, 0.13),
        new THREE.MeshBasicMaterial({ color: '#00f0ff', transparent: true, opacity: 0.78 })
      );
      bristle.rotation.y = (i * Math.PI) / 3;
      brushPivot.add(bristle);
    }
    group.add(brushPivot);
    brushes.push(brushPivot);
  });

  // Luz puntual muy sutil sobre el piso
  const glow = new THREE.PointLight('#00f0ff', 0.45, 2.0, 2);
  glow.position.set(0, 0.22, 0.2);
  group.add(glow);

  // Grafo de puntos seguros y libres de obstáculos en toda la habitación.
  // Cada arista representa un tramo recto despejado (sin chocar con escritorio, mascotas, trípodes ni estantes).
  const nodes = {
    F_L: { x: -3.75, z: 4.35, neighbors: ['F_CL', 'F_MID_L', 'F_C'] },
    F_MID_L: { x: -2.4, z: 4.9, neighbors: ['F_L', 'F_CL', 'F_CR', 'F_MID_R'] },
    F_CL: { x: -1.1, z: 4.45, neighbors: ['F_L', 'F_MID_L', 'F_C', 'F_CR', 'F_MID_R'] },
    F_C: { x: 0.0, z: 2.85, neighbors: ['F_L', 'F_CL', 'F_CR', 'F_R', 'L_MID', 'R_MID'] },
    F_CR: { x: 1.1, z: 4.45, neighbors: ['F_CL', 'F_C', 'F_R', 'F_MID_R', 'F_MID_L'] },
    F_MID_R: { x: 2.5, z: 4.9, neighbors: ['F_CR', 'F_R', 'F_MID_L', 'F_CL'] },
    F_R: { x: 3.75, z: 4.35, neighbors: ['F_CR', 'F_MID_R', 'F_C'] },
    L_MID: { x: -2.9, z: 1.45, neighbors: ['F_C', 'L_BACK'] },
    L_BACK: { x: -3.05, z: -2.65, neighbors: ['L_MID', 'B_L', 'B_MID_L', 'B_C'] },
    R_MID: { x: 3.15, z: 1.45, neighbors: ['F_C', 'R_BACK'] },
    R_BACK: { x: 3.1, z: -2.65, neighbors: ['R_MID', 'B_R', 'B_MID_R', 'B_C'] },
    B_L: { x: -2.55, z: -2.95, neighbors: ['L_BACK', 'B_C', 'B_R', 'B_MID_R'] },
    B_MID_L: { x: -1.35, z: -3.65, neighbors: ['L_BACK', 'B_C', 'B_MID_R', 'B_R'] },
    B_C: { x: 0.0, z: -2.85, neighbors: ['B_L', 'B_R', 'L_BACK', 'R_BACK', 'B_MID_L', 'B_MID_R'] },
    B_MID_R: { x: 1.45, z: -3.65, neighbors: ['R_BACK', 'B_C', 'B_MID_L', 'B_L'] },
    B_R: { x: 2.65, z: -2.95, neighbors: ['R_BACK', 'B_C', 'B_L', 'B_MID_L'] }
  };

  const startKey = 'F_C';
  const nextKey = 'F_MID_R';
  group.position.set(nodes[startKey].x, 0, nodes[startKey].z);

  vacuumRig = {
    group,
    brushes,
    nodes,
    currentKey: startKey,
    prevKey: null,
    targetKey: nextKey,
    yaw: 0,
    turning: false,
    speed: 1.55
  };

  scene.add(group);
}

function buildDrone() {
  const rig = new THREE.Group();

  const body = makeShadowMesh(
    new THREE.OctahedronGeometry(0.24, 1),
    new THREE.MeshStandardMaterial({ color: '#1b2438', roughness: 0.3, metalness: 0.8 })
  );
  body.scale.set(1.15, 0.65, 1.15);
  rig.add(body);

  const eye = new THREE.Mesh(
    new THREE.SphereGeometry(0.1, 12, 12),
    new THREE.MeshBasicMaterial({ color: '#00f0ff' })
  );
  eye.position.set(0, -0.02, 0.19);
  rig.add(eye);

  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(0.35, 0.022, 8, 28),
    new THREE.MeshBasicMaterial({ color: '#00f0ff', transparent: true, opacity: 0.8 })
  );
  halo.rotation.x = Math.PI / 2;
  rig.add(halo);

  const beam = new THREE.Mesh(
    new THREE.ConeGeometry(0.4, 1.25, 16, 1, true),
    new THREE.MeshBasicMaterial({
      color: '#00f0ff',
      transparent: true,
      opacity: 0.08,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  beam.position.y = -0.72;
  rig.add(beam);

  const light = new THREE.PointLight('#00f0ff', 1.6, 4.0, 2);
  light.position.y = -0.2;
  rig.add(light);

  droneCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-3.4, 3.6, 1.8),
      new THREE.Vector3(3.4, 3.7, 1.8),
      new THREE.Vector3(3.5, 4.0, -2.5),
      new THREE.Vector3(-3.5, 3.8, -2.5)
    ],
    true,
    'catmullrom',
    0.5
  );

  droneRig = { rig, halo };
  scene.add(rig);
}

function buildParticles() {
  const count = 95;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const palette = [
    new THREE.Color('#00f0ff'),
    new THREE.Color('#00f5c4'),
    new THREE.Color('#c77dff'),
    new THREE.Color('#ff9f1c')
  ];

  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 14;
    positions[i * 3 + 1] = 0.4 + Math.random() * 6.2;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 14;

    const c = palette[i % palette.length];
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    size: 0.14,
    vertexColors: true,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });

  particlesMesh = new THREE.Points(geo, mat);
  scene.add(particlesMesh);
}

/* ==========================================================================
   HUD & PANEL LATERAL
   ========================================================================== */

function populateGlobalHUD() {
  const { oficina, aspectos } = clusterData;
  const officeNameEl = document.getElementById('office-name');
  const officeSubEl = document.getElementById('office-subtitle');
  const kpiOpEl = document.getElementById('kpi-operator');
  const kpiAspEl = document.getElementById('kpi-aspects');

  if (officeNameEl) officeNameEl.textContent = oficina.nombre;
  if (officeSubEl) officeSubEl.textContent = oficina.subtitulo;
  if (kpiOpEl) kpiOpEl.textContent = oficina.operador;
  if (kpiAspEl) kpiAspEl.textContent = `${aspectos.length} / ${aspectos.length}`;

  if (aspectPillsEl) {
    aspectPillsEl.innerHTML = '';
    aspectos.forEach((asp) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pill-btn';
      btn.dataset.aspectId = asp.id;
      btn.style.setProperty('--pill-color', asp.color);
      btn.innerHTML = `<span class="pill-dot"></span><span>${asp.nombre}</span>`;
      btn.addEventListener('click', () => selectAspect(asp.id));
      aspectPillsEl.appendChild(btn);
    });
  }
}

function updateActivePill() {
  if (aspectPillsEl) {
    aspectPillsEl.querySelectorAll('.pill-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.aspectId === selectedAspectId);
    });
  }
  const activeKey = selectedAspectId || selectedActivityId;
  document.querySelectorAll('.mobile-act-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.targetId === activeKey);
  });
}

function populateMobileActivitiesBar() {
  const rowEl = document.getElementById('mobile-activities-row');
  if (!rowEl) return;
  rowEl.innerHTML = '';

  const mobileItems = [
    {
      type: 'aspect', id: 'tecnologico', label: 'Soporte Técnico', color: '#00f0ff',
      svg: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'
    },
    {
      type: 'aspect', id: 'soporte', label: 'Recuperación de Data', color: '#00f5c4',
      svg: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>'
    },
    {
      type: 'aspect', id: 'educativo', label: 'Investigaciones y Trabajos', color: '#c77dff',
      svg: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>'
    },
    {
      type: 'aspect', id: 'turistico', label: 'Geolocalización', color: '#ff9f1c',
      svg: '<circle cx="12" cy="12" r="9"/><polygon points="16 8 14 14 8 16 10 10 16 8"/>'
    },
    {
      type: 'activity', id: 'archivo-investigacion', label: 'Archivo de Investigación', color: '#e9c46a',
      svg: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4"/>'
    },
    {
      type: 'activity', id: 'asistencia-compras', label: 'Asistencia de Compras', color: '#00f0ff',
      svg: '<rect x="7" y="7" width="10" height="10" rx="1.5"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M1 9h3M1 15h3M20 9h3M20 15h3"/>'
    },
    {
      type: 'activity', id: 'senderismo', label: 'Rutas Turísticas', color: '#2a9d8f',
      svg: '<path d="M3 19l6-11 4 6 3-4 5 9H3z"/>'
    },
    {
      type: 'activity', id: 'monitor-sismico', label: 'Monitor Sísmico', color: '#ff4d6d',
      svg: '<polyline points="2 12 6 12 9 4 13 20 16 10 18 12 22 12"/>'
    }
  ];

  mobileItems.forEach((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mobile-act-btn';
    btn.dataset.targetId = item.id;
    btn.title = item.label;
    btn.setAttribute('aria-label', item.label);
    btn.style.setProperty('--act-color', item.color);
    btn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${item.svg}</svg><span class="act-btn-label">${item.label}</span>`;
    btn.addEventListener('click', () => {
      if (item.type === 'aspect') selectAspect(item.id);
      else selectActivity(item.id);
    });
    rowEl.appendChild(btn);
  });
}

function renderDetailPanel(asp) {
  document.documentElement.style.setProperty('--station-accent', asp.color);
  document.getElementById('panel-code').textContent = asp.codigo;
  document.getElementById('panel-name').textContent = asp.nombre;
  document.getElementById('panel-status-text').textContent = asp.estado;
  document.getElementById('panel-category').textContent = asp.categoria;
  document.getElementById('panel-description').textContent = asp.descripcion;

  const extraNoteEl = document.getElementById('panel-extra-note');
  if (extraNoteEl) {
    if (asp.notaExtra) {
      extraNoteEl.textContent = asp.notaExtra;
      extraNoteEl.hidden = false;
    } else {
      extraNoteEl.hidden = true;
      extraNoteEl.textContent = '';
    }
  }

  const actionsEl = document.getElementById('panel-actions');
  const floatingActionsEl = document.getElementById('floating-actions');
  const feedbackEl = document.getElementById('panel-action-feedback');
  if (feedbackEl) {
    feedbackEl.hidden = true;
    feedbackEl.textContent = '';
  }

  if (floatingActionsEl) {
    floatingActionsEl.innerHTML = '';
    floatingActionsEl.hidden = true;
  }

  function buildActionElement(act, btnAccent, iconSvg, badgeHtml, onPending) {
    if (act.url) {
      const a = document.createElement('a');
      a.className = 'panel-action-btn';
      a.href = act.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.style.setProperty('--btn-accent', btnAccent);
      a.innerHTML = `<span class="panel-action-left">${iconSvg}<span>${act.etiqueta}</span></span>${badgeHtml}`;
      return a;
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'panel-action-btn';
    b.style.setProperty('--btn-accent', btnAccent);
    b.innerHTML = `<span class="panel-action-left">${iconSvg}<span>${act.etiqueta}</span></span>${badgeHtml}`;
    b.addEventListener('click', () => onPending(act.mensaje || 'Función por definir próximamente.'));
    return b;
  }

  if (actionsEl) {
    actionsEl.innerHTML = '';
    const acciones = Array.isArray(asp.acciones) ? asp.acciones : [];
    if (acciones.length > 0) {
      acciones.forEach((act) => {
        const accentMap = {
          whatsapp: '#25d366',
          youtube: '#ff453a',
          tiktok: '#00f0ff',
          externo: '#ff4d6d',
          pendiente: asp.color
        };
        const iconMap = {
          whatsapp: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>`,
          youtube: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="5.5" width="19" height="13" rx="3.5"/><polygon points="10 9.5 15.5 12 10 14.5 10 9.5" fill="currentColor" stroke="none"/></svg>`,
          tiktok: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 12a4 4 0 1 0 4 4V4a5 5 0 0 0 5 5"/></svg>`,
          externo: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`,
          pendiente: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>`
        };

        const btnAccent = accentMap[act.tipo] || asp.color;
        const iconSvg = iconMap[act.tipo] || iconMap.pendiente;
        const badgeHtml = act.badge
          ? `<span class="panel-action-badge">${act.badge}</span>`
          : act.url
            ? `<span class="panel-action-badge">Abrir ↗</span>`
            : '';

        const showPendingFeedback = (msg) => {
          if (feedbackEl) {
            feedbackEl.textContent = msg;
            feedbackEl.hidden = false;
          }
          if (floatingActionsEl && !floatingActionsEl.hidden) {
            let note = floatingActionsEl.querySelector('.floating-feedback');
            if (!note) {
              note = document.createElement('div');
              note.className = 'floating-feedback';
              floatingActionsEl.appendChild(note);
            }
            note.textContent = msg;
          }
        };

        actionsEl.appendChild(buildActionElement(act, btnAccent, iconSvg, badgeHtml, showPendingFeedback));
        if (floatingActionsEl) {
          floatingActionsEl.appendChild(buildActionElement(act, btnAccent, iconSvg, badgeHtml, showPendingFeedback));
        }
      });
      actionsEl.hidden = false;
      if (floatingActionsEl) floatingActionsEl.hidden = false;
    } else {
      actionsEl.hidden = true;
    }
  }

  const metricCardEl = document.querySelector('.metric-card');
  if (metricCardEl) {
    if (asp.metrica) {
      metricCardEl.hidden = false;
      document.getElementById('panel-metric-label').textContent = asp.metrica.etiqueta;
      document.getElementById('panel-metric-trend').textContent = asp.metrica.tendencia;
      document.getElementById('panel-metric-value').textContent = asp.metrica.valor;
      const bar = document.getElementById('panel-metric-bar');
      bar.style.width = '0%';
      requestAnimationFrame(() => {
        bar.style.width = `${Math.max(10, Math.min(100, asp.metrica.porcentaje))}%`;
      });
    } else {
      metricCardEl.hidden = true;
    }
  }

  const listEl = document.getElementById('panel-items-list');
  listEl.innerHTML = '';
  document.getElementById('panel-items-count').textContent = asp.items.length;

  const itemIcons = {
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
    film: '<rect x="2" y="2" width="20" height="20" rx="2.2"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="2" y1="7" x2="7" y2="7"/><line x1="2" y1="17" x2="7" y2="17"/><line x1="17" y1="7" x2="22" y2="7"/><line x1="17" y1="17" x2="22" y2="17"/>',
    play: '<circle cx="12" cy="12" r="9"/><polygon points="10 8.5 16 12 10 15.5 10 8.5" fill="currentColor" stroke="none"/>'
  };

const subcardStyleCache = new Map();

function slugifySubcard(text) {
  return String(text || 'item')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'item';
}

function applySubcardStyle(li, ownerId, itemTitle) {
  const slug = slugifySubcard(itemTitle);
  const folderPath = `./actividades/${ownerId}/subtarjetas/${slug}`;
  const cacheKey = `${ownerId}/${slug}`;

  const renderStyle = (style) => {
    if (!style || !li.isConnected) return;
    if (style.bordeColor) {
      li.style.setProperty('--task-color', style.bordeColor);
      li.style.borderColor = style.bordeColor;
    }
    if (style.colorTexto) {
      li.style.color = style.colorTexto;
    }
    if (style.fondoImagen) {
      const imgUrl = /^https?:\/\//i.test(style.fondoImagen) || style.fondoImagen.startsWith('./')
        ? style.fondoImagen
        : `${folderPath}/${style.fondoImagen}`;

      let bgLayer = li.querySelector('.task-bg-layer');
      if (!bgLayer) {
        bgLayer = document.createElement('div');
        bgLayer.className = 'task-bg-layer';
        li.prepend(bgLayer);
      }
      bgLayer.style.backgroundImage = `url("${imgUrl}")`;
      bgLayer.style.backgroundPosition = style.fondoPosicion || 'center';
      bgLayer.style.backgroundSize = style.fondoSize || 'cover';
      const op = typeof style.fondoOpacidad === 'number' ? style.fondoOpacidad : 0.45;
      bgLayer.style.opacity = String(Math.max(0, Math.min(1, op)));

      let overlay = li.querySelector('.task-overlay-layer');
      if (!overlay) {
        overlay = document.createElement('div');
        overlay.className = 'task-overlay-layer';
        bgLayer.after(overlay);
      }
      overlay.style.background = style.overlayColor || 'rgba(5, 10, 22, 0.52)';
    }
  };

  if (subcardStyleCache.has(cacheKey)) {
    renderStyle(subcardStyleCache.get(cacheKey));
    return;
  }

  fetch(`${folderPath}/estilo.json`, { cache: 'no-store' })
    .then((res) => (res.ok ? res.json() : null))
    .then((style) => {
      subcardStyleCache.set(cacheKey, style);
      renderStyle(style);
    })
    .catch(() => {
      subcardStyleCache.set(cacheKey, null);
    });
}

  const subcardPanel = document.getElementById('subcard-detail-panel');
  const btnCloseSubcard = document.getElementById('btn-close-subcard');

  function closeSubcardPanel() {
    if (!subcardPanel) return;
    subcardPanel.classList.remove('is-open');
    subcardPanel.setAttribute('aria-hidden', 'true');
    listEl.querySelectorAll('.task-item').forEach((el) => el.classList.remove('is-selected'));
  }

  if (btnCloseSubcard && !btnCloseSubcard.dataset.bound) {
    btnCloseSubcard.dataset.bound = '1';
    btnCloseSubcard.addEventListener('click', closeSubcardPanel);
  }
  closeSubcardPanel();

  function openSubcardPanel(item, style, ownerAsp, iconMarkup) {
    if (!subcardPanel) return;
    const tagEl = document.getElementById('subcard-tag');
    const titleEl = document.getElementById('subcard-title');
    const descEl = document.getElementById('subcard-description');
    const imgEl = document.getElementById('subcard-image');
    const placeholderEl = document.getElementById('subcard-placeholder');
    const placeholderIconEl = document.getElementById('subcard-placeholder-icon');
    const subActionsEl = document.getElementById('subcard-actions');

    if (tagEl) tagEl.textContent = item.tag || ownerAsp.categoria || 'Servicio';
    if (titleEl) titleEl.textContent = item.titulo || '';
    if (descEl) descEl.textContent = (style && style.descripcion) || item.detalle || ownerAsp.descripcion || '';

    // Imagen referencial desde item.imagen o estilo.json (fondoImagen)
    const slug = slugifySubcard(item.titulo);
    const folderPath = `./actividades/${ownerAsp.id}/subtarjetas/${slug}`;
    let refImg = item.imagen || (style && style.fondoImagen) || '';
    if (refImg && !/^https?:\/\//i.test(refImg) && !refImg.startsWith('./')) {
      refImg = `${folderPath}/${refImg}`;
    }

    if (imgEl && placeholderEl) {
      if (refImg) {
        imgEl.src = refImg;
        imgEl.alt = item.titulo || 'Imagen referencial';
        imgEl.style.opacity = String(
          style && typeof style.fondoOpacidad === 'number'
            ? Math.max(0.25, Math.min(1, style.fondoOpacidad))
            : 1
        );
        imgEl.hidden = false;
        placeholderEl.hidden = true;
      } else {
        imgEl.hidden = true;
        imgEl.src = '';
        placeholderEl.hidden = false;
        if (placeholderIconEl) {
          placeholderIconEl.innerHTML = iconMarkup || '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>';
        }
      }
    }

    if (subActionsEl) {
      subActionsEl.innerHTML = '';
      const acciones = Array.isArray(ownerAsp.acciones) ? ownerAsp.acciones : [];
      if (acciones.length > 0) {
        acciones.forEach((act) => {
          const btnAccent =
            act.tipo === 'whatsapp'
              ? '#25d366'
              : act.tipo === 'youtube'
                ? '#ff453a'
                : act.tipo === 'tiktok'
                  ? '#00f0ff'
                  : act.tipo === 'externo'
                    ? '#ff4d6d'
                    : ownerAsp.color;
          const el = document.createElement(act.url ? 'a' : 'button');
          el.className = 'panel-action-btn';
          if (act.url) {
            el.href = act.url;
            el.target = '_blank';
            el.rel = 'noopener noreferrer';
          } else {
            el.type = 'button';
          }
          el.style.setProperty('--btn-accent', btnAccent);
          el.innerHTML = `<span class="panel-action-left"><span>${act.etiqueta}</span></span><span class="panel-action-badge">${act.badge || (act.url ? 'Abrir ↗' : 'Info')}</span>`;
          subActionsEl.appendChild(el);
        });
        subActionsEl.hidden = false;
      } else {
        subActionsEl.hidden = true;
      }
    }

    subcardPanel.classList.add('is-open');
    subcardPanel.setAttribute('aria-hidden', 'false');
  }

  asp.items.forEach((item) => {
    const li = document.createElement('li');
    li.className = item.icono ? 'task-item has-icon' : 'task-item';
    li.style.setProperty('--task-color', asp.color);
    li.tabIndex = 0;
    li.setAttribute('role', 'button');

    const iconSvgOnly = item.icono && itemIcons[item.icono]
      ? `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${itemIcons[item.icono]}</svg>`
      : '';
    const iconHtml = iconSvgOnly
      ? `<span class="task-icon" aria-hidden="true">${iconSvgOnly}</span>`
      : '';
    const thumbHtml = item.imagen
      ? `<img class="task-thumb" src="${item.imagen}" alt="${item.titulo}" loading="lazy" />`
      : '';
    const detailHtml = item.detalle
      ? `<div class="task-detail">${item.detalle}</div>`
      : '';
    const tagHtml = item.tag
      ? `<div class="task-meta"><span></span><span class="task-priority">${item.tag}</span></div>`
      : '';

    li.innerHTML = `
      ${iconHtml}
      <div class="task-body">
        ${thumbHtml}
        <div class="task-title">${item.titulo}</div>
        ${detailHtml}
        ${tagHtml}
      </div>
    `;

    const handleSelect = () => {
      listEl.querySelectorAll('.task-item').forEach((el) => el.classList.remove('is-selected'));
      li.classList.add('is-selected');
      const key = `${asp.id}/${slugifySubcard(item.titulo)}`;
      const cachedStyle = subcardStyleCache.get(key) || null;
      openSubcardPanel(item, cachedStyle, asp, iconSvgOnly);
    };

    li.addEventListener('click', handleSelect);
    li.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleSelect();
      }
    });

    listEl.appendChild(li);
    applySubcardStyle(li, asp.id, item.titulo);
  });

  detailPanel.classList.add('is-open');
  detailPanel.setAttribute('aria-hidden', 'false');
}

const ACTIVITY_PATHS = {
  bingo: {
    waypoints: [[0, 1.82], [-2.45, 2.55]],
    lookAt: [-3.65, 2.65],
    kind: 'pet'
  },
  sanji: {
    waypoints: [[0, 1.82], [2.35, 2.65]],
    lookAt: [3.55, 2.75],
    kind: 'pet'
  },
  'alexander-y-dimas': {
    waypoints: [[0, 1.82], [2.2, 1.85], [2.72, 1.22]],
    lookAt: [2.26, 0.58],
    kind: 'admire'
  },
  'asistencia-compras': {
    waypoints: [[0, 1.82], [3.3, 1.82], [3.3, -2.55], [0.4, -3.72]],
    lookAt: [0, -5.05],
    kind: 'inspect'
  },
  'archivo-investigacion': {
    waypoints: [[0, 1.82], [-3.3, 1.82], [-3.3, -2.8], [-3.92, -3.85]],
    lookAt: [-4.9, -4.75],
    kind: 'inspect'
  },
  senderismo: {
    waypoints: [[0, 1.82], [3.3, 1.82], [3.3, -2.8], [4.55, -3.38]],
    lookAt: [4.78, -4.85],
    kind: 'inspect'
  },
  petroglifos: {
    waypoints: [[0, 1.82], [3.3, 1.82], [3.3, -2.8], [4.42, -3.45]],
    lookAt: [4.72, -5.63],
    kind: 'admire'
  },
  'monitor-sismico': {
    waypoints: [[0, 1.82], [-3.3, 1.82], [-3.75, -1.85]],
    lookAt: [-5.5, -2.55],
    kind: 'admire'
  },
  'bunker-digital': {
    waypoints: [[0, 1.82], [-3.3, 1.82], [-3.3, -2.8], [-3.95, -3.75]],
    lookAt: [-4.55, -5.6],
    kind: 'admire'
  }
};

function setAvatarPosture(standing) {
  if (!soloAvatar) return;
  soloAvatar.seatedLegs.visible = !standing;
  soloAvatar.standingLegs.visible = standing;
  soloAvatar.leftArm.visible = !standing;
  soloAvatar.rightArm.visible = !standing;
  soloAvatar.leftStandArm.visible = standing;
  soloAvatar.rightStandArm.visible = standing;
}

function sendAvatarToActivity(activityId) {
  if (!soloAvatar) return;
  const route = ACTIVITY_PATHS[activityId];
  if (!route) {
    returnAvatarHome();
    return;
  }

  const dest = route.waypoints[route.waypoints.length - 1];
  const wasAlreadyOut = soloAvatar.mode !== 'seated';
  let pathPts = [];

  if (!wasAlreadyOut) {
    // Saliendo desde la silla: usa la ruta completa segura
    pathPts = route.waypoints.map(([x, z]) => new THREE.Vector3(x, soloAvatar.standY, z));
  } else {
    // Ya está de pie en otra actividad: ir directo rodeando solo el escritorio si cruza de lado
    const curX = soloAvatar.root.position.x;
    const curZ = soloAvatar.root.position.z;
    const destX = dest[0];
    const destZ = dest[1];
    const curInBack = curZ < -0.25;
    const destInBack = destZ < -0.25;

    if (curInBack === destInBack) {
      // Ambos en la zona trasera o ambos en la delantera: camino directo
      if (!curInBack && Math.abs(curX - destX) > 2.8 && Math.min(curZ, destZ) < 1.7) {
        pathPts.push(new THREE.Vector3((curX + destX) * 0.5, soloAvatar.standY, 1.95));
      }
      pathPts.push(new THREE.Vector3(destX, soloAvatar.standY, destZ));
    } else {
      // Cruzando entre frente y fondo: rodear por el pasillo lateral más cercano (sin volver a la silla)
      const useRight = (curX + destX) >= 0;
      const sideX = useRight ? 3.3 : -3.3;
      if (curInBack) {
        pathPts.push(new THREE.Vector3(sideX, soloAvatar.standY, Math.min(curZ, -2.55)));
        pathPts.push(new THREE.Vector3(sideX, soloAvatar.standY, 1.82));
      } else {
        pathPts.push(new THREE.Vector3(sideX, soloAvatar.standY, 1.82));
        pathPts.push(new THREE.Vector3(sideX, soloAvatar.standY, Math.min(destZ, -2.55)));
      }
      pathPts.push(new THREE.Vector3(destX, soloAvatar.standY, destZ));
    }
  }

  setAvatarPosture(true);
  soloAvatar.mode = 'walking';
  soloAvatar.waypoints = pathPts;
  soloAvatar.currentWaypointIdx = 0;
  soloAvatar.interactLookAt = new THREE.Vector3(route.lookAt[0], soloAvatar.standY, route.lookAt[1]);
  soloAvatar.interactKind = route.kind;
  soloAvatar.targetYaw = 0;
}

function returnAvatarHome() {
  if (!soloAvatar) return;
  if (soloAvatar.mode === 'seated' && soloAvatar.root.position.distanceTo(soloAvatar.homePos) < 0.08) {
    soloAvatar.targetYaw = 0;
    return;
  }
  setAvatarPosture(true);
  soloAvatar.mode = 'returning';
  const px = soloAvatar.root.position.x;
  const pz = soloAvatar.root.position.z;
  const backPts = [];
  // Si está en el fondo detrás del escritorio, rodear limpio por el costado correspondiente
  if (pz < -0.2) {
    const sideX = px >= 0 ? 3.3 : -3.3;
    backPts.push(new THREE.Vector3(sideX, soloAvatar.standY, Math.min(pz, -2.5)));
    backPts.push(new THREE.Vector3(sideX, soloAvatar.standY, 1.82));
  }
  backPts.push(new THREE.Vector3(0, soloAvatar.standY, 1.82));
  backPts.push(new THREE.Vector3(soloAvatar.homePos.x, soloAvatar.standY, soloAvatar.homePos.z));
  soloAvatar.waypoints = backPts;
  soloAvatar.currentWaypointIdx = 0;
  soloAvatar.interactLookAt = null;
  soloAvatar.targetYaw = 0;
}

function closeDetailPanel() {
  selectedAspectId = null;
  selectedActivityId = null;
  droneFocus = null;
  droneCamActive = false;
  if (droneRig) droneRig.rig.visible = true;
  const subcardPanel = document.getElementById('subcard-detail-panel');
  if (subcardPanel) {
    subcardPanel.classList.remove('is-open');
    subcardPanel.setAttribute('aria-hidden', 'true');
  }
  returnAvatarHome();
  const floatingActionsEl = document.getElementById('floating-actions');
  if (floatingActionsEl) {
    floatingActionsEl.innerHTML = '';
    floatingActionsEl.hidden = true;
  }
  detailPanel.classList.remove('is-open');
  detailPanel.setAttribute('aria-hidden', 'true');
  updateActivePill();
}

/* ==========================================================================
   GIRO BRUSCO DE CÁMARA HACIA LA PANTALLA SELECCIONADA
   ========================================================================== */

function startCameraTween(toPos, toTarget, toZoom, duration = 0.42, snappy = true) {
  cameraTween = {
    fromPos: camera.position.clone(),
    toPos: toPos.clone(),
    fromTarget: controls.target.clone(),
    toTarget: toTarget.clone(),
    fromZoom: camera.zoom,
    toZoom,
    elapsed: 0,
    duration,
    snappy
  };
}

function selectAspect(aspectId) {
  const entry = aspectsMap.get(aspectId);
  if (!entry) return;

  selectedActivityId = null;
  selectedAspectId = aspectId;
  renderDetailPanel(entry.data);
  updateActivePill();

  if (soloAvatar) {
    returnAvatarHome();
    soloAvatar.targetYaw = entry.avatarYaw;
  }

  // Calcular posición frontal directa frente a la pantalla elegida
  const screenWorldPos = new THREE.Vector3();
  const screenWorldQuat = new THREE.Quaternion();
  entry.screenGroup.getWorldPosition(screenWorldPos);
  entry.screenGroup.getWorldQuaternion(screenWorldQuat);

  const forwardNormal = new THREE.Vector3(0, 0, 1).applyQuaternion(screenWorldQuat).normalize();
  // Colocar la cámara directamente enfrente de esa pantalla, ligeramente elevada
  const destPos = screenWorldPos
    .clone()
    .add(forwardNormal.multiplyScalar(7.6))
    .add(new THREE.Vector3(0, 1.35, 0));

  // Desplazar un poco el target hacia la derecha en pantalla para que el panel lateral no tape el monitor
  const rightVec = new THREE.Vector3(1, 0, 0).applyQuaternion(screenWorldQuat).normalize();
  const focusTarget = screenWorldPos.clone().add(rightVec.multiplyScalar(0.55));

  // Posicionar al dron frente a la pantalla y encuadrar el monitor en la ZONA VERDE (derecha)
  const isMobile = window.innerWidth <= 780;
  const targetZoom = isMobile ? 1.85 : 2.35;
  const currentAspect = window.innerWidth / window.innerHeight;
  const visibleWorldWidth = (FRUSTUM_SIZE * currentAspect) / targetZoom;

  const fpvDir = forwardNormal.clone();
  const fpvAnchor = screenWorldPos
    .clone()
    .add(fpvDir.clone().multiplyScalar(5.8))
    .add(new THREE.Vector3(0, 0.78, 0));

  const baseTarget = screenWorldPos.clone().add(new THREE.Vector3(0, 0.12, 0));
  const viewForward = baseTarget.clone().sub(fpvAnchor).normalize();
  // Derecha real de pantalla: cross(viewForward, UP)
  const camRight = new THREE.Vector3().crossVectors(viewForward, new THREE.Vector3(0, 1, 0)).normalize();

  // Desplazar el target hacia la izquierda (-camRight) para que el monitor quede centrado en la zona verde derecha
  const desktopShift = -visibleWorldWidth * 0.32;
  const fpvLookTarget = isMobile
    ? baseTarget.clone().add(new THREE.Vector3(0, -1.05, 0))
    : baseTarget.clone().addScaledVector(camRight, desktopShift);

  const fpvAnchorShifted = isMobile
    ? fpvAnchor
    : fpvAnchor.clone().addScaledVector(camRight, desktopShift);

  droneFocus = {
    anchorPos: fpvAnchorShifted,
    lookTarget: fpvLookTarget,
    rightVec: camRight,
    phaseOffset: 0
  };
  droneCamActive = true;
  if (droneRig) droneRig.rig.visible = true;

  // Giro rápido / brusco (0.36s con curva easeOutExpo) hacia la cámara en primera persona del dron
  startCameraTween(fpvAnchorShifted, fpvLookTarget, targetZoom, 0.36, true);
}

function selectActivity(activityId) {
  const entry = activitiesMap.get(activityId);
  if (!entry) return;

  selectedAspectId = null;
  selectedActivityId = activityId;
  sendAvatarToActivity(activityId);
  renderDetailPanel(entry.data);
  updateActivePill();

  // Posicionar al dron frente a la actividad y encuadrarla en la ZONA VERDE (derecha)
  const isMobile = window.innerWidth <= 780;
  const targetZoom = isMobile ? entry.focusZoom * 0.92 : Math.max(entry.focusZoom * 1.05, 2.25);
  const currentAspect = window.innerWidth / window.innerHeight;
  const visibleWorldWidth = (FRUSTUM_SIZE * currentAspect) / targetZoom;

  const viewDir = entry.focusPos.clone().sub(entry.focusTarget);
  const viewDist = Math.max(2.6, viewDir.length());
  const dirNorm = viewDir.normalize();
  const baseAnchor = entry.focusTarget.clone().add(dirNorm.multiplyScalar(viewDist * 0.92));
  baseAnchor.y = Math.max(1.85, baseAnchor.y);

  const baseTarget = entry.focusTarget.clone().add(new THREE.Vector3(0, 0.15, 0));
  const viewForward = baseTarget.clone().sub(baseAnchor).normalize();
  // Derecha real de pantalla: cross(viewForward, UP)
  const camRight = new THREE.Vector3().crossVectors(viewForward, new THREE.Vector3(0, 1, 0)).normalize();

  // Desplazar el target hacia la izquierda (-camRight) para que el objeto/animal quede en la zona verde derecha
  const desktopShift = -visibleWorldWidth * 0.32;
  const fpvLookTarget = isMobile
    ? baseTarget.clone().add(new THREE.Vector3(0, -0.95, 0))
    : baseTarget.clone().addScaledVector(camRight, desktopShift);

  const fpvAnchorShifted = isMobile
    ? baseAnchor
    : baseAnchor.clone().addScaledVector(camRight, desktopShift);

  droneFocus = {
    anchorPos: fpvAnchorShifted,
    lookTarget: fpvLookTarget,
    rightVec: camRight,
    phaseOffset: Math.random() * Math.PI * 2
  };
  droneCamActive = true;
  if (droneRig) droneRig.rig.visible = true;

  startCameraTween(fpvAnchorShifted, fpvLookTarget, targetZoom, 0.36, true);
}

function resetCameraView() {
  closeDetailPanel();
  startCameraTween(DEFAULT_CAMERA.position, DEFAULT_CAMERA.target, DEFAULT_CAMERA.zoom, 0.55, false);
}

function cycleAspect(direction) {
  if (!clusterData) return;
  const list = clusterData.aspectos;
  const currentIdx = list.findIndex((s) => s.id === selectedAspectId);
  const nextIdx = (currentIdx + direction + list.length) % list.length;
  selectAspect(list[nextIdx].id);
}

/* ==========================================================================
   INTERACCIÓN (RAYCASTER + TECLADO + RESIZE)
   ========================================================================== */

function updatePointerNDC(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointerNDC.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
}

function performRaycast(force = false) {
  if ((!force && !isPointerOverCanvas) || interactiveMeshes.length === 0) return null;
  raycaster.setFromCamera(pointerNDC, camera);
  const hits = raycaster.intersectObjects(interactiveMeshes, false);
  if (hits.length > 0) {
    const ud = hits[0].object.userData;
    if (ud.aspectId) return { type: 'aspect', id: ud.aspectId };
    if (ud.activityId) return { type: 'activity', id: ud.activityId };
  }
  return null;
}

renderer.domElement.addEventListener('pointermove', (event) => {
  if (event.pointerType === 'touch') return;
  isPointerOverCanvas = true;
  updatePointerNDC(event);

  const hit = performRaycast();
  hoveredItem = hit;
  hoveredAspectId = hit && hit.type === 'aspect' ? hit.id : null;

  if (hit) {
    const entry = hit.type === 'aspect' ? aspectsMap.get(hit.id) : activitiesMap.get(hit.id);
    container.classList.add('is-hovering');
    if (entry) {
      document.documentElement.style.setProperty('--station-accent', entry.data.color);
      document.getElementById('tooltip-name').textContent = entry.data.nombre;
      document.getElementById('tooltip-code').textContent = entry.data.codigo.split('-').pop();
      document.getElementById('tooltip-category').textContent = entry.data.categoria;
      const hintEl = tooltipEl.querySelector('.tooltip-hint');
      if (hintEl) {
        hintEl.textContent = hit.type === 'aspect' ? 'Click para enfocar pantalla' : 'Click para ver detalles';
      }
      const dot = document.getElementById('tooltip-dot');
      dot.style.background = entry.data.color;
      dot.style.boxShadow = `0 0 8px ${entry.data.color}`;

      tooltipEl.style.left = `${event.clientX}px`;
      tooltipEl.style.top = `${event.clientY}px`;
      tooltipEl.classList.add('is-visible');
    }
  } else {
    container.classList.remove('is-hovering');
    tooltipEl.classList.remove('is-visible');
  }
});

renderer.domElement.addEventListener('pointerleave', () => {
  isPointerOverCanvas = false;
  hoveredItem = null;
  hoveredAspectId = null;
  container.classList.remove('is-hovering');
  tooltipEl.classList.remove('is-visible');
});

renderer.domElement.addEventListener('pointerdown', (event) => {
  if (!event.isPrimary) return;
  isPointerOverCanvas = true;
  pointerDownPos.set(event.clientX, event.clientY);
});

renderer.domElement.addEventListener('pointerup', (event) => {
  if (!event.isPrimary) return;
  const moved = Math.hypot(event.clientX - pointerDownPos.x, event.clientY - pointerDownPos.y);
  const maxMove = event.pointerType === 'touch' ? 16 : 6;
  if (moved > maxMove) return;

  updatePointerNDC(event);
  const hit = performRaycast(true);
  if (hit) {
    if (hit.type === 'aspect') selectAspect(hit.id);
    else selectActivity(hit.id);
  } else if (selectedAspectId || selectedActivityId) {
    resetCameraView();
  }
});

btnResetCamera.addEventListener('click', resetCameraView);
btnClosePanel.addEventListener('click', resetCameraView);
if (btnPrevAspect) btnPrevAspect.addEventListener('click', () => cycleAspect(-1));
if (btnNextAspect) btnNextAspect.addEventListener('click', () => cycleAspect(1));

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    resetCameraView();
  } else if (event.key === 'ArrowRight' && selectedAspectId) {
    cycleAspect(1);
  } else if (event.key === 'ArrowLeft' && selectedAspectId) {
    cycleAspect(-1);
  }
});

window.addEventListener('resize', () => {
  const newAspect = window.innerWidth / window.innerHeight;
  camera.left = (-FRUSTUM_SIZE * newAspect) / 2;
  camera.right = (FRUSTUM_SIZE * newAspect) / 2;
  camera.top = FRUSTUM_SIZE / 2;
  camera.bottom = -FRUSTUM_SIZE / 2;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  composer.setSize(window.innerWidth, window.innerHeight);
  bloomPass.resolution.set(window.innerWidth, window.innerHeight);
});

/* ==========================================================================
   LOOP PRINCIPAL DE ANIMACIÓN
   ========================================================================== */

const clock = new THREE.Clock();

function easeOutExpo(t) {
  return t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function animate() {
  requestAnimationFrame(animate);

  const delta = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;

  // 1. Transición de cámara (rápida y brusca al enfocar una pantalla)
  if (cameraTween) {
    cameraTween.elapsed += delta;
    const progress = Math.min(cameraTween.elapsed / cameraTween.duration, 1);
    const k = cameraTween.snappy ? easeOutExpo(progress) : easeOutCubic(progress);

    camera.position.lerpVectors(cameraTween.fromPos, cameraTween.toPos, k);
    controls.target.lerpVectors(cameraTween.fromTarget, cameraTween.toTarget, k);
    camera.zoom = THREE.MathUtils.lerp(cameraTween.fromZoom, cameraTween.toZoom, k);
    camera.updateProjectionMatrix();

    if (progress >= 1) {
      cameraTween = null;
    } else if (droneCamActive && droneRig && progress > 0.72) {
      // Ocultar suavemente el cuerpo del dron justo al entrar en su cámara en primera persona
      droneRig.rig.visible = false;
    }
  }

  // 2. Único creador (Leonardo Morales): sentado mirando pantallas o caminando a interactuar con actividades
  if (soloAvatar) {
    const av = soloAvatar;
    const lerpAngle = (a, b, t) => {
      let diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      return a + diff * t;
    };

    if (av.mode === 'walking' || av.mode === 'returning') {
      const targetPt = av.waypoints[av.currentWaypointIdx];
      if (targetPt) {
        const dx = targetPt.x - av.root.position.x;
        const dz = targetPt.z - av.root.position.z;
        const dist = Math.hypot(dx, dz);
        const speed = 3.2;

        if (dist > 0.08) {
          const step = Math.min(dist, speed * delta);
          av.root.position.x += (dx / dist) * step;
          av.root.position.z += (dz / dist) * step;
          av.root.position.y = av.standY + Math.abs(Math.sin(elapsed * 10.5)) * 0.045;

          // Orientar el frente (-Z) en la dirección de marcha
          const walkYaw = Math.atan2(-dx, -dz);
          av.currentRootYaw = lerpAngle(av.currentRootYaw, walkYaw, Math.min(delta * 10, 1));
          av.root.rotation.y = av.currentRootYaw;

          // Ciclo de caminata en piernas y brazos
          const swing = Math.sin(elapsed * 10.5) * 0.52;
          av.leftLegPivot.rotation.x = swing;
          av.rightLegPivot.rotation.x = -swing;
          av.leftStandArm.rotation.x = -swing * 0.72;
          av.rightStandArm.rotation.x = swing * 0.72;
          av.torsoPivot.rotation.y = 0;
          av.torsoPivot.rotation.x = 0.06;
          av.headPivot.rotation.y = 0;
        } else {
          av.currentWaypointIdx++;
          if (av.currentWaypointIdx >= av.waypoints.length) {
            if (av.mode === 'walking') {
              av.mode = 'interacting';
              av.leftLegPivot.rotation.x = 0;
              av.rightLegPivot.rotation.x = 0;
              av.root.position.y = av.standY;
            } else {
              av.mode = 'seated';
              av.root.position.copy(av.homePos);
              av.currentRootYaw = 0;
              av.root.rotation.y = 0;
              av.leftLegPivot.rotation.x = 0;
              av.rightLegPivot.rotation.x = 0;
              av.leftStandArm.rotation.x = 0;
              av.rightStandArm.rotation.x = 0;
              setAvatarPosture(false);
            }
          }
        }
      }
    } else if (av.mode === 'interacting') {
      // Mirar hacia la actividad seleccionada
      if (av.interactLookAt) {
        const dx = av.interactLookAt.x - av.root.position.x;
        const dz = av.interactLookAt.z - av.root.position.z;
        const faceYaw = Math.atan2(-dx, -dz);
        av.currentRootYaw = lerpAngle(av.currentRootYaw, faceYaw, Math.min(delta * 8, 1));
        av.root.rotation.y = av.currentRootYaw;
      }
      av.root.position.y = av.standY;
      av.leftLegPivot.rotation.x = 0;
      av.rightLegPivot.rotation.x = 0;

      if (av.interactKind === 'pet') {
        // Inclinarse suavemente hacia adelante (-Z) y acariciar a Sanji o Bingo
        av.torsoPivot.rotation.x = -0.28 - Math.sin(elapsed * 3.0) * 0.06;
        av.headPivot.rotation.y = Math.sin(elapsed * 1.4) * 0.14;
        av.rightStandArm.rotation.x = 0.98 + Math.sin(elapsed * 5.2) * 0.24;
        av.leftStandArm.rotation.x = 0.38;
      } else if (av.interactKind === 'admire') {
        // Admirar los retratos o petroglifos
        av.torsoPivot.rotation.x = -Math.sin(elapsed * 1.3) * 0.035;
        av.headPivot.rotation.y = Math.sin(elapsed * 0.9) * 0.18;
        av.rightStandArm.rotation.x = 0.22;
        av.leftStandArm.rotation.x = 0.16;
      } else {
        // Revisar estantes, libros, hardware o equipo de senderismo
        av.torsoPivot.rotation.x = -0.08 - Math.sin(elapsed * 1.8) * 0.03;
        av.headPivot.rotation.y = Math.sin(elapsed * 1.2) * 0.22;
        av.rightStandArm.rotation.x = 0.78 + Math.sin(elapsed * 2.8) * 0.16;
        av.leftStandArm.rotation.x = 0.42 + Math.cos(elapsed * 2.4) * 0.12;
      }
    } else {
      // Sentado en la silla (estado normal)
      av.currentYaw = THREE.MathUtils.lerp(
        av.currentYaw,
        av.targetYaw,
        Math.min(delta * 8, 1)
      );
      av.torsoPivot.rotation.y = av.currentYaw * 0.55;
      av.headPivot.rotation.y = av.currentYaw * 0.5 + Math.sin(elapsed * 1.1) * 0.06;
      av.torsoPivot.rotation.x = Math.sin(elapsed * 1.7) * 0.035;
      av.leftArm.rotation.x = Math.sin(elapsed * 7.2) * 0.045;
      av.rightArm.rotation.x = Math.cos(elapsed * 7.8) * 0.045;
    }
  }

  // 2b. Animación de mascotas (Sanji y Bingo)
  if (officeDog) {
    const isExcited = selectedActivityId === 'sanji' || (hoveredItem && hoveredItem.id === 'sanji');
    const tailSpeed = (officeDog.spec?.animacion?.colaVelocidad ?? 7.5) * (isExcited ? 1.85 : 1);
    const tailAmp = (officeDog.spec?.animacion?.colaAmplitud ?? 0.42) * (isExcited ? 1.35 : 1);
    const breathSpeed = officeDog.spec?.animacion?.respiracionVelocidad ?? 2.4;
    officeDog.tailPivot.rotation.z = Math.sin(elapsed * tailSpeed) * tailAmp;
    officeDog.bodyPivot.scale.y = 1 + Math.sin(elapsed * breathSpeed) * 0.025;
    officeDog.headPivot.rotation.y = Math.sin(elapsed * 0.9) * 0.18;
    officeDog.headPivot.rotation.z = Math.sin(elapsed * (isExcited ? 2.8 : 1.3)) * (isExcited ? 0.1 : 0.06);
  }

  if (officeCat) {
    const isExcited = selectedActivityId === 'bingo' || (hoveredItem && hoveredItem.id === 'bingo');
    const tailSpeed = (officeCat.spec?.animacion?.colaVelocidad ?? 2.6) * (isExcited ? 1.65 : 1);
    const tailAmp = (officeCat.spec?.animacion?.colaAmplitud ?? 0.34) * (isExcited ? 1.25 : 1);
    const breathSpeed = officeCat.spec?.animacion?.respiracionVelocidad ?? 1.9;
    officeCat.tailPivot.rotation.z = Math.sin(elapsed * tailSpeed) * tailAmp;
    officeCat.bodyPivot.scale.y = 1 + Math.sin(elapsed * breathSpeed) * 0.02;
    officeCat.headPivot.rotation.z = Math.sin(elapsed * (isExcited ? 1.8 : 0.75)) * 0.1;
    officeCat.headPivot.rotation.y = Math.cos(elapsed * 0.6) * 0.15;
  }

  // Resaltado sutil de actividades interactivas (Sanji, Bingo, Senderismo)
  activitiesMap.forEach((entry, id) => {
    if (!entry.rimMat) return;
    const active = id === selectedActivityId || (hoveredItem && hoveredItem.type === 'activity' && hoveredItem.id === id);
    const targetOp = active ? 0.95 : entry.baseOpacity;
    entry.rimMat.opacity = THREE.MathUtils.lerp(entry.rimMat.opacity, targetOp, Math.min(delta * 10, 1));
  });

  // 3. Pulsación sutil de las 4 pantallas + animación en vivo del Monitor Sísmico
  animatedScreens.forEach((sc) => {
    sc.mat.emissiveIntensity = sc.baseIntensity + Math.sin(elapsed * 2.2 + sc.phase) * 0.16;
  });
  if (seismicMonitor) {
    seismicMonitor.draw(elapsed);
  }

  // 4. LEDs del rack de servidores
  serverLeds.forEach((led) => {
    const pulse = Math.sin(elapsed * led.speed + led.phase);
    const bright = pulse > 0.15 ? 1.15 : 0.35;
    led.mat.color.copy(led.baseColor).multiplyScalar(bright);
  });

  // 5. Dron autónomo: patrulla en vista general o se posiciona en el aire enfocando la actividad
  if (droneRig && droneCurve) {
    if (droneFocus) {
      const swayX = Math.sin(elapsed * 1.15 + (droneFocus.phaseOffset || 0)) * 0.28;
      const swayY = Math.sin(elapsed * 2.1 + (droneFocus.phaseOffset || 0)) * 0.09;
      const hoverPos = droneFocus.anchorPos
        .clone()
        .addScaledVector(droneFocus.rightVec, swayX)
        .add(new THREE.Vector3(0, swayY, 0));

      // El dron vuela rápidamente hacia el punto y se mantiene enfocando la actividad
      droneRig.rig.position.lerp(hoverPos, Math.min(delta * 5.2, 1));
      droneRig.rig.lookAt(droneFocus.lookTarget);

      // Si la cámara está en primera persona en el lente del dron, sigue su flotabilidad lateral y vertical
      if (droneCamActive && !cameraTween) {
        droneRig.rig.visible = false;
        camera.position.lerp(hoverPos, Math.min(delta * 4.8, 1));
        const subtleLookOffset = droneFocus.rightVec.clone().multiplyScalar(swayX * 0.25);
        controls.target.lerp(
          droneFocus.lookTarget.clone().add(subtleLookOffset),
          Math.min(delta * 4.8, 1)
        );
      }
    } else {
      droneRig.rig.visible = true;
      const u = (elapsed * 0.065) % 1;
      const pos = droneCurve.getPointAt(u);
      const nextPos = droneCurve.getPointAt((u + 0.015) % 1);
      pos.y += Math.sin(elapsed * 3.1) * 0.12;
      droneRig.rig.position.copy(pos);
      droneRig.rig.lookAt(nextPos.x, pos.y, nextPos.z);
    }
    droneRig.halo.rotation.z += delta * 4.5;
  }

  // 5b. Aspiradora automática (patrón no circular por pasillos despejados sin colisiones)
  if (vacuumRig) {
    const v = vacuumRig;
    v.brushes.forEach((b, idx) => {
      b.rotation.y += delta * (idx === 0 ? 11 : -11);
    });

    const target = v.nodes[v.targetKey];
    const dx = target.x - v.group.position.x;
    const dz = target.z - v.group.position.z;
    const dist = Math.hypot(dx, dz);

    if (dist > 0.06) {
      const desiredYaw = Math.atan2(dx, dz);
      let diff = ((desiredYaw - v.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      const turnRate = 4.6 * delta;
      if (Math.abs(diff) > 0.14) {
        // Girar suavemente hacia el nuevo rumbo antes de acelerar
        v.yaw += Math.sign(diff) * Math.min(Math.abs(diff), turnRate);
        v.group.rotation.y = v.yaw;
      } else {
        v.yaw += diff * Math.min(delta * 8, 1);
        v.group.rotation.y = v.yaw;
        const step = Math.min(dist, v.speed * delta);
        v.group.position.x += (dx / dist) * step;
        v.group.position.z += (dz / dist) * step;
      }
    } else {
      // Elegir un nuevo destino válido al azar (evitando volver atrás inmediatamente y sin ir siempre al más cercano)
      v.group.position.x = target.x;
      v.group.position.z = target.z;
      const prev = v.currentKey;
      v.currentKey = v.targetKey;
      v.prevKey = prev;

      const options = v.nodes[v.currentKey].neighbors.filter((k) => k !== v.prevKey);
      const pool = options.length > 0 ? options : v.nodes[v.currentKey].neighbors;
      // Dar preferencia a destinos lejanos de vez en cuando para que cruce el cuarto
      const sortedByDist = pool
        .map((k) => {
          const n = v.nodes[k];
          return { k, d: Math.hypot(n.x - target.x, n.z - target.z) };
        })
        .sort((a, b) => b.d - a.d);
      const pickPool = Math.random() < 0.65 ? sortedByDist.slice(0, Math.max(1, Math.ceil(sortedByDist.length * 0.6))) : sortedByDist;
      v.targetKey = pickPool[Math.floor(Math.random() * pickPool.length)].k;
    }
  }

  // 6. Emblema holográfico flotante
  holoRings.forEach((h) => {
    h.ring.rotation.x = elapsed * 1.2;
    h.ring.rotation.y = elapsed * 0.9;
    h.core.rotation.y = elapsed * 1.5;
    h.core.position.y = 1.25 + Math.sin(elapsed * 2.4) * 0.06;
    h.ring.position.y = h.core.position.y;
  });

  // 6b. Animaciones de aparatos freaky, cámaras REC y luces LED
  labAnimators.forEach((a) => {
    if (a.type === 'blink') {
      a.mat.visible = Math.sin(elapsed * a.speed + a.phase) > -0.15;
    } else if (a.type === 'floatSpin') {
      a.mesh.position.y = a.baseY + Math.sin(elapsed * a.speed) * 0.14;
      a.mesh.rotation.y = elapsed * 1.2;
      a.mesh.rotation.x = elapsed * 0.7;
      a.ring.position.y = a.mesh.position.y;
      a.ring.rotation.x = elapsed * 1.4;
      a.ring.rotation.y = elapsed * 0.9;
    } else if (a.type === 'tesla') {
      const p = 0.5 + 0.5 * Math.sin(elapsed * 9.0);
      a.halo.rotation.x = elapsed * 2.6;
      a.halo.rotation.y = elapsed * 1.9;
      a.light.intensity = 1.2 + p * 1.4;
      a.sphere.scale.setScalar(0.94 + p * 0.14);
    } else if (a.type === 'bob') {
      a.mesh.position.y = a.baseY + Math.sin(elapsed * a.speed) * a.amp;
    } else if (a.type === 'glowLight') {
      a.light.intensity = a.base + Math.sin(elapsed * a.speed + a.phase) * 0.35;
    } else if (a.type === 'chaser') {
      const b = 0.42 + 0.58 * (0.5 + 0.5 * Math.sin(elapsed * 3.0 - a.phase));
      a.mat.color.copy(a.baseColor).multiplyScalar(b);
    }
  });

  // 7. Partículas flotando
  if (particlesMesh) {
    const posAttr = particlesMesh.geometry.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      let y = posAttr.getY(i) + delta * 0.22;
      if (y > 6.6) y = 0.4;
      posAttr.setY(i, y);
    }
    posAttr.needsUpdate = true;
    particlesMesh.rotation.y = elapsed * 0.025;
  }

  // 8. Resaltado de la pantalla hovered o seleccionada
  aspectsMap.forEach((entry, id) => {
    const isSelected = id === selectedAspectId;
    const isHovered = id === hoveredAspectId;
    const targetStrength = isSelected ? 1.0 : isHovered ? 0.65 : 0.0;

    entry.hoverStrength = THREE.MathUtils.lerp(entry.hoverStrength, targetStrength, Math.min(delta * 10, 1));
    entry.frameMat.emissiveIntensity = 0.22 + entry.hoverStrength * 0.85;
    entry.bezelMat.opacity = 0.65 + entry.hoverStrength * 0.35;
    entry.glowLight.intensity = entry.baseLightIntensity + entry.hoverStrength * 2.1;
  });

  controls.update();
  composer.render();
}

/* ==========================================================================
   INICIALIZACIÓN
   ========================================================================== */

async function loadCharacterSpec(path) {
  try {
    const res = await fetch(path, { cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function init() {
  setupLighting();
  buildDioramaBase();
  buildFreakyLabProps();
  buildDrone();
  buildRobotVacuum();
  buildParticles();

  try {
    const [
      dataRes,
      creadorSpec,
      perroSpec,
      gatoSpec,
      sanjiAct,
      bingoAct,
      senderismoAct,
      archivoAct,
      comprasAct,
      petroAct,
      tecAct,
      supAct,
      eduAct,
      turAct,
      hijosAct,
      leonardoAct,
      sismicoAct,
      bunkerAct
    ] = await Promise.all([
      fetch('./datos.json', { cache: 'no-store' }),
      loadCharacterSpec('./personajes/creador/aspecto.json'),
      loadCharacterSpec('./personajes/perro/aspecto.json'),
      loadCharacterSpec('./personajes/gato/aspecto.json'),
      loadCharacterSpec('./actividades/sanji/actividad.json'),
      loadCharacterSpec('./actividades/bingo/actividad.json'),
      loadCharacterSpec('./actividades/senderismo/actividad.json'),
      loadCharacterSpec('./actividades/archivo-investigacion/actividad.json'),
      loadCharacterSpec('./actividades/asistencia-compras/actividad.json'),
      loadCharacterSpec('./actividades/petroglifos/actividad.json'),
      loadCharacterSpec('./actividades/soporte-tecnico/actividad.json'),
      loadCharacterSpec('./actividades/recuperacion-data/actividad.json'),
      loadCharacterSpec('./actividades/investigaciones-trabajos/actividad.json'),
      loadCharacterSpec('./actividades/geolocalizacion/actividad.json'),
      loadCharacterSpec('./actividades/alexander-y-dimas/actividad.json'),
      loadCharacterSpec('./actividades/leonardo-morales/actividad.json'),
      loadCharacterSpec('./actividades/monitor-sismico/actividad.json'),
      loadCharacterSpec('./actividades/bunker-digital/actividad.json')
    ]);
    if (!dataRes.ok) throw new Error(`HTTP ${dataRes.status}`);
    clusterData = await dataRes.json();
    characterSpecs = { creador: creadorSpec, perro: perroSpec, gato: gatoSpec };

    // Enriquecer las 4 pantallas del desk con sus fichas de actividades/
    const screenActivityOverrides = {
      tecnologico: tecAct,
      soporte: supAct,
      educativo: eduAct,
      turistico: turAct
    };
    clusterData.aspectos = clusterData.aspectos.map((asp) => {
      const ov = screenActivityOverrides[asp.id];
      return ov ? { ...asp, ...ov, id: asp.id, metrica: ov.metrica ?? null } : asp;
    });

    populateGlobalHUD();
    buildMegaStation(clusterData.aspectos);
    buildHistoricalArchiveShelf(archivoAct);
    buildHardwareWorkbench(comprasAct);
    buildCampingCorner(senderismoAct);
    buildOfficeDog(perroSpec, sanjiAct);
    buildOfficeCat(gatoSpec, bingoAct);

    if (petroAct) {
      activitiesMap.set('petroglifos', {
        data: petroAct,
        object: null,
        focusPos: new THREE.Vector3(4.9, 3.6, -1.2),
        focusTarget: new THREE.Vector3(4.72, 3.15, -5.6),
        focusZoom: 2.2
      });
    }

    if (hijosAct) {
      activitiesMap.set('alexander-y-dimas', {
        data: hijosAct,
        object: null,
        focusPos: new THREE.Vector3(4.6, 2.35, 3.8),
        focusTarget: new THREE.Vector3(2.26, 1.15, 0.58),
        focusZoom: 2.95
      });
    }

    if (leonardoAct) {
      activitiesMap.set('leonardo-morales', {
        data: leonardoAct,
        object: null,
        focusPos: new THREE.Vector3(3.4, 2.8, 4.9),
        focusTarget: new THREE.Vector3(0.25, 1.05, 1.05),
        focusZoom: 2.45
      });
    }

    if (sismicoAct) {
      activitiesMap.set('monitor-sismico', {
        data: sismicoAct,
        object: null,
        focusPos: new THREE.Vector3(0.9, 3.35, -1.8),
        focusTarget: new THREE.Vector3(-5.45, 2.95, -2.45),
        focusZoom: 1.95
      });
    }

    if (bunkerAct) {
      activitiesMap.set('bunker-digital', {
        data: bunkerAct,
        object: null,
        focusPos: new THREE.Vector3(-3.2, 3.45, -1.1),
        focusTarget: new THREE.Vector3(-4.55, 3.05, -5.55),
        focusZoom: 2.25
      });
    }

    populateMobileActivitiesBar();
  } catch (err) {
    console.error('Error cargando datos.json:', err);
    errorBanner.hidden = false;
  } finally {
    setTimeout(() => {
      loaderEl.classList.add('is-hidden');
    }, 320);
  }

  animate();
  startMotherboardEnergyPulses();
}

function startMotherboardEnergyPulses() {
  const panels = [
    document.getElementById('detail-panel'),
    document.getElementById('subcard-detail-panel')
  ].filter(Boolean);

  // Sembrar pequeños nodos LED en esquinas/bordes de cada ventana (efecto tarjeta madre)
  const nodeCoords = [
    { top: '8px', left: '12px' },
    { top: '8px', right: '42%' },
    { bottom: '8px', left: '38%' },
    { bottom: '8px', right: '14px' },
    { top: '44%', left: '6px' },
    { top: '58%', right: '6px' }
  ];

  const allNodes = [];
  panels.forEach((panel) => {
    nodeCoords.forEach((pos) => {
      const node = document.createElement('span');
      node.className = 'pcb-pulse-node';
      node.setAttribute('aria-hidden', 'true');
      Object.assign(node.style, pos);
      panel.appendChild(node);
      allNodes.push(node);
    });
  });

  function schedulePulse() {
    const delay = 550 + Math.random() * 900;
    setTimeout(() => {
      // Iluminar 1-2 nodos microscópicos al azar en la estructura
      if (allNodes.length > 0) {
        const node = allNodes[Math.floor(Math.random() * allNodes.length)];
        if (node.parentElement && node.parentElement.classList.contains('is-open')) {
          node.classList.add('is-lit');
          setTimeout(() => node.classList.remove('is-lit'), 520 + Math.random() * 420);
        }
      }

      // Hacer que un componente/botón/tarjeta absorba un pulso aleatorio de energía
      const activePanel = document.querySelector('#detail-panel.is-open, #subcard-detail-panel.is-open');
      if (activePanel) {
        const candidates = Array.from(
          document.querySelectorAll(
            '#detail-panel.is-open .task-item, #detail-panel.is-open .panel-action-btn, #detail-panel.is-open .description-card, #detail-panel.is-open .metric-card, #subcard-detail-panel.is-open .subcard-media-frame, #subcard-detail-panel.is-open .subcard-body-box'
          )
        );
        if (candidates.length > 0) {
          const target = candidates[Math.floor(Math.random() * candidates.length)];
          target.classList.remove('is-energized');
          void target.offsetWidth; // reiniciar animación CSS limpiamente
          target.classList.add('is-energized');
          setTimeout(() => target.classList.remove('is-energized'), 820);
        }
      }

      schedulePulse();
    }, delay);
  }

  schedulePulse();
}

init();
