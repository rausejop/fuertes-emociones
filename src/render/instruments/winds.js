// Sección de vientos 3D: tres tubos estilizados cuyo pabellón brilla y se
// inclina con la energía y las notas de su pista (derivada, best-effort).
// Trazabilidad: REQ-F-08 (Instrumentos de Viento 3D).

import * as THREE from "three";

export function createWinds() {
  const group = new THREE.Group();
  const pipes = [];

  for (let index = 0; index < 3; index += 1) {
    const pipe = new THREE.Group();
    const height = 0.85 + index * 0.18;
    const material = new THREE.MeshPhysicalMaterial({
      color: 0xc9a227,
      metalness: 1.0,
      roughness: 0.22,
      clearcoat: 0.8,
      clearcoatRoughness: 0.15,
      emissive: 0xc9a227,
      emissiveIntensity: 0,
    });
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, height, 16), material);
    tube.position.y = height / 2;
    const bell = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.22, 20, 1, true), material.clone());
    bell.rotation.x = Math.PI;
    bell.position.y = height + 0.1;
    pipe.add(tube, bell);
    pipe.position.x = (index - 1) * 0.5;
    group.add(pipe);
    pipes.push({ pipe, bell, baseRotation: 0 });
  }

  function update(frame) {
    const energy = frame.envelopes.winds ?? 0;
    const note = frame.notes.winds;
    pipes.forEach(({ pipe, bell }, index) => {
      const phase = frame.t * 2 + index * 2.1;
      pipe.rotation.z = Math.sin(phase) * 0.08 * energy;
      bell.material.emissiveIntensity = energy * (note ? 1.6 : 0.7);
      const swell = 1 + energy * 0.18 + (note ? 0.08 : 0);
      bell.scale.set(swell, swell, swell);
    });
  }

  return { group, update };
}
