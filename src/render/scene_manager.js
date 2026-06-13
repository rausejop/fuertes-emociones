// Escena 3D del escenario: banda de rock mirando al público, luces de concierto
// y cámara desde la perspectiva de la audiencia, todo pulsando al ritmo global.
// Trazabilidad: REQ-F-09 (Escenario y Cámara 3D).

import * as THREE from "three";
import { OrbitControls } from "./vendor/OrbitControls.js";
import { RoomEnvironment } from "./vendor/RoomEnvironment.js";

// Tarima de madera procedural para el suelo del escenario (fotorrealismo).
function woodTexture(base, vein, planks = 10) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 512);
  const plankH = 512 / planks;
  for (let p = 0; p < planks; p += 1) {
    const y = p * plankH;
    ctx.fillStyle = `rgba(0,0,0,${0.08 + Math.random() * 0.1})`;
    ctx.fillRect(0, y, 512, 2);
    for (let v = 0; v < 26; v += 1) {
      ctx.strokeStyle = vein;
      ctx.globalAlpha = 0.05 + Math.random() * 0.1;
      ctx.lineWidth = 1 + Math.random() * 1.6;
      ctx.beginPath();
      const vy = y + 4 + Math.random() * (plankH - 8);
      ctx.moveTo(0, vy);
      ctx.bezierCurveTo(150, vy + (Math.random() - 0.5) * 8, 360, vy + (Math.random() - 0.5) * 8, 512, vy);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// Activa proyección/recepción de sombras en todas las mallas de un grupo.
function enableShadows(object) {
  object.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

// Telón de fondo como PANTALLA DE KARAOKE: varias líneas que suben de abajo a
// arriba en BLANCO; la línea que suena se ENCIENDE de izquierda a derecha en
// AMARILLO, sincronizada con la canción, con efectos (glow + pulso al beat).
// Trazabilidad: REQ-F-02 (letras karaoke en el fondo).
function createBackdrop() {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const texture = new THREE.CanvasTexture(canvas);
  let lastKey = null;
  let bannerTitle = "FUERTES EMOCIONES"; // se actualiza por canción

  const W = canvas.width;
  const H = canvas.height;
  const LINE_H = 64; // separación entre líneas
  const BASE_Y = 330; // línea actual cerca del centro-bajo
  const WINDOW_BEFORE = 3; // líneas ya cantadas visibles (arriba)
  const WINDOW_AFTER = 3; // líneas próximas visibles (abajo)

  function draw(lyrics, currentIndex, progress, beatPulse = 0) {
    const lines = lyrics ?? [];
    const idx = currentIndex ?? -1;
    const prog = Math.max(0, Math.min(1, progress ?? 0));
    // Cuantiza para un scroll suave sin resubir la textura en cada frame.
    const key = `${bannerTitle}|${idx}|${Math.round(prog * 60)}|${Math.round(beatPulse * 6)}`;
    if (key === lastKey) return;
    lastKey = key;

    const ctx = canvas.getContext("2d");
    const gradient = ctx.createLinearGradient(0, 0, 0, H);
    gradient.addColorStop(0, "#0b0d14");
    gradient.addColorStop(0.6, "#181230");
    gradient.addColorStop(1, "#2a1140");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, W, H);

    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(126, 232, 250, 0.85)";
    ctx.font = "bold 50px 'Segoe UI', sans-serif";
    ctx.fillText(bannerTitle, W / 2, 86);

    // Las líneas SUBEN: a medida que avanza `prog`, todo el bloque se desplaza
    // hacia arriba una fracción de línea (movimiento continuo de abajo a arriba).
    const scroll = prog * LINE_H;
    for (let off = -WINDOW_AFTER; off <= WINDOW_BEFORE; off += 1) {
      const i = idx + off;
      if (i < 0 || i >= lines.length || !lines[i]?.text) continue;
      const text = lines[i].text;
      const y = BASE_Y - off * LINE_H - scroll;
      if (y < 130 || y > H + 40) continue;
      const dist = Math.abs(off + prog); // distancia visual a la línea activa
      const isCurrent = off === 0;
      const fade = Math.max(0.12, 1 - dist * 0.32);
      const size = isCurrent ? 52 : Math.max(28, 44 - dist * 5);
      ctx.font = `${isCurrent ? "bold " : ""}${Math.round(size)}px 'Segoe UI', sans-serif`;

      if (isCurrent) {
        // Base blanca con glow; pulso de tamaño con el beat.
        ctx.save();
        ctx.shadowColor = "rgba(255, 235, 120, 0.9)";
        ctx.shadowBlur = 24 + beatPulse * 22;
        ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
        ctx.fillText(text, W / 2, y);
        ctx.restore();
        // Relleno AMARILLO de izquierda a derecha según el progreso.
        const tw = ctx.measureText(text).width;
        ctx.save();
        ctx.beginPath();
        ctx.rect(W / 2 - tw / 2, y - 46, tw * prog, 64);
        ctx.clip();
        ctx.shadowColor = "rgba(255, 210, 40, 0.95)";
        ctx.shadowBlur = 18;
        ctx.fillStyle = "#ffd21f";
        ctx.fillText(text, W / 2, y);
        ctx.restore();
      } else {
        ctx.fillStyle = `rgba(236, 236, 236, ${fade})`;
        ctx.fillText(text, W / 2, y);
      }
    }
    ctx.textAlign = "left";
    texture.needsUpdate = true;
  }

  function setTitle(title) {
    bannerTitle = (title || "").toUpperCase();
    lastKey = null; // fuerza redibujado
  }

  draw([], -1, 0, 0);
  return { texture, draw, setTitle };
}

// Posturas base (hombro/codo) por rol, para que cada músico sostenga su
// instrumento de forma creíble.
const POSES = {
  sing: { shoulderL: [-0.9, 0, 0.35], elbowL: [-1.1], shoulderR: [-1.9, 0, -0.25], elbowR: [-0.9] },
  // Guitarra (diestro): brazo IZQ extendido al mástil (arriba-izda, codo
  // medio), brazo DCHO cruzado sobre las cuerdas (codo muy doblado).
  guitar: { shoulderL: [-1.15, 0.2, 0.72], elbowL: [-0.85], shoulderR: [-1.0, -0.15, -0.5], elbowR: [-1.55] },
  bass: { shoulderL: [-1.15, -0.2, 0.72], elbowL: [-0.85], shoulderR: [-1.0, 0.15, -0.5], elbowR: [-1.55] },
  drums: { shoulderL: [-1.15, 0, 0.25], elbowL: [-0.65], shoulderR: [-1.15, 0, -0.25], elbowR: [-0.65] },
  keys: { shoulderL: [-0.85, 0, 0.2], elbowL: [-0.55], shoulderR: [-0.85, 0, -0.2], elbowR: [-0.55] },
  winds: { shoulderL: [-1.35, 0, 0.3], elbowL: [-1.5], shoulderR: [-1.35, 0, -0.3], elbowR: [-1.5] },
};

// Músico realista estilizado: cabeza con pelo, brazos articulados con codos,
// chaqueta de los 80, camisa, pantalón y zapatos.
// Trazabilidad: REQ-F-09 (banda en escena).
// Cilindro orientado que CONECTA dos puntos (para patas/soportes que tocan suelo).
function strut(from, to, radius, material) {
  const dir = new THREE.Vector3().subVectors(to, from);
  const len = dir.length();
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 10), material);
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  return mesh;
}

