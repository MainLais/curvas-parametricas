// Owns the Three.js scene, coordinate guides, camera controls, and render loop.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const canvasContainer = document.getElementById('canvas-container');

export const scene = new THREE.Scene();
scene.background = new THREE.Color(0xffffff);
scene.add(new THREE.AmbientLight(0xffffff, 0.75));

const surfaceLight = new THREE.DirectionalLight(0xffffff, 1.1);
surfaceLight.position.set(5, 8, 7);
scene.add(surfaceLight);

export const camera = new THREE.PerspectiveCamera(
  50,
  window.innerWidth / window.innerHeight,
  0.1,
  200
);
camera.position.set(6, 6, 10);

export const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
canvasContainer.appendChild(renderer.domElement);

export const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

function createPlaneGrid(plane) {
  const grid = new THREE.GridHelper(20, 20, 0xc3cbd4, 0xe7ebef);
  if (plane === 'xy') {
    grid.rotation.x = Math.PI / 2;
    grid.position.z = -0.02;
  } else if (plane === 'yz') {
    grid.rotation.z = Math.PI / 2;
    grid.position.x = -0.02;
  } else {
    grid.position.y = -0.02;
  }

  const materials = Array.isArray(grid.material) ? grid.material : [grid.material];
  materials.forEach((material) => {
    material.transparent = true;
    material.opacity = plane === 'xy' ? 0.7 : 0.28;
    material.depthWrite = false;
  });
  scene.add(grid);
  return grid;
}

export const gridXY = createPlaneGrid('xy');
export const gridXZ = createPlaneGrid('xz');
export const gridYZ = createPlaneGrid('yz');

function addAxis(start, end, color, parent = scene) {
  const geometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(...start),
    new THREE.Vector3(...end)
  ]);
  parent.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color })));
}

export const zAxisGroup = new THREE.Group();
addAxis([-10, 0, 0.02], [10, 0, 0.02], 0x303943);
addAxis([0, -10, 0.02], [0, 10, 0.02], 0x303943);
addAxis([0, 0, -10], [0, 0, 10], 0x2878c7, zAxisGroup);

function addCoordinateLabel(text, x, y, z = 0.05, parent = scene) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  context.font = '32px sans-serif';
  context.fillStyle = '#59636e';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, 64, 32);

  const texture = new THREE.CanvasTexture(canvas);
  const label = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false
  }));
  label.position.set(x, y, z);
  label.scale.set(0.55, 0.28, 1);
  parent.add(label);
}

for (let value = -10; value <= 10; value += 1) {
  if (value !== 0) {
    addCoordinateLabel(String(value), value, -0.36);
    addCoordinateLabel(String(value), -0.38, value);
    addCoordinateLabel(String(value), 0.4, 0.18, value, zAxisGroup);
  }
}
addCoordinateLabel('0', -0.28, -0.36);
addCoordinateLabel('x', 9.55, -0.42);
addCoordinateLabel('y', -0.42, 9.5);
addCoordinateLabel('z', 0.4, 0.52, 9.5, zAxisGroup);
scene.add(zAxisGroup);

// Switches the coordinate guides and camera behavior without changing the app UI.
export function setSceneMode(mode) {
  const is3d = mode === '3d' || mode === 'fractal';
  gridXY.visible = true;
  gridXZ.visible = is3d;
  gridYZ.visible = is3d;
  zAxisGroup.visible = is3d;
  controls.enableRotate = is3d;

  camera.position.set(is3d ? 6 : 0, is3d ? 6 : 0, is3d ? 10 : 12);
  camera.up.set(0, 1, 0);
  controls.target.set(0, 0, 0);
  controls.update();
}

// Fits the view to the supplied bounds while retaining the current dimension mode.
export function fitCamera(center, radius, mode) {
  const aspectScale = Math.min(1, camera.aspect);
  const distance = Math.max(
    radius / (Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * aspectScale) * 1.2,
    8
  );
  controls.target.copy(center);
  camera.up.set(0, 1, 0);
  if (mode === '2d') {
    camera.position.set(center.x, center.y, center.z + distance);
  } else {
    camera.position.copy(center).addScaledVector(
      new THREE.Vector3(6, 6, 10).normalize(),
      distance
    );
  }
  controls.update();
}

// Calls the app's per-frame updates, then updates controls and draws the scene.
export function startRenderLoop(beforeRender) {
  function renderFrame() {
    requestAnimationFrame(renderFrame);
    beforeRender();
    controls.update();
    renderer.render(scene, camera);
  }
  renderFrame();
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
