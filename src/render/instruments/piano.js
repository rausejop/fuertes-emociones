// Piano 3D de 3 octavas: hunde e ilumina la tecla exacta de la nota activa.
// Trazabilidad: REQ-F-07 (Piano 3D).

import * as THREE from "three";

const FIRST_MIDI = 48; // C3
const LAST_MIDI = 83; // B5
const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);
const WHITE_WIDTH = 0.062;
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

// Nombre con octava científica de un MIDI: 60 → "C4".
function noteLabel(midi) {
  return `${NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

// Cartel flotante (letra + número) que se reposiciona sobre la tecla pulsada.
function makeKeyLabel() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 64;
  const texture = new THREE.CanvasTexture(canvas);
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.16, 0.08, 1);
  sprite.visible = false;
  function setText(text) {
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, 128, 64);
    ctx.fillStyle = "rgba(10,14,20,0.85)";
    ctx.beginPath();
    ctx.roundRect(6, 8, 116, 48, 12);
    ctx.fill();
    ctx.fillStyle = "#2ee6a8";
    ctx.font = "bold 38px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 64, 34);
    texture.needsUpdate = true;
  }
  return { sprite, setText };
}

export function createPiano() {
  const group = new THREE.Group();
  const keysByMidi = new Map();

  const lacquer = new THREE.MeshPhysicalMaterial({
    color: 0x111318,
    roughness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.12, 0.46), lacquer);
  base.position.set(0, -0.09, 0.02);
  group.add(base);

  // Mueble realista: laterales, trasera y fieltro rojo en el borde del pianista.
  for (const side of [-1, 1]) {
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.1, 0.46), lacquer);
    cheek.position.set(side * 0.85, 0.02, 0.02);
    group.add(cheek);
  }
  const backboard = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.16, 0.06), lacquer);
  backboard.position.set(0, 0.05, 0.22);
  group.add(backboard);
  const felt = new THREE.Mesh(
    new THREE.BoxGeometry(1.6, 0.012, 0.02),
    new THREE.MeshStandardMaterial({ color: 0x8e1c2a, roughness: 0.8 }),
  );
  felt.position.set(0, 0.02, -0.16);
  group.add(felt);

  // Patas hasta el suelo para que el teclado no flote sobre el escenario.
  const legMaterial = new THREE.MeshStandardMaterial({ color: 0x101218, roughness: 0.6 });
  for (const [lx, lz] of [[-0.75, 0.12], [0.75, 0.12], [-0.75, -0.2], [0.75, -0.2]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.68, 10), legMaterial);
    leg.position.set(lx, -0.48, lz);
    group.add(leg);
  }

  let whiteIndex = 0;
  for (let midi = FIRST_MIDI; midi <= LAST_MIDI; midi += 1) {
    const pitchClass = midi % 12;
    const isBlack = BLACK_PITCH_CLASSES.has(pitchClass);
    if (!isBlack) {
      const key = new THREE.Mesh(
        new THREE.BoxGeometry(WHITE_WIDTH - 0.006, 0.035, 0.34),
        new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.35 }),
      );
      key.position.set(-0.78 + whiteIndex * WHITE_WIDTH, 0, 0);
      group.add(key);
      keysByMidi.set(midi, { mesh: key, baseY: 0, color: 0xf2f0ea });
      whiteIndex += 1;
    } else {
      // Teclas negras hacia el lado contrario al pianista (z positivo),
      // más altas y estrechas, como en un teclado real.
      const key = new THREE.Mesh(
        new THREE.BoxGeometry(WHITE_WIDTH * 0.52, 0.05, 0.2),
        new THREE.MeshStandardMaterial({ color: 0x121318, roughness: 0.3 }),
      );
      key.position.set(-0.78 + (whiteIndex - 0.5) * WHITE_WIDTH, 0.034, 0.07);
      group.add(key);
      keysByMidi.set(midi, { mesh: key, baseY: 0.034, color: 0x121318 });
    }
  }

  const label = makeKeyLabel();
  group.add(label.sprite);

  let activeKey = null;

  function release() {
    if (!activeKey) return;
    activeKey.mesh.position.y = activeKey.baseY;
    activeKey.mesh.material.emissive.setHex(0x000000);
    activeKey.mesh.material.emissiveIntensity = 0;
    activeKey = null;
    label.sprite.visible = false;
  }

  function update(frame) {
    const note = frame.notes.piano;
    const key = note ? keysByMidi.get(note.midi) : null;
    if (key !== activeKey) {
      release();
      if (key) {
        key.mesh.position.y = key.baseY - 0.018;
        key.mesh.material.emissive.setHex(0x2ee6a8);
        key.mesh.material.emissiveIntensity = 0.9;
        activeKey = key;
        // Letra + número flotando sobre la tecla pulsada.
        label.setText(noteLabel(note.midi));
        label.sprite.position.set(key.mesh.position.x, key.baseY + 0.16, key.mesh.position.z - 0.12);
        label.sprite.visible = true;
      }
    }
  }

  return { group, update };
}