// Taburete (drum throne): asiento redondo, poste central y patas que CONECTAN
// desde el cubo bajo el asiento HASTA el suelo (no palos sueltos en el suelo).
function createStool() {
  const group = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x3a3d45, metalness: 0.85, roughness: 0.32 });
  const seat = new THREE.Mesh(
    new THREE.CylinderGeometry(0.2, 0.2, 0.06, 20),
    new THREE.MeshStandardMaterial({ color: 0x1a1a1f, roughness: 0.6 }),
  );
  seat.position.y = 0.6;
  group.add(seat);
  // Poste central desde el asiento hasta el cubo de las patas.
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.42, 12), metal);
  post.position.y = 0.36;
  group.add(post);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 12), metal);
  hub.position.y = 0.17;
  group.add(hub);
  // Tres patas en trípode: del cubo (y≈0.17) al suelo (y=0), abiertas en radio.
  for (let i = 0; i < 3; i += 1) {
    const angle = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const top = new THREE.Vector3(Math.cos(angle) * 0.04, 0.17, Math.sin(angle) * 0.04);
    const foot = new THREE.Vector3(Math.cos(angle) * 0.26, 0.0, Math.sin(angle) * 0.26);
    group.add(strut(top, foot, 0.013, metal));
    // Regatón en el extremo que apoya en el suelo.
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 8), metal);
    cap.position.copy(foot);
    group.add(cap);
  }
  return group;
}

