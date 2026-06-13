// Batería realista animada por onsets reales: cascos lacados con aros y
// tensores cromados, parches, platos perfilados en bronce con soportes y
// parche frontal con el logo de la banda.
// Trazabilidad: REQ-F-06 (Batería 3D).

import * as THREE from "three";
import { chromeMaterial } from "./fretted.js";

const SHELL_COLOR = 0x7e1f24; // lacado vino, a juego con la Rickenbacker
const HEAD_MATERIAL = new THREE.MeshPhysicalMaterial({
  color: 0xe9e6dd,
  roughness: 0.55,
  clearcoat: 0.4,
});

// Parche frontal del bombo con el NOMBRE DE LA BANDA de la canción (no
// hardcodeado): reparte el nombre en hasta 2 líneas equilibradas y ajusta el
// tamaño de letra para que quepa.
function logoTexture(bandName = "BANDA") {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#e9e6dd";
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = "#1d1d22";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const words = (bandName || "BANDA").toUpperCase().split(/\s+/).filter(Boolean);
  const lines = [];
  if (words.length <= 1) {
    lines.push(words[0] ?? "BANDA");
  } else {
    // Dos líneas equilibradas por longitud de caracteres.
    const half = Math.ceil(words.join(" ").length / 2);
    let first = [];
    let used = 0;
    for (const word of words) {
      if (used < half || !first.length) { first.push(word); used += word.length + 1; }
      else { lines[1] = (lines[1] ? `${lines[1]} ` : "") + word; }
    }
    lines[0] = first.join(" ");
    if (!lines[1]) lines.length = 1;
  }
  const longest = Math.max(...lines.map((l) => l.length), 1);
  const fontSize = Math.max(18, Math.min(46, Math.floor(440 / longest)));
  ctx.font = `bold ${fontSize}px 'Segoe UI', sans-serif`;
  const lineGap = fontSize + 8;
  const startY = 138 - ((lines.length - 1) * lineGap) / 2;
  lines.forEach((line, i) => ctx.fillText(line, 128, startY + i * lineGap));

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// Casco de tambor con parche, aros y tensores cromados.
function drumShell(radius, height) {
  const group = new THREE.Group();
  const shell = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, height, 28, 1, true),
    new THREE.MeshPhysicalMaterial({
      color: SHELL_COLOR,
      roughness: 0.25,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
      side: THREE.DoubleSide,
    }),
  );
  const head = new THREE.Mesh(new THREE.CircleGeometry(radius, 28), HEAD_MATERIAL);
  head.rotation.x = -Math.PI / 2;
  head.position.y = height / 2 + 0.001;
  const hoopMaterial = chromeMaterial();
  for (const y of [height / 2, -height / 2]) {
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(radius + 0.004, 0.008, 8, 28), hoopMaterial);
    hoop.rotation.x = Math.PI / 2;
    hoop.position.y = y;
    group.add(hoop);
  }
  for (let lug = 0; lug < 6; lug += 1) {
    const angle = (lug / 6) * Math.PI * 2;
    const tensioner = new THREE.Mesh(new THREE.BoxGeometry(0.014, height * 0.7, 0.014), hoopMaterial);
    tensioner.position.set(Math.cos(angle) * (radius + 0.008), 0, Math.sin(angle) * (radius + 0.008));
    group.add(tensioner);
  }
  group.add(shell, head);
  return group;
}

// Plato perfilado (campana + cono suave) en bronce.
function cymbal(radius) {
  const points = [
    new THREE.Vector2(0.0, 0.024),
    new THREE.Vector2(radius * 0.16, 0.02),
    new THREE.Vector2(radius * 0.4, 0.009),
    new THREE.Vector2(radius * 0.75, 0.004),
    new THREE.Vector2(radius, 0.0),
  ];
  const disc = new THREE.Mesh(
    new THREE.LatheGeometry(points, 36),
    new THREE.MeshPhysicalMaterial({
      color: 0xc8a23c,
      metalness: 1.0,
      roughness: 0.32,
      clearcoat: 0.6,
      side: THREE.DoubleSide,
    }),
  );
  return disc;
}

function stand(x, z, height) {
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.013, height, 10), chromeMaterial());
  pole.position.set(x, height / 2, z);
  return pole;
}

// `track` lo pasa setBand (lo ignora la batería); `bandName` rotula el parche.
export function createDrums(_track, bandName) {
  const group = new THREE.Group();

  // Bombo de pie con parche frontal con el nombre de la banda y patas.
  const kick = drumShell(0.42, 0.45);
  kick.rotation.x = Math.PI / 2;
  kick.position.set(0, 0.43, 0.15);
  const logo = new THREE.Mesh(
    new THREE.CircleGeometry(0.41, 28),
    new THREE.MeshStandardMaterial({ map: logoTexture(bandName), roughness: 0.6 }),
  );
  logo.position.set(0, 0.43, 0.382);
  group.add(kick, logo);
  for (const side of [-1, 1]) {
    const legMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.01, 0.4, 8), chromeMaterial());
    legMesh.rotation.z = side * 0.5;
    legMesh.position.set(side * 0.42, 0.2, 0.3);
    group.add(legMesh);
  }

  const snare = drumShell(0.2, 0.14);
  snare.position.set(-0.5, 0.66, 0.38);
  group.add(snare, stand(-0.5, 0.38, 0.6));

  const tom1 = drumShell(0.16, 0.18);
  tom1.position.set(-0.2, 0.97, 0.08);
  const tom2 = drumShell(0.18, 0.2);
  tom2.position.set(0.22, 0.97, 0.08);
  group.add(tom1, tom2);

  const hihatTop = cymbal(0.22);
  hihatTop.position.set(-0.85, 0.98, 0.32);
  const hihatBottom = cymbal(0.22);
  hihatBottom.rotation.x = Math.PI;
  hihatBottom.position.set(-0.85, 0.94, 0.32);
  group.add(hihatTop, hihatBottom, stand(-0.85, 0.32, 0.95));

  const crash = cymbal(0.3);
  crash.rotation.z = 0.12;
  crash.position.set(0.85, 1.28, 0.2);
  const ride = cymbal(0.34);
  ride.rotation.z = -0.1;
  ride.position.set(1.15, 1.12, -0.25);
  group.add(crash, ride, stand(0.85, 0.2, 1.26), stand(1.15, -0.25, 1.1));

  const animated = [
    { mesh: kick, axis: "z", weight: 1.0 },
    { mesh: snare, axis: "y", weight: 0.8 },
    { mesh: tom1, axis: "y", weight: 0.5 },
    { mesh: tom2, axis: "y", weight: 0.5 },
  ];
  const basePositions = animated.map((part) => part.mesh.position.y);

  function update(frame) {
    const pulse = frame.drumPulse;
    const energy = frame.envelopes.drums ?? 0;
    animated.forEach((part, index) => {
      const bounce = pulse * part.weight * 0.045;
      part.mesh.position.y = basePositions[index] + (index % 2 === 0 ? bounce : -bounce * 0.5);
      const squash = 1 + pulse * part.weight * 0.08;
      part.mesh.scale.set(squash, 1 / squash, squash);
    });
    hihatTop.position.y = 0.98 + pulse * 0.04;
    hihatTop.rotation.z = pulse * 0.1;
    crash.rotation.x = Math.sin(frame.t * 7) * 0.07 * (pulse + energy * 0.4);
    ride.rotation.x = Math.cos(frame.t * 5) * 0.05 * (pulse + energy * 0.3);
  }

  return { group, update };
}
