// Fender Telecaster (Álvaro Urquijo, lead guitar): cuerpo single-cutaway en
// butterscotch blonde, golpeador negro, dos pastillas y mástil de arce.
// Resalta el traste y la cuerda exactos de la nota activa.
// Trazabilidad: REQ-F-04 (Guitarra 3D / lead).

import * as THREE from "three";
import { addStrap, buildNeck, chromeMaterial, extrudedBody, midiToFretPosition } from "./fretted.js";

const TUNING = [40, 45, 50, 55, 59, 64]; // E2 A2 D3 G3 B3 E4

function teleOutline(s) {
  s.moveTo(-0.24, 0.07);
  s.quadraticCurveTo(-0.33, 0.19, -0.13, 0.2);
  s.quadraticCurveTo(0.08, 0.215, 0.2, 0.15);
  s.quadraticCurveTo(0.3, 0.08, 0.3, -0.01);
  s.quadraticCurveTo(0.3, -0.13, 0.16, -0.18);
  s.quadraticCurveTo(0.0, -0.225, -0.14, -0.19);
  s.quadraticCurveTo(-0.3, -0.15, -0.24, -0.065);
  s.quadraticCurveTo(-0.205, -0.015, -0.24, 0.07); // cutaway junto al mástil
  return s;
}

export function createGuitar() {
  const group = new THREE.Group();

  const body = extrudedBody(teleOutline, { depth: 0.055, color: 0xd9a648, roughness: 0.25 });
  group.add(body);

  // Golpeador negro (media luna) y placa de control cromada.
  const pickguard = new THREE.Mesh(
    new THREE.CylinderGeometry(0.13, 0.13, 0.004, 20, 1, false, 0, Math.PI),
    new THREE.MeshStandardMaterial({ color: 0x16161a, roughness: 0.35 }),
  );
  pickguard.rotation.y = Math.PI / 2;
  pickguard.position.set(-0.06, 0.032, 0.03);
  group.add(pickguard);

  const controlPlate = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.004, 0.045), chromeMaterial());
  controlPlate.position.set(0.12, 0.032, 0.13);
  group.add(controlPlate);
  for (const x of [0.08, 0.15]) {
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.018, 12), chromeMaterial());
    knob.position.set(x, 0.042, 0.13);
    group.add(knob);
  }

  // Pastillas y puente con placa (ashtray) Telecaster.
  const pickupMaterial = new THREE.MeshStandardMaterial({ color: 0x101014, roughness: 0.4 });
  const neckPickup = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.012, 0.085), pickupMaterial);
  neckPickup.position.set(-0.17, 0.036, 0);
  const bridgePickup = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.012, 0.095), pickupMaterial);
  bridgePickup.rotation.y = 0.12;
  bridgePickup.position.set(0.06, 0.036, 0);
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.014, 0.11), chromeMaterial());
  bridge.position.set(0.11, 0.034, 0);
  group.add(neckPickup, bridgePickup, bridge);

  const neck = buildNeck({
    stringCount: 6,
    highlightColor: 0xffa726,
    neckColor: 0xd6b073, // arce claro
    fingerboardColor: 0xc9a063, // diapasón de arce (Tele de finales de los 70)
  });
  group.add(neck.group);

  // Pala Fender: clavijas en línea a un lado.
  const pegMaterial = chromeMaterial();
  for (let peg = 0; peg < 6; peg += 1) {
    const tuner = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.02, 8), pegMaterial);
    tuner.position.set(neck.headstock.position.x - 0.08 + peg * 0.03, 0.06, -neck.neckWidth / 2 - 0.01);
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