function createMusician({ jacket, hair = 0x241a12, skin = 0xd9b38c, pose = "guitar", sticks = false, seated = false }) {
  const group = new THREE.Group();
  const jacketMaterial = new THREE.MeshStandardMaterial({ color: jacket, roughness: 0.65 });
  const trouserMaterial = new THREE.MeshStandardMaterial({ color: 0x1c1e26, roughness: 0.7 });
  const skinMaterial = new THREE.MeshStandardMaterial({ color: skin, roughness: 0.62 });
  const hairMaterial = new THREE.MeshStandardMaterial({ color: hair, roughness: 0.85 });
  // Sentado (batería): los glúteos se apoyan ENCIMA del asiento (y≈0.6) y los
  // muslos descansan sobre él hacia delante; las espinillas caen por delante del
  // taburete hasta el suelo. El cuerpo baja solo lo justo para sentarse.
  const dy = seated ? -0.08 : 0;

  if (seated) {
    for (const side of [-1, 1]) {
      // Muslo horizontal apoyado SOBRE el asiento (su base toca y≈0.6).
      const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.3, 4, 10), trouserMaterial);
      thigh.rotation.x = Math.PI / 2;
      thigh.position.set(side * 0.095, 0.66, 0.14);
      // Espinilla cayendo por delante del taburete hasta el suelo.
      const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.34, 4, 10), trouserMaterial);
      shin.position.set(side * 0.095, 0.33, 0.32);
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.055, 0.24), trouserMaterial);
      shoe.position.set(side * 0.095, 0.028, 0.44);
      group.add(thigh, shin, shoe);
    }
  } else {
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.62, 4, 10), trouserMaterial);
      leg.position.set(side * 0.095, 0.42, 0);
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.055, 0.24), trouserMaterial);
      shoe.position.set(side * 0.095, 0.028, 0.05);
      group.add(leg, shoe);
    }
  }
  const hips = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.2), trouserMaterial);
  hips.position.y = 0.82 + dy;
  group.add(hips);

  // Torso: chaqueta con hombros, camisa blanca al frente.
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.155, 0.34, 4, 12), jacketMaterial);
  torso.scale.set(1.25, 1, 0.78);
  torso.position.y = 1.12 + dy;
  const shirt = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 0.3, 0.02),
    new THREE.MeshStandardMaterial({ color: 0xeceae4, roughness: 0.55 }),
  );
  shirt.position.set(0, 1.16 + dy, 0.125);
  group.add(torso, shirt);

  // Cuello de camisa, cabeza con pelo ochentero y rostro completo.
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.09, 12), skinMaterial);
  neck.position.y = 1.38 + dy;
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.085, 0.045, 12, 1, true),
    new THREE.MeshStandardMaterial({ color: 0xeceae4, roughness: 0.55, side: THREE.DoubleSide }),
  );
  collar.position.y = 1.4 + dy;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 24, 24), skinMaterial);
  head.scale.set(0.92, 1.08, 0.96);
  head.position.y = 1.51 + dy;
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.122, 24, 24), hairMaterial);
  hairCap.scale.set(0.95, 0.86, 1.0);
  hairCap.position.set(0, 1.572 + dy, -0.024);
  const fringe = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 12), hairMaterial);
  fringe.scale.set(1.55, 0.5, 0.7);
  fringe.position.set(0, 1.598 + dy, 0.072);
  group.add(neck, collar, head, hairCap, fringe);

  // Rostro: ojos con pupila, cejas, nariz, boca y orejas.
  const eyeWhite = new THREE.MeshStandardMaterial({ color: 0xf2efe9, roughness: 0.25 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x241d18, roughness: 0.3 });
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0165, 12, 12), eyeWhite);
    eye.position.set(side * 0.041, 1.535 + dy, 0.095);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 10), dark);
    pupil.position.set(side * 0.041, 1.535 + dy, 0.109);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.008, 0.012), hairMaterial);
    brow.rotation.z = side * -0.12;
    brow.position.set(side * 0.042, 1.566 + dy, 0.099);
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 10), skinMaterial);
    ear.scale.set(0.55, 1, 0.8);
    ear.position.set(side * 0.105, 1.515 + dy, 0.005);
    group.add(eye, pupil, brow, ear);
  }
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.05, 10), skinMaterial);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 1.505 + dy, 0.115);
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.008, 0.01),
    new THREE.MeshStandardMaterial({ color: 0x9c5a4a, roughness: 0.6 }));
  mouth.position.set(0, 1.466 + dy, 0.102);
  group.add(nose, mouth);

  // Cinturón.
  const belt = new THREE.Mesh(
    new THREE.BoxGeometry(0.33, 0.045, 0.21),
    new THREE.MeshStandardMaterial({ color: 0x241a12, roughness: 0.4 }),
  );
  belt.position.y = 0.91 + dy;
  group.add(belt);

  // Brazos articulados: hombro -> brazo -> codo -> antebrazo -> mano.
  const poseSpec = POSES[pose] ?? POSES.guitar;
  function buildArm(side) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.235, 1.295 + dy, 0);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.2, 4, 10), jacketMaterial);
    upper.position.y = -0.13;
    shoulder.add(upper);
    const elbow = new THREE.Group();
    elbow.position.y = -0.26;
    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.038, 0.18, 4, 10), jacketMaterial);
    forearm.position.y = -0.11;
    // Mano (palma) + 4 dedos articulados, para verlos deslizarse/pulsar en el
    // mástil. Solo la banda (createMusician), no el público.
    const hand = new THREE.Group();
    hand.position.y = -0.23;
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 12), skinMaterial);
    palm.scale.set(1, 0.7, 1.1);
    hand.add(palm);
    const fingers = [];
    for (let f = 0; f < 4; f += 1) {
      const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.008, 0.03, 2, 6), skinMaterial);
      finger.geometry.translate(0, -0.025, 0); // pivota desde el nudillo
      finger.position.set((f - 1.5) * 0.016, -0.03, 0.03);
      finger.rotation.x = -0.35;
      hand.add(finger);
      fingers.push(finger);
    }
    elbow.add(forearm, hand);
    if (sticks) {
      const stick = new THREE.Mesh(
        new THREE.CylinderGeometry(0.008, 0.01, 0.4, 8),
        new THREE.MeshStandardMaterial({ color: 0xc9a063, roughness: 0.5 }),
      );
      stick.rotation.x = -1.25;
      stick.position.set(0, -0.24, 0.16);
      elbow.add(stick);
    }
    shoulder.add(elbow);
    const sKey = side < 0 ? "shoulderL" : "shoulderR";
    const eKey = side < 0 ? "elbowL" : "elbowR";
    shoulder.rotation.set(poseSpec[sKey][0], poseSpec[sKey][1] ?? 0, poseSpec[sKey][2] ?? 0);
    elbow.rotation.x = poseSpec[eKey][0];
    shoulder.userData = {
      base: { x: shoulder.rotation.x, z: shoulder.rotation.z },
      elbowBase: elbow.rotation.x,
      elbow,
      hand,
      fingers,
    };
    return shoulder;
  }
  const shoulderL = buildArm(-1);
  const shoulderR = buildArm(1);
  group.add(shoulderL, shoulderR);

  return { group, torso, head, mouth, shoulderL, shoulderR, baseY: 0 };
}

