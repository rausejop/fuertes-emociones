# ROADMAP — De visualizador a herramienta didáctica musical

Objetivo: que además de ocio sea una herramienta seria para **aprender a tocar**
cada instrumento, con el máximo realismo. Todo local y gratuito.

## Fase A — Biblioteca y preparación (EN CURSO)
- [x] Una canción = un directorio (`data/songs/<id>/`): fuente, stems, análisis, letra.
- [x] Menú **Preparación**: listar/añadir (por URL, proceso completo)/renombrar/borrar
      canciones y elegir cuáles forman el concierto (setlist con avance automático).

## Fase B — Modo práctica (didáctico, prioridad alta)
- **Bucle A–B**: marcar dos puntos de la canción y repetir el pasaje en bucle.
- **Velocidad de estudio sin cambiar el tono**: time-stretch (phase vocoder con
  SoundTouchJS o granular en AudioWorklet) — hoy el BPM editable cambia el pitch.
- **Modo espera (wait mode)**: la canción se pausa hasta que "tocas" la nota
  (entrada por teclado MIDI WebMIDI o micrófono con detección de pitch local).
- **Aislar/solo didáctico**: un clic "solo guitarra + metrónomo" para estudiar.
- **Metrónomo visual y audible** sincronizado con la rejilla de beats real.

## Fase C — Evaluación del alumno
- **Entrada de micrófono**: pitch tracking en vivo (mismo pYIN, en JS u offline)
  comparado con la partitura → puntuación de afinación y ritmo por compás.
- **Entrada MIDI** (teclados/baterías electrónicas) para piano y batería.
- **Informe de progreso** por canción y por instrumento (persistido en JSON-LD).

## Fase D — Notación y realismo
- Notación rítmica real (figuras, plicas agrupadas, silencios) con VexFlow (MIT).
- Digitaciones sugeridas (posición de mano) en el mástil del tutorial.
- Time-stretch del vídeo de dedos del tutorial al ralentizar.
- Modelos glTF de instrumentos/músicos si aparece fuente CC0 descargable.

## Fase E — Contenido
- Importar tablaturas/MIDI externos (.mid gratuito) para partituras exactas
  cuando existan, en lugar de la transcripción automática.
- Exportar la partitura a MusicXML para usarla en MuseScore (gratuito).
