// Fender Precision Bass (Pedro A. Díaz): cuerpo offset sunburst con doble
// cutaway, golpeador blanco y pastilla partida. Resalta cuerda/traste y
// muestra la variación de acorde activa (A–G y alteraciones) en un rótulo.
// Trazabilidad: REQ-F-05 (Bajo 3D y Acordes).

import * as THREE from "three";
import { addStrap, buildNeck, chromeMaterial, extrudedBody, midiToFretPosition } from "./fretted.js";

const TUNING = [28, 33, 38, 43]; // E1 A1 D2 G2

function precisionOutline(s) {
  s.moveTo(-0.3, 0.115); // cuerno superior largo
  s.quadraticCurveTo(-0.36, 0.2, -0.17, 0.215);
  s.quadraticCurveTo(0.06, 0.23, 0.19, 0.16);
  s.quadraticCurveTo(0.33, 0.07, 0.32, -0.03);
  s.quadraticCurveTo(0.31, -0.15, 0.15, -0.2);
  s.quadraticCurveTo(-0.02, -0.24, -0.16, -0.2); // cuerno inferior corto
  s.quadraticCurveTo(-0.3, -0.16, -0.24, -0.08);
  s.quadraticCurveTo(-0.18, -0.03, -0.2, 0.035);
  s.quadraticCurveTo(-0.22, 0.08, -0.3, 0.115);
  return s;
}

export function createBass() {
  const group = new THREE.Group();

  // Sunburst: tapa ámbar sobre cuerpo oscuro (aproximación en dos capas).
  const body = extrudedBody(precisionOutline, { depth: 0.06, color: 0x3a2008, roughness: 0.3 });
  group.add(body);
  const burst = new THREE.Mesh(
    new THREE.CylinderGeometry(0.155, 0.155, 0.004, 24),
    new THREE.MeshStandardMaterial({ color: 0xb87a33, roughness: 0.35 }),
  );
  burst.position.set(0.03, 0.031, 0);
  group.add(burst);

  const pickguard = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.12, 0.004, 20, 1, false, 0, Math.PI),
    new THREE.MeshStandardMaterial({ color: 0xf4f1e8, roughness: 0.35 }),
  );
  pickguard.rotation.y = Math.PI / 2;
  pickguard.position.set(-0.07, 0.035, 0.035);
  group.add(pickguard);

  // Pastilla partida característica del Precision.
  const pickupMaterial = new THREE.MeshStandardMaterial({ color: 0x101014, roughness: 0.4 });
  const half1 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.014, 0.06), pickupMaterial);
  half1.position.set(-0.05, 0.038, -0.035);
  const half2 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.014, 0.06), pickupMaterial);
  half2.position.set(-0.02, 0.038, 0.035);
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.014, 0.1), chromeMaterial());
  bridge.position.set(0.16, 0.034, 0);
  group.add(half1, half2, bridge);

  const neck = buildNeck({
    stringCount: 4,
    neckLength: 0.82, // escala larga del Precision
    highlightColor: 0x7ee8fa,
    neckColor: 0xd6b073,
    fingerboardColor: 0x2e2017,
  });
  group.add(neck.group);

  addStrap(group);

  // El acorde del bajo se muestra en su widget propio (panel derecho), no
  // flotando sobre el músico.
  function update(frame) {
    const note = frame.notes.bass;
    if (!note) {
      neck.highlight(null, 0);
      return;
    }
    neck.highlight(midiToFretPosition(note.midi, TUNING), frame.beatPulse);
  }

  return { group, update };
}