// Amplificadores de backline (Vox AC30, Fender Twin Reverb, pantalla de bajo).
// Trazabilidad: REQ-F-09 (ambientación realista del escenario).
function createAmp({ width, height, depth, body, grille, topStrip }) {
  const group = new THREE.Group();
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, depth),
    new THREE.MeshStandardMaterial({ color: body, roughness: 0.7 }),
  );
  box.position.y = height / 2;
  group.add(box);
  const front = new THREE.Mesh(
    new THREE.PlaneGeometry(width * 0.86, height * (topStrip ? 0.66 : 0.82)),
    new THREE.MeshStandardMaterial({ color: grille, roughness: 0.9 }),
  );
  front.position.set(0, height * (topStrip ? 0.4 : 0.46), depth / 2 + 0.002);
  group.add(front);
  if (topStrip) {
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(width * 0.86, height * 0.14),
      new THREE.MeshStandardMaterial({ color: topStrip, metalness: 0.6, roughness: 0.4 }),
    );
    strip.position.set(0, height * 0.84, depth / 2 + 0.002);
    group.add(strip);
  }
  const handle = new THREE.Mesh(
    new THREE.BoxGeometry(width * 0.3, 0.03, 0.05),
    new THREE.MeshStandardMaterial({ color: 0x14130f, roughness: 0.6 }),
  );
  handle.position.y = height + 0.02;
  group.add(handle);
  return group;
}

// Público de concierto: multitud frente al escenario que baila al ritmo, con
// brazos en alto; visible al girar la cámara hacia donde miran los artistas.
// Trazabilidad: REQ-F-09 (escenario realista de concierto).
// Demografía plausible del público según la época del concierto (estadísticas
// aproximadas de asistencia): los ídolos pop de principios de los 60 atraían
// un público mayoritariamente femenino y muy joven (adolescente); el rock de
// los 80 era más equilibrado y algo mayor (finales de la adolescencia–20s).
// Trazabilidad: REQ-F-09 (escenario realista por canción).
function eraDemographics(year) {
  if (!year || year < 1965) return { femaleRatio: 0.64, youngRatio: 0.72 };
  if (year < 1975) return { femaleRatio: 0.52, youngRatio: 0.55 };
  if (year < 1990) return { femaleRatio: 0.46, youngRatio: 0.5 };
  return { femaleRatio: 0.5, youngRatio: 0.45 };
}

function createAudience(count = 70, demographics = { femaleRatio: 0.5, youngRatio: 0.5 }) {
  const group = new THREE.Group();
  const figures = [];
  // Materiales y geometrías compartidos: una multitud son muchos draw calls,
  // pero no debe ser muchos shaders (rendimiento REQ-NF-03).
  const palette = [0x2c3140, 0x4a2530, 0x24343c, 0x3a3026, 0x5a4a6a, 0x2a3328, 0x6b3030, 0x3c3c44];
  // Paleta más cálida/vistosa para las chicas (diferenciación visual del público).
  const femalePalette = [0x8a3a5a, 0xc05a7a, 0x6a4a8a, 0xb04a64, 0x9a5a3a, 0x7a3a6a];
  const skinTones = [0xd9b38c, 0xc89a74, 0xb07a52, 0xe8c8a4];
  const clothesMaterials = palette.map(
    (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.85 }),
  );
  const femaleMaterials = femalePalette.map(
    (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.8 }),
  );
  const skinMaterials = skinTones.map(
    (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.7 }),
  );
  // Misma anatomía que los músicos (piernas, torso, cabeza con pelo, brazos),
  // con geometrías y materiales compartidos para mantener los 60 FPS.
  const hairMaterials = [0x241a12, 0x3a2c1c, 0x14100c, 0x5a4630].map(
    (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.85 }),
  );
  const legGeometry = new THREE.CapsuleGeometry(0.052, 0.5, 3, 8);
  const torsoGeometry = new THREE.CapsuleGeometry(0.13, 0.3, 3, 10);
  const headGeometry = new THREE.SphereGeometry(0.095, 12, 12);
  const hairGeometry = new THREE.SphereGeometry(0.1, 12, 12);
  const longHairGeometry = new THREE.CapsuleGeometry(0.085, 0.18, 3, 10); // melena (chicas)
  const armGeometry = new THREE.CapsuleGeometry(0.032, 0.34, 3, 6);
  armGeometry.translate(0, 0.17, 0);

  for (let i = 0; i < count; i += 1) {
    const person = new THREE.Group();
    const female = Math.random() < demographics.femaleRatio;
    const young = Math.random() < demographics.youngRatio;
    const clothes = female
      ? femaleMaterials[i % femaleMaterials.length]
      : clothesMaterials[i % clothesMaterials.length];
    const trousers = clothesMaterials[(i + 3) % clothesMaterials.length];
    const skin = skinMaterials[i % skinMaterials.length];
    const hair = hairMaterials[i % hairMaterials.length];

    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(legGeometry, trousers);
      leg.position.set(side * 0.075, 0.34, 0);
      person.add(leg);
    }
    const body = new THREE.Mesh(torsoGeometry, clothes);
    body.scale.set(1.2, 1, 0.8);
    body.position.y = 0.88;
    const head = new THREE.Mesh(headGeometry, skin);
    head.position.y = 1.22;
    const hairCap = new THREE.Mesh(hairGeometry, hair);
    hairCap.scale.set(0.96, 0.82, 1.0);
    hairCap.position.set(0, 1.27, -0.018);
    person.add(body, head, hairCap);
    if (female) {
      const mane = new THREE.Mesh(longHairGeometry, hair); // melena por la espalda
      mane.position.set(0, 1.12, -0.06);
      person.add(mane);
    }

    const arms = [];
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(armGeometry, clothes);
      arm.position.set(side * 0.18, 1.0, 0);
      arm.rotation.z = side * -0.5; // brazos en alto
      person.add(arm);
      arms.push(arm);
    }

    // El público rodea la tarima: ~50% al frente y ~25% a cada lado, en varias
    // filas, mirando cada uno al centro del escenario (no solo de frente).
    const jitter = () => (Math.random() - 0.5) * 0.6;
    const mod = i % 4;
    let px;
    let pz;
    if (mod === 1 || mod === 3) {
      // Laterales (izquierda / derecha), filas que se alejan en X.
      const k = Math.floor(i / 4);
      const sideRow = Math.floor(k / 10);
      const sideCol = k % 10;
      px = (6.8 + sideRow * 1.2) * (mod === 1 ? -1 : 1) + jitter();
      pz = -3.6 + sideCol * 1.05 + jitter();
    } else {
      // Frente, rejilla ancha que se aleja en Z.
      const k = Math.floor(i / 2);
      const frontRow = Math.floor(k / 16);
      const frontCol = k % 16;
      px = -7.5 + frontCol * 1.0 + jitter();
      pz = 3.4 + frontRow * 1.2 + jitter();
    }
    person.position.set(px, -0.41, pz);
    // Orientar hacia el centro del escenario (≈ 0, -1 en X,Z).
    person.rotation.y = Math.atan2(0 - px, -1 - pz) + (Math.random() - 0.5) * 0.25;
    // Edad: los más jóvenes (adolescentes) son más bajos que los adultos.
    const scale = young ? 0.7 + Math.random() * 0.12 : 0.9 + Math.random() * 0.2;
    person.scale.set(scale, scale, scale);
    group.add(person);
    figures.push({ person, arms, phase: Math.random() * Math.PI * 2, speed: 1.6 + Math.random() });
  }
  return { group, figures };
}

