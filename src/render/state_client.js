// Cliente del estado JSON-LD: carga del grafo, análisis y canal WebSocket.
// Trazabilidad: REQ-NF-01 (consumo de nodos JSON-LD), REQ-NF-02 (propagación en caliente).

export async function loadState() {
  const response = await fetch("/api/nodes");
  if (!response.ok) throw new Error(`estado no disponible: ${response.status}`);
  return response.json();
}

export async function loadAnalysis(songId) {
  const response = await fetch(`/api/songs/${encodeURIComponent(songId)}/analysis`);
  if (!response.ok) return null;
  return response.json();
}

export function connectStateChannel(onEvent) {
  const ws = new WebSocket(`ws://${location.host}/ws/state`);
  ws.onmessage = (event) => onEvent(JSON.parse(event.data));
  ws.onclose = () => setTimeout(() => connectStateChannel(onEvent), 2000);
  return ws;
}

function instrumentOf(node) {
  const ref = node["fe:track"];
  if (!ref || typeof ref["@id"] !== "string") return null;
  return ref["@id"].split("/").pop();
}

// Indexa el documento de análisis por tipo de nodo para consulta O(log n) en el bucle.
// Trazabilidad: REQ-F-02, REQ-F-03, REQ-F-06, REQ-F-08, REQ-F-09.
// El mapeo de canales de la canción viaja como JSON serializado en
// `fe:channelMap` (un string sobrevive a cualquier serialización del grafo).
// Devuelve el mapa {canalId: [stems]} o null si la canción no lo declara.
function parseChannels(raw) {
  if (!raw) return null;
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

// Igual que parseChannels pero genérico para cualquier mapa serializado en JSON.
function parseObject(raw) {
  return parseChannels(raw);
}

export function indexAnalysis(document) {
  const notesByTrack = new Map();
  const envelopes = new Map();
  const spectra = new Map(); // track -> { low, high, centroid, peak } en Hz
  const lyrics = [];
  const chords = []; // progresión real: { start, end, name }
  const band = [];
  let info = {};
  let key = null; // tonalidad estimada: { name, root, mode }
  let beats = [];
  let tempo = 0;
  let drumOnsets = [];
  let drumKinds = []; // clase de cada golpe: "kick" | "snare" | "hihat"

  for (const node of document?.["@graph"] ?? []) {
    switch (node["@type"]) {
      case "fe:SongInfo":
        info = {
          title: node["fe:title"],
          artist: node["fe:artist"],
          album: node["fe:album"],
          year: node["fe:year"],
          notes: node["fe:notes"],
          bannerTitle: node["fe:bannerTitle"],
          audience: node["fe:audience"],
          label: node["fe:label"],
          composer: node["fe:composer"],
          trackPosition: node["fe:trackPosition"],
          tracklist: node["fe:tracklist"] ?? [],
          meaning: node["fe:meaning"],
          history: node["fe:history"],
          anecdotes: node["fe:anecdotes"],
          sources: node["fe:sources"] ?? [],
          cover: node["fe:cover"],
          // Mapeo de canales funcionales {id: [stems]} (JSON serializado); si
          // falta, el frontend usa los stems por defecto de cada canal.
          channels: parseChannels(node["fe:channelMap"]),
          // Etiquetas localizadas por stem {stem: {es, en}} para las tablaturas.
          trackLabels: parseObject(node["fe:trackLabels"]),
        };
        break;
      case "fe:BandMember":
        band.push({
          name: node["fe:name"],
          role: node["fe:role"],
          instrument: node["fe:instrument"],
          track: node["fe:track"],
          model: node["fe:model"] || null,
          kind: node["fe:kind"] || null,
          pose: node["fe:pose"],
          pos: [node["fe:posX"] ?? 0, node["fe:posZ"] ?? 0],
          order: node["fe:order"] ?? 0,
        });
        break;
      case "fe:NoteEvent": {
        const instrument = instrumentOf(node);
        if (!instrument) break;
        if (!notesByTrack.has(instrument)) notesByTrack.set(instrument, []);
        notesByTrack.get(instrument).push({
          start: node["fe:startS"],
          end: node["fe:startS"] + node["fe:durationS"],
          midi: node["fe:midi"],
          name: node["fe:noteName"],
        });
        break;
      }
      case "fe:BeatGrid":
        tempo = node["fe:tempoBpm"];
        beats = node["fe:beatTimesS"] ?? [];
        break;
      case "fe:OnsetGrid":
        drumOnsets = node["fe:onsetTimesS"] ?? [];
        drumKinds = node["fe:onsetKinds"] ?? [];
        break;
      case "fe:Envelope":
        envelopes.set(instrumentOf(node), { fps: node["fe:fps"], values: node["fe:values"] ?? [] });
        break;
      case "fe:SpectralProfile":
        spectra.set(instrumentOf(node), {
          low: node["fe:freqLowHz"],
          high: node["fe:freqHighHz"],
          centroid: node["fe:centroidHz"],
          peak: node["fe:peakHz"],
          bands: node["fe:bandEnergies"] ?? [],
          bandEdges: node["fe:bandEdgesHz"] ?? [],
        });
        break;
      case "fe:KeyEstimate":
        key = { name: node["fe:keyName"], root: node["fe:keyRoot"], mode: node["fe:keyMode"] };
        break;
      case "fe:ChordEvent":
        chords.push({
          start: node["fe:startS"],
          end: node["fe:endS"],
          name: node["fe:chordName"],
        });
        break;
      case "fe:LyricLine":
        lyrics.push({
          start: node["fe:startS"],
          end: node["fe:endS"],
          text: node["fe:text"],
          words: node["fe:words"] ?? [],
        });
        break;
    }
  }
  for (const notes of notesByTrack.values()) notes.sort((a, b) => a.start - b.start);
  lyrics.sort((a, b) => a.start - b.start);
  chords.sort((a, b) => a.start - b.start);
  band.sort((a, b) => a.order - b.order);
  return { notesByTrack, beats, tempo, drumOnsets, drumKinds, envelopes, spectra, lyrics, chords, key, band, info };
}

// Índice del último evento con tiempo <= t (búsqueda binaria sobre lista ordenada).
export function lastIndexBefore(times, t, key = (x) => x) {
  let low = 0;
  let high = times.length - 1;
  let result = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (key(times[mid]) <= t) {
      result = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return result;
}

export function activeNoteAt(notes, t) {
  if (!notes || notes.length === 0) return null;
  const index = lastIndexBefore(notes, t, (n) => n.start);
  if (index < 0) return null;
  const note = notes[index];
  return t < note.end ? note : null;
}

export function envelopeAt(envelope, t) {
  if (!envelope || envelope.values.length === 0) return 0;
  const index = Math.min(envelope.values.length - 1, Math.max(0, Math.floor(t * envelope.fps)));
  return envelope.values[index];
}
