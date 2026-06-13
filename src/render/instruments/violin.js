// Cuerda frotada 3D (violín / violonchelo): cuerpo con silueta de bouts, mástil,
// voluta, diapasón, puente, cuatro cuerdas, efes y arco. La crin del arco frota
// adelante y atrás con la energía de su pista; las cuerdas brillan al sonar.
// Es un instrumento GENÉRICO del framework: cualquier canción puede pedir
// `violin`/`cello` en su roster (fe:BandMember). Las canciones sin cuerdas
// simplemente no lo instancian.
// Trazabilidad: REQ-F-08 (instrumentos 3D), REQ-F-09 (formación por canción).

import * as THREE from "three";

// Silueta del cuerpo (vista superior): bout inferior ancho, cintura, bout
// superior. Se extruye fina para dar volumen a la tapa.
function bodyShape(lower, upper, waist, length) {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(lower, 0, lower, length * 0.3, waist, length * 0.5);
  s.bezierCurveTo(upper, length * 0.66, upper, length * 0.92, 0, length);
  s.bezierCurveTo(-upper, length * 0.92, -upper, length * 0.66, -waist, length * 0.5);
  s.bezierCurveTo(-lower, length * 0.3, -lower, 0, 0, 0);
  return s;
}

// Construye una cuerda frotada parametrizada. El grupo queda tumbado con la
// tapa hacia +Z (lo coloca `placeInstrument`/HOLD según el rol).
function buildBowed({ scale = 1, body = 0x6a2e1a } = {}) {
  const group = new THREE.Group();
  const len = 0.62 * scale;
  const lower = 0.22 * scale;
  const upper = 0.18 * scale;
  const waist = 0.1 * scale;

  const wood = new THREE.MeshPhysicalMaterial({
    color: body,
    metalness: 0.0,
    roughness: 0.28,
    clearcoat: 0.9,
    clearcoatRoughness: 0.18,
  });
  const dark = new THREE.MeshStandardMaterial({ color: 0x140b06, roughness: 0.4 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xcdd2da, metalness: 0.9, roughness: 0.25 });

  // Cuerpo (tapa extruida con bordes redondeados).
  const geo = new THREE.ExtrudeGeometry(bodyShape(lower, upper, waist, len), {
    depth: 0.05 * scale,
    bevelEnabled: true,
    bevelThickness: 0.012 * scale,
    bevelSize: 0.012 * scale,
    bevelSegments: 2,
    steps: 1,
  });
  geo.center();
  const bodyMesh = new THREE.Mesh(geo, wood);
  group.add(bodyMesh);

  // Efes (dos ranuras oscuras a los lados del puente).
  for (const side of [-1, 1]) {
    const f = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.008 * scale, 0.1 * scale, 2, 6),
      dark,
    );
    f.position.set(side * 0.07 * scale, 0, 0.03 * scale);
    group.add(f);
  }

  // Puente.
  const bridge = new THREE.Mesh(
    new THREE.BoxGeometry(0.12 * scale, 0.05 * scale, 0.012 * scale),
    new THREE.MeshStandardMaterial({ color: 0xc9a66b, roughness: 0.5 }),
  );
  bridge.position.set(0, -0.06 * len, 0.04 * scale);
  group.add(bridge);

  // Tailpiece.
  const tail = new THREE.Mesh(
    new THREE.BoxGeometry(0.07 * scale, 0.16 * scale, 0.02 * scale),
    dark,
  );
  tail.position.set(0, -len * 0.34, 0.04 * scale);
  group.add(tail);

  // Mástil + diapasón + voluta, saliendo por la parte superior (+Y).
  const neckLen = 0.46 * scale;
  const neck = new THREE.Mesh(
    new THREE.BoxGeometry(0.05 * scale, neckLen, 0.05 * scale),
    new THREE.MeshStandardMaterial({ color: 0x3a2415, roughness: 0.45 }),
  );
  neck.position.set(0, len / 2 + neckLen / 2 - 0.02 * scale, 0.02 * scale);
  group.add(neck);
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(0.05 * scale, neckLen * 0.96, 0.02 * scale),
    dark,
  );
  board.position.set(0, neck.position.y, 0.05 * scale);
  group.add(board);
  // Voluta (caracola) estilizada.
  const scroll = new THREE.Mesh(new THREE.TorusGeometry(0.05 * scale, 0.02 * scale, 8, 16), dark);
  scroll.position.set(0, len / 2 + neckLen, 0.02 * scale);
  group.add(scroll);
  // Clavijas.
  for (const side of [-1, 1]) {
    for (const j of [0, 1]) {
      const peg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.012 * scale, 0.012 * scale, 0.1 * scale, 8),
        dark,
      );
      peg.rotation.z = Math.PI / 2;
      peg.position.set(side * 0.06 * scale, len / 2 + neckLen * (0.78 + j * 0.12), 0.02 * scale);
      group.add(peg);
    }
  }

  // Cuatro cuerdas del puente a la voluta.
  const strings = [];
  for (let i = 0; i < 4; i += 1) {
    const x = (i - 1.5) * 0.018 * scale;
    const top = len / 2 + neckLen;
    const bottom = -len * 0.06;
    const str = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0035 * scale, 0.0035 * scale, top - bottom, 5),
      chrome.clone(),
    );
    str.position.set(x, (top + bottom) / 2, 0.055 * scale);
    group.add(str);
    strings.push(str);
  }

  // Arco: vara fina + crin, paralelo al cuerpo, listo para frotar.
  const bow = new THREE.Group();
  const stick = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008 * scale, 0.008 * scale, 0.72 * scale, 8),
    new THREE.MeshStandardMaterial({ color: 0x2a1a0e, roughness: 0.5 }),
  );
  stick.rotation.z = Math.PI / 2;
  const hair = new THREE.Mesh(
    new THREE.BoxGeometry(0.7 * scale, 0.012 * scale, 0.004 * scale),
    new THREE.MeshStandardMaterial({ color: 0xefe7d2, roughness: 0.7 }),
  );
  hair.position.y = -0.03 * scale;
  bow.add(stick, hair);
  bow.position.set(0, 0, 0.12 * scale);
  group.add(bow);

  return { group, strings, bow, bridgeY: -0.06 * len };
}

function makeUpdate({ strings, bow }, track, scaleFactor) {
  return function update(frame) {
    const energy = frame.envelopes?.[track] ?? 0;
    const note = frame.notes?.[track];
    const pulse = frame.notePulses?.[track] ?? 0;
    // Vaivén del arco proporcional a la energía de la sección.
    bow.position.x = Math.sin(frame.t * 6) * 0.18 * scaleFactor * (0.3 + energy);
    bow.rotation.z = Math.sin(frame.t * 6) * 0.04 * energy;
    for (const str of strings) {
      str.material.emissive?.setHex(0x88aaff);
      str.material.emissiveIntensity = note ? 0.25 + pulse * 0.6 : 0.05;
    }
  };
}

export function createViolin(track = "winds") {
  const built = buildBowed({ scale: 1, body: 0x7a2f17 });
  return { group: built.group, update: makeUpdate(built, track, 1) };
}

export function createCello(track = "winds") {
  // Violonchelo: misma silueta a mayor escala (lo coloca vertical el HOLD).
  const built = buildBowed({ scale: 1.7, body: 0x5e2a16 });
  return { group: built.group, update: makeUpdate(built, track, 1.7) };
}
