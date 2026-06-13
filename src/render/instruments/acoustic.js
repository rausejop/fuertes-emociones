// Alhambra Jumbo Luthier (Álvaro Urquijo en "Fuertes Emociones"): guitarra
// acústica jumbo de acabado mate natural, con las cuerdas 3ª y 4ª dobladas
// (8 cuerdas, no 12). Boca con roseta, golpeador y puente con pins.
// Resalta el traste y la cuerda exactos de la nota activa.
// Trazabilidad: REQ-F-04 (Guitarra 3D / lead).

import * as THREE from "three";
import { addStrap, buildNeck, chromeMaterial, extrudedBody, midiToFretPosition } from "./fretted.js";

const TUNING = [40, 45, 50, 55, 59, 64]; // E2 A2 D3 G3 B3 E4 (afinación estándar)

// Silueta jumbo: hombros estrechos, lower bout amplio y redondo, cintura suave.
function jumboOutline(s) {
  s.moveTo(-0.3, 0.085);
  s.quadraticCurveTo(-0.4, 0.2, -0.18, 0.235); // hombro superior
  s.quadraticCurveTo(-0.02, 0.255, 0.12, 0.205);
  s.quadraticCurveTo(0.05, 0.12, 0.06, 0.04); // cintura
  s.quadraticCurveTo(0.07, -0.06, 0.18, -0.16);
  s.quadraticCurveTo(0.08, -0.27, -0.12, -0.275); // lower bout amplio
  s.quadraticCurveTo(-0.36, -0.28, -0.3, -0.12);
  s.quadraticCurveTo(-0.2, -0.05, -0.21, 0.0);
  s.quadraticCurveTo(-0.22, 0.04, -0.3, 0.085);
  return s;
}

export function createAcoustic() {
  const group = new THREE.Group();

  // Tapa de pícea mate (madera clara), acabado mate (sin laca).
  const body = extrudedBody(jumboOutline, {
    depth: 0.11,
    color: 0xd8b577,
    matte: true,
  });
  group.add(body);

  // Aros/fondo más oscuros visibles en el canto.
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.27, 0.055, 8, 36),
    new THREE.MeshStandardMaterial({ color: 0x6e4a2a, roughness: 0.75 }),
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.set(-0.06, -0.02, 0);
  rim.scale.set(1.0, 1.18, 1);
  group.add(rim);

  // Boca con roseta y "sombra" interior.
  const soundhole = new THREE.Mesh(
    new THREE.CircleGeometry(0.072, 32),
    new THREE.MeshStandardMaterial({ color: 0x140d07, roughness: 0.9 }),
  );
  soundhole.rotation.x = -Math.PI / 2;
  soundhole.position.set(-0.12, 0.058, 0);
  const rosette = new THREE.Mesh(
    new THREE.TorusGeometry(0.082, 0.008, 8, 32),
    new THREE.MeshStandardMaterial({ color: 0x3a2a14, roughness: 0.6 }),
  );
  rosette.rotation.x = -Math.PI / 2;
  rosette.position.set(-0.12, 0.056, 0);
  group.add(soundhole, rosette);

  // Golpeador (pickguard) en lágrima junto a la boca.
  const pickguard = new THREE.Mesh(
    new THREE.CircleGeometry(0.06, 24, 0, Math.PI),
    new THREE.MeshStandardMaterial({ color: 0x1c130b, roughness: 0.5, side: THREE.DoubleSide }),
  );
  pickguard.rotation.x = -Math.PI / 2;
  pickguard.rotation.z = -0.5;
  pickguard.position.set(-0.04, 0.057, -0.085);
  pickguard.scale.set(1.3, 1, 0.8);
  group.add(pickguard);

  // Puente de palosanto con pins, sobre la tapa.
  const bridge = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.018, 0.05),
    new THREE.MeshStandardMaterial({ color: 0x2a1a0e, roughness: 0.6 }),
  );
  bridge.position.set(0.04, 0.062, 0);
  group.add(bridge);
  for (let pin = 0; pin < 6; pin += 1) {
    const dot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.005, 0.005, 0.01, 8),
      new THREE.MeshStandardMaterial({ color: 0xe8e2d2, roughness: 0.4 }),
    );
    dot.position.set(0.02, 0.07, -0.04 + pin * 0.016);
    group.add(dot);
  }

  // Mástil ancho con las cuerdas 3ª y 4ª dobladas (índices 2 y 3 de grave→agudo).
  const neck = buildNeck({
    stringCount: 6,
    doubledCourses: [2, 3],
    neckLength: 0.66,
    highlightColor: 0xffd27a,
    neckColor: 0xc79a5e,
    fingerboardColor: 0x2a1a0e,
  });
  group.add(neck.group);

  // Pala con clavijas (8 ejes por el doblado de las dos cuerdas centrales).
  const pegMaterial = chromeMaterial();
  for (let peg = 0; peg < 8; peg += 1) {
    const tuner = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.018, 8), pegMaterial);
    const sideZ = peg % 2 === 0 ? -1 : 1;
    tuner.position.set(neck.headstock.position.x - 0.05 + Math.floor(peg / 2) * 0.03, 0.06, sideZ * (neck.neckWidth / 2 + 0.012));
    group.add(tuner);
  }

  addStrap(group);

  function update(frame) {
    const note = frame.notes.guitar;
    if (!note) {
      neck.highlight(null, 0);
      return;
    }
    neck.highlight(midiToFretPosition(note.midi, TUNING), frame.beatPulse);
  }

  return { group, update };
}
