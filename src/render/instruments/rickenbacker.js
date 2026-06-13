// Rickenbacker 360/12 Fireglo (Enrique Urquijo, rítmica y voz): cuerpo
// semihueco redondeado, boca "slash" blanca, golpeador blanco de dos niveles
// y 12 cuerdas. Pulsa con la energía real de la pista de guitarra (jangle).
// Trazabilidad: REQ-F-04 (guitarra rítmica de la escena), REQ-F-09.

import * as THREE from "three";
import { addStrap, buildNeck, chromeMaterial, extrudedBody } from "./fretted.js";

function rickyOutline(s) {
  s.moveTo(-0.26, 0.1); // cuerno superior suave
  s.quadraticCurveTo(-0.32, 0.22, -0.1, 0.235);
  s.quadraticCurveTo(0.14, 0.245, 0.25, 0.16);
  s.quadraticCurveTo(0.34, 0.08, 0.33, -0.02);
  s.quadraticCurveTo(0.32, -0.15, 0.19, -0.21);
  s.quadraticCurveTo(0.04, -0.26, -0.12, -0.235); // redondez 360 (bordes suaves)
  s.quadraticCurveTo(-0.32, -0.2, -0.26, -0.095);
  s.quadraticCurveTo(-0.165, -0.045, -0.165, 0.0);
  s.quadraticCurveTo(-0.165, 0.045, -0.26, 0.1);
  return s;
}

export function createRickenbacker() {
  const group = new THREE.Group();

  // Fireglo: rojo profundo con tapa que se aclara al centro.
  const body = extrudedBody(rickyOutline, { depth: 0.07, color: 0x7e1f1a, roughness: 0.22 });
  group.add(body);
  const top = new THREE.Mesh(
    new THREE.CylinderGeometry(0.15, 0.15, 0.004, 24),
    new THREE.MeshStandardMaterial({ color: 0xa84a28, roughness: 0.3 }),
  );
  top.position.set(0.04, 0.037, 0);
  group.add(top);

  // Boca "slash" blanca característica.
  const slash = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.005, 0.022),
    new THREE.MeshStandardMaterial({ color: 0xf4f1e8, roughness: 0.4 }),
  );
  slash.rotation.y = -0.45;
  slash.position.set(-0.02, 0.041, -0.085);
  group.add(slash);

  // Golpeador blanco y dos pastillas (toaster) cromadas.
  const pickguard = new THREE.Mesh(
    new THREE.CylinderGeometry(0.115, 0.115, 0.004, 20, 1, false, 0, Math.PI),
    new THREE.MeshStandardMaterial({ color: 0xf4f1e8, roughness: 0.35 }),
  );
  pickguard.rotation.y = Math.PI / 2;
  pickguard.position.set(-0.02, 0.043, 0.06);
  group.add(pickguard);

  const pickups = [];
  for (const x of [-0.16, 0.05]) {
    const pickup = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, 0.012, 0.09),
      new THREE.MeshStandardMaterial({
        color: 0xc7ccd4,
        metalness: 0.85,
        roughness: 0.3,
        emissive: 0xff8a50,
        emissiveIntensity: 0,
      }),
    );
    pickup.position.set(x, 0.042, 0);
    group.add(pickup);
    pickups.push(pickup);
  }

  // Cordal "R" cromado.
  const tailpiece = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.012, 0.1), chromeMaterial());
  tailpiece.position.set(0.24, 0.038, 0);
  group.add(tailpiece);

  const neck = buildNeck({
    stringCount: 6,
    doubleStrings: true, // 12 cuerdas en 6 órdenes
    neckLength: 0.56, // mástil corto característico de la 360/12
    highlightColor: 0xffd27a,
    neckColor: 0x6b3a22,
    fingerboardColor: 0x4a2c18,
  });
  group.add(neck.group);

  addStrap(group);

  function update(frame) {
    // Jangle: el brillo de pastillas y la vibración siguen la energía real.
    const energy = frame.envelopes.guitar ?? 0;
    for (const pickup of pickups) pickup.material.emissiveIntensity = energy * 1.3;
    group.rotation.x = Math.sin(frame.t * 9) * 0.012 * energy;
  }

  return { group, update };
}