// Pie de micrófono para la voz principal.
function createMicStand() {
  const group = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x3a3d45, metalness: 0.8, roughness: 0.35 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 1.45, 10), metal);
  pole.position.y = 0.725;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.03, 16), metal);
  base.position.y = 0.015;
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.5, 8), metal);
  boom.rotation.z = 1.05;
  boom.position.set(-0.2, 1.52, 0);
  const mic = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.026, 0.07, 4, 10),
    new THREE.MeshStandardMaterial({ color: 0x16171c, metalness: 0.5, roughness: 0.4 }),
  );
  mic.rotation.z = 1.05;
  mic.position.set(-0.42, 1.63, 0);
  group.add(pole, base, boom, mic);
  return group;
}

export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  // Fotorrealismo: sombras suaves + tone mapping cinematográfico ACES.
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07080d);
  scene.fog = new THREE.Fog(0x07080d, 14, 30);

  // Iluminación basada en imagen: reflejos realistas en cromados y lacas.
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.45;

  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);

  // Escenario de tarima de madera y telón de fondo.
  const stage = new THREE.Mesh(
    new THREE.BoxGeometry(11, 0.4, 7),
    new THREE.MeshStandardMaterial({
      map: woodTexture("#3a2c1e", "#1d150d", 14),
      roughness: 0.55,
      metalness: 0.05,
    }),
  );
  stage.position.set(0, -0.2, -1);
  stage.receiveShadow = true;
  scene.add(stage);

  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(16, 48),
    new THREE.MeshStandardMaterial({ color: 0x0c0d12, roughness: 0.9 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.41;
  floor.receiveShadow = true;
  scene.add(floor);

  const karaoke = createBackdrop();
  const backdrop = new THREE.Mesh(
    new THREE.PlaneGeometry(12, 6),
    new THREE.MeshBasicMaterial({ map: karaoke.texture }),
  );
  backdrop.position.set(0, 2.6, -4.4);
  scene.add(backdrop);

  // Controles de cámara con ratón: orbitar (arrastrar), zoom (rueda) y
  // panorámica (botón derecho), limitados para no atravesar el suelo.
  // Trazabilidad: REQ-F-09 (control de cámara del escenario).
  camera.position.set(0, 2.8, 8.6);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1.2, -1);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 3;
  controls.maxDistance = 18;
  controls.maxPolarAngle = Math.PI / 2 - 0.04;
  controls.update();

  // Iluminación de concierto.
  const hemisphere = new THREE.HemisphereLight(0x404060, 0x101018, 0.7);
  scene.add(hemisphere);
  const spots = [];
  const spotConfigs = [
    { color: 0xff3d81, x: -4 },
    { color: 0x7ee8fa, x: 0 },
    { color: 0xffb347, x: 4 },
  ];
  for (const { color, x } of spotConfigs) {
    const spot = new THREE.SpotLight(color, 320, 26, Math.PI / 7, 0.45, 1.6);
    spot.position.set(x, 6.4, 1.5);
    spot.target.position.set(x * 0.4, 0.8, -1);
    if (x === 0) {
      // Solo el foco central proyecta sombra (equilibrio calidad/coste).
      spot.castShadow = true;
      spot.shadow.mapSize.set(1024, 1024);
      spot.shadow.bias = -0.0004;
    }
    scene.add(spot, spot.target);
    spots.push(spot);
  }

  // Los Secretos (1982): Enrique (voz + Rickenbacker 360/12), Álvaro
  // (Telecaster, lead), Pedro (Precision Bass), batería y sesión.
  // Trazabilidad: REQ-F-09.
  // Banda data-driven: cada canción define su formación (setBand). El kit y los
  // instrumentos se colocan relativos a la posición de su músico.
  const JACKETS = [0x2c3140, 0x4a2530, 0x24343c, 0x3a3026, 0x2a3328, 0x453a24, 0x55404a];
  const HAIRS = [0x1d1510, 0x241a12, 0x2c2118, 0x3a2c1c];
  const MODEL_KIND = {
    acoustic: "guitar",
    telecaster: "guitar",
    spanish: "guitar",
    rickenbacker: "guitar",
    bass: "bass",
    drums: "drums",
    piano: "piano",
    winds: "winds",
    violin: "strings",
    cello: "strings",
  };
  // Sujeción local del instrumento respecto al músico (offset XYZ + rotación).
  const HOLD = {
    guitar: { off: [0.06, 0.92, 0.42], rot: [1.5, 0, 0.55] },
    bass: { off: [-0.06, 0.9, 0.42], rot: [1.5, 0, -0.55] },
    drums: { off: [0, 0, 0.7], rot: [0, 0, 0] },
    piano: { off: [0, 0.82, 0.6], rot: [0, 0, 0] },
    winds: { off: [0, 0, 0.6], rot: [0, 0, 0] },
    // Violín apoyado bajo el mentón: en alto, junto al hombro izquierdo,
    // horizontal apuntando al frente-izquierda.
    strings: { off: [-0.22, 1.32, 0.28], rot: [1.45, 0.5, 0.2] },
  };
  // Sujeción específica por modelo (sobrescribe la de su kind): el chelo se
  // toca de pie, vertical y por delante del músico.
  const HOLD_MODEL = {
    cello: { off: [0, 0.55, 0.42], rot: [0.18, 0, 0] },
  };

  let bandGroup = new THREE.Group();
  scene.add(bandGroup);
  let bandMembers = []; // { musician, kind, track }

  // Reconstruye la banda a partir del roster de la canción. `factories` mapea
  // modelo de instrumento → función de creación. Devuelve los controladores 3D.
  // Trazabilidad: REQ-F-09 (formación real por canción).
  function setBand(members, factories, bandName = "") {
    scene.remove(bandGroup);
    bandGroup = new THREE.Group();
    bandMembers = [];
    const controllers = [];
    members.forEach((m, i) => {
      const kind = m.kind ?? MODEL_KIND[m.model] ?? "vocals";
      // Sin instrumento (p. ej. cantante o coros) → baila, no pose de guitarra.
      const dancing = !m.model;
      const seated = kind === "drums";
      const musician = createMusician({
        pose: m.pose ?? (kind === "vocals" || dancing ? "sing" : "guitar"),
        jacket: m.jacket ?? JACKETS[i % JACKETS.length],
        hair: m.hair ?? HAIRS[i % HAIRS.length],
        sticks: kind === "drums",
        seated,
      });
      const [mx, mz] = m.pos ?? [0, 0];
      musician.group.position.set(mx, 0, mz);
      if (seated) {
        const stool = createStool();
        stool.position.set(0, 0, 0.05);
        musician.group.add(stool);
      }
      enableShadows(musician.group);
      bandGroup.add(musician.group);
      bandMembers.push({ musician, kind, track: m.track, fret: 0, dancing });

      if (m.model && factories[m.model]) {
        // La factory recibe el track del músico para reaccionar a su stem
        // (las factories sin parámetros lo ignoran sin problema).
        const controller = factories[m.model](m.track, bandName);
        const hold = HOLD_MODEL[m.model] ?? HOLD[MODEL_KIND[m.model]] ?? HOLD.guitar;
        // El instrumento CUELGA del músico (hijo de su grupo, offset relativo):
        // así se mueve con él (balanceo, bob) y no aparece separado.
        controller.group.position.set(hold.off[0], hold.off[1], hold.off[2]);
        controller.group.rotation.set(hold.rot[0], hold.rot[1], hold.rot[2]);
        enableShadows(controller.group);
        musician.group.add(controller.group);
        bandMembers[bandMembers.length - 1].instrument = controller;
        controllers.push(controller);
      }
    });
    // El pie de micro acompaña al vocalista.
    const singer = members.find((m) => (m.kind ?? MODEL_KIND[m.model] ?? "vocals") === "vocals");
    if (singer && singer.pos) micStand.position.set(singer.pos[0] + 0.32, 0, singer.pos[1] + 0.28);
    scene.add(bandGroup);
    return controllers;
  }

  // Backline real: Vox AC30 (Enrique), Fender Twin Reverb (Álvaro), pantalla de bajo.
  const ac30 = createAmp({ width: 0.85, height: 0.6, depth: 0.3, body: 0x241c14, grille: 0x9a7c50, topStrip: 0xc9a35a });
  ac30.position.set(1.1, 0, -3.6);
  const twin = createAmp({ width: 0.95, height: 0.55, depth: 0.3, body: 0x121316, grille: 0xb9bdc4, topStrip: 0x16171c });
  twin.position.set(3.2, 0, -3.5);
  twin.rotation.y = -0.15;
  const bassCab = createAmp({ width: 0.7, height: 1.0, depth: 0.35, body: 0x16171c, grille: 0x3c3f48 });
  bassCab.position.set(-3.2, 0, -3.5);
  bassCab.rotation.y = 0.15;
  enableShadows(ac30);
  enableShadows(twin);
  enableShadows(bassCab);
  scene.add(ac30, twin, bassCab);

  const micStand = createMicStand();
  micStand.position.set(0.32, 0, 1.18);
  enableShadows(micStand);
  scene.add(micStand);

  // Público bailando frente al escenario, con luces de sala que lo barren.
  // El aforo es configurable desde Ajustes (nodo fe:config/audience); la
  // demografía (chicas/chicos y edad) se deriva de la época de la canción.
  let audienceCount = 70;
  let audienceDemographics = { femaleRatio: 0.5, youngRatio: 0.5 };
  let audience = createAudience(audienceCount, audienceDemographics);
  scene.add(audience.group);

  function rebuildAudience() {
    scene.remove(audience.group);
    audience = createAudience(audienceCount, audienceDemographics);
    scene.add(audience.group);
  }
  function setAudienceCount(count) {
    audienceCount = count;
    rebuildAudience();
  }
  // Ajusta la demografía del público a la época (año de estreno de la canción).
  function setAudienceEra(year) {
    audienceDemographics = eraDemographics(year);
    rebuildAudience();
  }
  const crowdSpots = [];
  for (const { color, x } of [{ color: 0xff3d81, x: -3 }, { color: 0x7ee8fa, x: 3 }]) {
    const beam = new THREE.SpotLight(color, 180, 24, Math.PI / 6, 0.6, 1.4);
    beam.position.set(x, 5.4, -2.2);
    beam.target.position.set(x, 0.8, 6);
    scene.add(beam, beam.target);
    crowdSpots.push(beam);
  }


  // Conmutación de tema: cambia entorno, niebla e iluminación de la escena.
  // Trazabilidad: REQ-F-10 (Tema Oscuro/Claro sobre los mapas de entorno 3D).
  const THEMES = {
    dark: { background: 0x07080d, fogColor: 0x07080d, hemisphere: 0.7, sky: 0x404060 },
    light: { background: 0xdfe3ea, fogColor: 0xcfd6e0, hemisphere: 2.2, sky: 0xf0f4ff },
  };

  function setTheme(mode) {
    const theme = THEMES[mode] ?? THEMES.dark;
    scene.background.setHex(theme.background);
    scene.fog.color.setHex(theme.fogColor);
    hemisphere.intensity = theme.hemisphere;
    hemisphere.color.setHex(theme.sky);
  }

  function resize() {
    const width = canvas.clientWidth || window.innerWidth;
    const height = canvas.clientHeight || window.innerHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  window.addEventListener("resize", resize);
  resize();

  // La cámara la gobierna el usuario (OrbitControls); la escena pulsa al ritmo.
  function update(frame) {
    controls.update();

    spots.forEach((spot, index) => {
      spot.target.position.x = Math.sin(frame.t * 0.9 + index * 2.1) * 2.6;
      spot.intensity = 260 + frame.beatPulse * 220;
    });
    crowdSpots.forEach((beam, index) => {
      beam.target.position.x = beam.position.x + Math.sin(frame.t * 0.7 + index * 2.6) * 3.5;
      beam.intensity = 140 + frame.beatPulse * 160;
    });

    // Público: salta y agita los brazos según el pulso y la energía global.
    const crowdEnergy = 0.3 + (frame.envelopes.drums ?? 0) * 0.7;
    for (const { person, arms, phase, speed } of audience.figures) {
      const jump = Math.abs(Math.sin(frame.t * speed * 2 + phase));
      person.position.y = -0.41 + jump * 0.14 * crowdEnergy * (0.4 + frame.beatPulse);
      const wave = Math.sin(frame.t * speed * 2.4 + phase);
      arms[0].rotation.z = 0.5 + wave * 0.35 * crowdEnergy;
      arms[1].rotation.z = -0.5 - wave * 0.35 * crowdEnergy;
    }

    // Animación sincronizada con el instrumento real: el batería golpea en
    // cada onset, el guitarrista/bajista pulsa al iniciar cada nota, el
    // vocalista se acerca al micro al cantar, etc.
    // Animación sincronizada con la NOTA real: la mano del mástil se desliza por
    // el diapasón según la altura de la nota, los dedos pulsan en cada ataque y
    // la mano de la púa/arco rasguea. Todo a partir del análisis (notas, onsets).
    for (const member of bandMembers) {
      const { musician, kind, track } = member;
      const energy = frame.envelopes[track] ?? 0;
      const pulse = frame.notePulses?.[track] ?? 0;
      const note = frame.notes?.[track];
      musician.group.position.y = frame.beatPulse * 0.05 * (0.4 + energy);
      musician.torso.rotation.y = Math.sin(frame.t * 1.7 + kind.length) * 0.05 * energy;
      const baseL = musician.shoulderL.userData.base;
      const baseR = musician.shoulderR.userData.base;
      const dataL = musician.shoulderL.userData;
      const dataR = musician.shoulderR.userData;
      // Posición de la nota en el mástil (0 grave → 1 agudo), suavizada para que
      // la mano SE DESLICE en vez de saltar.
      const target = note ? Math.max(0, Math.min(1, (note.midi - 43) / 29)) : member.fret * 0.9;
      member.fret += (target - member.fret) * 0.22;
      const fret = member.fret;
      const press = (amount) => {
        for (const finger of dataL.fingers) finger.rotation.x = -0.35 - amount;
      };
      // Sin instrumento (cantante/coros): BAILA al son de la música en vez de
      // fingir que toca. Balanceo de caderas, rebote al beat y brazos alzados;
      // si además es voz, abre la boca con la energía vocal.
      if (member.dancing) {
        const phase = frame.t * 2.4 + kind.length * 1.3;
        const sway = Math.sin(phase) * (0.18 + frame.beatPulse * 0.22);
        const voc = frame.envelopes.vocals ?? energy;
        musician.group.rotation.z = sway * 0.1;
        musician.group.position.y = Math.abs(Math.sin(frame.t * 3.2)) * 0.07 * (0.4 + voc) + frame.beatPulse * 0.04;
        musician.torso.rotation.y = sway * 0.45;
        musician.torso.rotation.z = -sway * 0.12;
        musician.shoulderL.rotation.x = baseL.x - 0.7 - frame.beatPulse * 0.6;
        musician.shoulderR.rotation.x = baseR.x - 0.7 - frame.beatPulse * 0.6;
        musician.shoulderL.rotation.z = baseL.z + 0.5 + sway;
        musician.shoulderR.rotation.z = baseR.z - 0.5 + sway;
        musician.head.rotation.z = sway * 0.25;
        if (musician.mouth && kind === "vocals") musician.mouth.scale.y = 1 + voc * 3.5;
        continue;
      }
      switch (kind) {
        case "drums": {
          const leftHits = (frame.drumIndex ?? 0) % 2 === 0;
          musician.shoulderL.rotation.x = baseL.x - frame.drumPulse * (leftHits ? 0.85 : 0.2);
          musician.shoulderR.rotation.x = baseR.x - frame.drumPulse * (leftHits ? 0.2 : 0.85);
          musician.head.rotation.x = frame.drumPulse * 0.14;
          break;
        }
        case "guitar":
        case "bass": {
          // Mano del mástil (izq.): se desliza por el diapasón con la altura.
          musician.shoulderL.rotation.x = baseL.x - 0.12 - fret * 0.5;
          musician.shoulderL.rotation.z = baseL.z + fret * 0.22;
          dataL.elbow.rotation.x = dataL.elbowBase - fret * 0.45;
          press(pulse * 0.7 + (note ? 0.2 : 0)); // los dedos pisan al sonar
          // Mano de la púa (der.): rasguea al iniciar cada nota.
          musician.shoulderR.rotation.x = baseR.x - pulse * 0.6 + Math.sin(frame.t * 3) * 0.03 * energy;
          dataR.elbow.rotation.x = dataR.elbowBase - pulse * 0.3;
          musician.head.rotation.x = -pulse * 0.06;
          break;
        }
        case "piano": {
          musician.shoulderL.rotation.x = baseL.x - pulse * 0.32;
          musician.shoulderR.rotation.x = baseR.x - pulse * 0.22;
          press(pulse * 0.8);
          musician.head.rotation.x = -0.12 - pulse * 0.06;
          break;
        }
        case "vocals": {
          // Se inclina al micro al cantar y abre la boca con la energía vocal.
          musician.head.rotation.x = -0.05 - energy * 0.2;
          musician.torso.rotation.x = energy * 0.07;
          musician.shoulderR.rotation.x = baseR.x - energy * 0.18;
          musician.shoulderL.rotation.x = baseL.x;
          if (musician.mouth) musician.mouth.scale.y = 1 + energy * 3.5;
          break;
        }
        case "winds": {
          musician.shoulderL.rotation.x = baseL.x - energy * 0.22;
          musician.shoulderR.rotation.x = baseR.x - energy * 0.22;
          press(0.3 + (note ? 0.4 : 0));
          musician.torso.rotation.z = Math.sin(frame.t * 1.2) * 0.05 * energy;
          break;
        }
        case "strings": {
          // Mano izq. en el diapasón (desliza con la nota) + arco frotando.
          musician.shoulderL.rotation.x = baseL.x - 0.6 - fret * 0.3;
          dataL.elbow.rotation.x = dataL.elbowBase - fret * 0.3;
          press(0.4 + (note ? 0.25 : 0));
          const bowing = Math.sin(frame.t * 7) * (0.2 + energy * 0.8);
          musician.shoulderR.rotation.x = baseR.x - 0.5 - bowing * 0.4;
          musician.head.rotation.z = 0.12;
          break;
        }
        default: {
          const shake = Math.sin(frame.t * 11) * Math.min(1, energy * 1.8);
          musician.shoulderL.rotation.x = baseL.x + shake * 0.28;
          musician.shoulderR.rotation.x = baseR.x - shake * 0.28;
          break;
        }
      }
    }

    renderer.render(scene, camera);
  }

  return {
    scene,
    camera,
    renderer,
    setBand,
    update,
    resize,
    setTheme,
    setKaraoke: karaoke.draw,
    setBackdropTitle: karaoke.setTitle,
    setAudienceCount,
    setAudienceEra,
    setShadows(enabled) {
      renderer.shadowMap.enabled = enabled;
      scene.traverse((child) => {
        if (child.isMesh && child.material) child.material.needsUpdate = true;
      });
    },
  };
}
