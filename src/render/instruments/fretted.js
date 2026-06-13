// Base compartida para instrumentos de mástil: cuerpos extruidos a partir de
// la silueta real de cada modelo, mástil con trastes/cuerdas y resolución de
// nota MIDI -> (cuerda, traste) para el resaltado exacto.
// Trazabilidad: REQ-F-04, REQ-F-05.

import * as THREE from "three";

export const FRET_COUNT = 12;

// Devuelve la posición (cuerda, traste) con el traste más bajo que produce la nota.
export function midiToFretPosition(midi, tuning) {
  let best = null;
  for (let string = 0; string < tuning.length; string += 1) {
    const fret = midi - tuning[string];
    if (fret >= 0 && fret <= FRET_COUNT && (best === null || fret < best.fret)) {
      best = { string, fret };
    }
  }
  return best;
}

// Extruye la silueta 2D del cuerpo (plano X-Y) y la tumba al plano X-Z, de
// modo que la tapa mira a +Y (las cuerdas corren por encima, como el mástil).
export function extrudedBody(
  buildShape,
  { depth, color, metalness = 0.1, roughness = 0.32, matte = false },
) {
  const shape = buildShape(new THREE.Shape());
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSize: 0.012,
    bevelThickness: 0.01,
    bevelSegments: 3,
    curveSegments: 32,
  });
  // Eléctrica: laca nitrocelulosa (clearcoat). Acústica: acabado mate (madera).
  const material = matte
    ? new THREE.MeshStandardMaterial({ color, metalness: 0, roughness: 0.78 })
    : new THREE.MeshPhysicalMaterial({
        color,
        metalness,
        roughness,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
      });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = -depth / 2;
  return mesh;
}

export function chromeMaterial() {
  return new THREE.MeshStandardMaterial({ color: 0xd4d9e0, metalness: 1.0, roughness: 0.12 });
}

// Correa de cuero: arco que sube desde el cuerpo hacia el hombro del músico,
// para que el instrumento se vea realmente colgado.
// Trazabilidad: REQ-F-04, REQ-F-05 (instrumentos colgados de forma realista).
export function addStrap(group) {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.18, 0.02, 0.1),
    new THREE.Vector3(0.06, 0.34, -0.04),
    new THREE.Vector3(-0.12, 0.46, -0.14),
    new THREE.Vector3(-0.3, 0.24, -0.15),
    new THREE.Vector3(-0.36, 0.02, -0.02),
  ]);
  const strap = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 24, 0.014, 8),
    new THREE.MeshStandardMaterial({ color: 0x2a1c12, roughness: 0.75 }),
  );
  group.add(strap);
}

// Mástil completo: diapasón, trastes, cejuela, cuerdas (dobles para 12 cuerdas),
// puntos de posición y marcador de nota activa.
export function buildNeck({
  stringCount,
  doubleStrings = false,
  doubledCourses = null, // p. ej. [2, 3] para doblar solo 3ª y 4ª (Alhambra de Álvaro)
  neckLength = 0.62, // proporción real: mástil ~1.4x el largo del cuerpo
  fretCount = FRET_COUNT,
  highlightColor,
  fingerboardColor = 0x2e2017,
  neckColor = 0xc9a063,
}) {
  const group = new THREE.Group();
  const neckWidth = 0.05 + stringCount * 0.024;
  const bodyEdge = -0.26; // donde el mástil entra al cuerpo
  const fretSpacing = neckLength / fretCount;

  const neck = new THREE.Mesh(
    new THREE.BoxGeometry(neckLength + 0.1, 0.035, neckWidth),
    new THREE.MeshStandardMaterial({ color: neckColor, roughness: 0.5 }),
  );
  neck.position.set(bodyEdge - neckLength / 2, 0.045, 0);
  group.add(neck);

  const fingerboard = new THREE.Mesh(
    new THREE.BoxGeometry(neckLength + 0.02, 0.014, neckWidth),
    new THREE.MeshStandardMaterial({ color: fingerboardColor, roughness: 0.55 }),
  );
  fingerboard.position.set(bodyEdge - neckLength / 2, 0.068, 0);
  group.add(fingerboard);

  const fretMaterial = chromeMaterial();
  for (let fret = 0; fret <= fretCount; fret += 1) {
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(fret === 0 ? 0.018 : 0.008, 0.012, neckWidth),
      fretMaterial,
    );
    bar.position.set(bodyEdge - fret * fretSpacing, 0.077, 0);
    group.add(bar);
  }

  // Puntos de posición clásicos en el diapasón.
  const dotMaterial = new THREE.MeshStandardMaterial({ color: 0xe8e2d2, roughness: 0.4 });
  for (const marker of [3, 5, 7, 9, 12]) {
    if (marker > fretCount) break;
    const dot = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.004, 10), dotMaterial);
    dot.position.set(bodyEdge - (marker - 0.5) * fretSpacing, 0.076, 0);
    group.add(dot);
  }

  const stringSpan = neckWidth - 0.035;
  const stringZ = (string) =>
    stringCount === 1 ? 0 : -stringSpan / 2 + (string * stringSpan) / (stringCount - 1);

  const stringMaterial = new THREE.MeshStandardMaterial({
    color: 0xd8d8d0,
    metalness: 0.9,
    roughness: 0.2,
  });
  // Las cuerdas van de la cejuela al puente (sobre el cuerpo, x ~ +0.15).
  const stringLength = neckLength + 0.41;
  const stringCenterX = (-0.11 - neckLength) / 2;
  for (let string = 0; string < stringCount; string += 1) {
    const isDoubled = doubleStrings || (doubledCourses && doubledCourses.includes(string));
    const offsets = isDoubled ? [-0.0055, 0.0055] : [0];
    for (const offset of offsets) {
      const radius = 0.0035 - string * 0.0003;
      const wire = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius, stringLength, 6),
        stringMaterial,
      );
      wire.rotation.z = Math.PI / 2;
      wire.position.set(stringCenterX, 0.085, stringZ(string) + offset);
      group.add(wire);
    }
  }

  const marker = new THREE.Mesh(
    new THREE.SphereGeometry(0.028, 16, 16),
    new THREE.MeshStandardMaterial({
      color: highlightColor,
      emissive: highlightColor,
      emissiveIntensity: 0,
    }),
  );
  marker.visible = false;
  group.add(marker);

  function highlight(position, intensity) {
    if (!position) {
      marker.visible = false;
      return;
    }
    const x =
      position.fret === 0 ? bodyEdge + 0.03 : bodyEdge - (position.fret - 0.5) * fretSpacing;
    marker.position.set(x, 0.1, stringZ(position.string));
    marker.visible = true;
    marker.material.emissiveIntensity = 0.8 + 1.6 * intensity;
  }

  // Pala genérica; cada modelo la recoloca/colorea.
  const headstock = new THREE.Mesh(
    new THREE.BoxGeometry(0.15, 0.02, neckWidth + 0.02),
    new THREE.MeshStandardMaterial({ color: neckColor, roughness: 0.5 }),
  );
  headstock.position.set(bodyEdge - neckLength - 0.07, 0.05, 0);
  group.add(headstock);

  return { group, highlight, stringZ, headstock, neckWidth, bodyEdge };
}
