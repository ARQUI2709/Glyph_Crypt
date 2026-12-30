# Glyph Crypt — Plan de desarrollo

Estado: Nivel 11/11 · Última actualización: 2026-12-30

David: este plan resume cómo está el juego hoy, en la versión 0.6.0, que **todavía no está publicada**.
Los niveles 1 y 2 los redactó el equipo a partir de tus pedidos y del código; corrige lo que no te
cuadre. El plan de la fase anterior (trampas, zonas y PWA) sigue en [`PLAN.md`](../PLAN.md) como
historia, y el detalle técnico está en [`CLAUDE.md`](../CLAUDE.md), en inglés.

## 1. Misión

- **Problema:** tener un juego de reflejos y observación para partidas cortas, en el que cada recinto
  se sienta como un recorrido con principio y final, y no como cuartos sueltos.
- **Para quién:** quien quiera jugar un rato en el celular, sin registrarse ni aprender controles.
- **Dónde lo usa:** celular en vertical (también sirve en computador), desde el navegador o instalado
  como app. Una persona a la vez; después de instalarlo funciona sin conexión.
- **Cómo debe funcionar:** deslizas el dedo y el glifo avanza hasta chocar con una pared. Subes desde
  la entrada hasta el portal esquivando púas, trampas y enemigos. Las 3 estrellas y los puntos son un
  reto opcional. Al ganar se abre el recinto siguiente.
- **Fuera de alcance (por ahora):** cuentas, tabla de posiciones, monedas, poderes, modo arcade
  y sincronizar el progreso entre dispositivos.
- **Terminado cuando:**
  - los recintos se pueden ganar con las 3 estrellas (las pruebas lo comprueban en los 36 primeros);
  - todas las pruebas pasan;
  - la versión 0.6.0 está publicada y la jugaste en tu celular de principio a fin.

## 2. Diseño (flujo)

```mermaid
flowchart TD
  A[Abrir el juego] --> B[Mapa]
  B --> C{¿Recinto abierto?}
  C -- No --> B
  C -- Sí --> D[Jugar: deslizar hasta la pared]
  D --> E{¿Tocó púas, trampa o enemigo?}
  E -- Sí --> F[Pantalla de muerte con un consejo]
  F -- Reintentar --> D
  F -- Mapa --> B
  E -- No --> G{¿Llegó al portal?}
  G -- No --> D
  G -- Sí --> H[Victoria: guarda el progreso y abre el siguiente]
  H -- Siguiente o repetir --> D
  H -- Mapa --> B
```

Pantallas / estados:

- **Mapa** (`map`): sendero que sube, iluminado hasta donde vas, con una puerta por zona.
- **Jugando** (`playing`): el recinto, el nombre de la zona, las estrellas y la barra de recorrido.
- **Muerte** (`dead`): qué te mató, un consejo y cuánto te faltaba para el portal.
- **Victoria** (`win`): estrellas, puntos recogidos y paso al siguiente recinto.
- `menu` solo existe un instante, mientras arranca.

## 3. Arquitectura

- **Stack:** TypeScript + Vite, dibujo en canvas 2D, pruebas con Vitest. Sin librerías en el juego, ni
  imágenes ni fuentes externas: todo se dibuja con código.
- **Despliegue:** GitHub Pages. Al subir a `main`, GitHub Actions corre las pruebas, compila y publica.
  Se eligió porque el juego es un sitio estático: no necesita servidor ni base de datos.
- **Datos y credenciales:** el progreso vive en el `localStorage` del navegador de cada jugador. No hay
  claves ni datos personales.
- **Límites:** el progreso no pasa de un dispositivo a otro y se pierde si se borran los datos del
  navegador.

| Capa | Qué hace | Carpetas |
|---|---|---|
| Interfaz | Dibujo, mapa, pantallas, teclado y gestos, sonido | `src/render`, `src/ui`, `src/input`, `src/audio` |
| Lógica | Crea los recintos y aplica las reglas | `src/core` (sin pantalla), `src/game` |
| Datos | Guarda y lee el progreso | `src/storage` |

Otras carpetas: `tests` (pruebas), `public` (íconos), `docs` (este plan). `src/main.ts` une todo.

## 4. Esqueleto

Listo desde junio de 2026: proyecto con pnpm, control de versiones en GitHub, verificación de tipos,
pruebas y publicación automática. Para correrlo: `pnpm install` y `pnpm dev`. El prototipo original de un
solo archivo se conserva en `Tomb of the mask.html`.

## 5. Modelo de datos

| Entidad | Campo | Tipo | Notas |
|---|---|---|---|
| Progreso (`Progress`) | `chambers` | registro por número de recinto | Se guarda en `glyph-crypt:progress:v1` |
| | `lastPlayed` | número | Último recinto ganado |
| Recinto guardado (`ChamberProgress`) | `starsBest` | número, 0 a 3 | Mejor marca; nunca baja |
| | `dotsCleared` | sí/no | Alguna vez recogió todos los puntos |
| | `unlocked` | sí/no | El recinto 1 siempre está abierto |
| Recinto (`LevelData`) | `grid` | matriz de casillas | Pared, piso, punto, estrella o portal |
| | `start`, `exit`, `stars` | posiciones | Entrada, portal y 3 estrellas |
| | `sections` | lista de tramos | Filas y forma de cada tramo, en orden |
| | `spikes` | lista (`SpikeFace`) | Casilla y dirección en la que esa pared mata |
| | `hazards` | lista (`Hazard`) | Dardo, gas o sierra: ruta, período y desfase |
| | `enemies` | lista (`Enemy`) | Espectro o rastreador: ronda, ritmo y desfase |
| Partida (`Game`) | `state` | texto | `menu`, `map`, `playing`, `dead`, `win` |
| | `player`, `moving` | posición y dirección | `moving` vacío = quieto |
| | `starsGot`, `dotsLeft` | número | Marcador de la partida |
| | `hazardClock` | milisegundos | Un solo reloj para trampas y enemigos |

Los recintos no se guardan: el mismo número siempre genera el mismo recinto.

## 6. Reglas y validaciones

| Regla | Caso límite | Resultado esperado |
|---|---|---|
| El portal siempre está abierto | Llegar con 0 estrellas | Gana y se abre el siguiente recinto |
| Se guarda la mejor marca | Repetir con menos estrellas | Se conserva la mejor |
| Recinto perfecto | 3 estrellas, pero falta 1 punto | No es perfecto |
| El glifo solo para en una pared | Dar otra dirección en pleno deslizamiento | Se ignora |
| Una pared con púas mata si chocas con ella | Pasar de largo por esa casilla | No pasa nada |
| | Estar pegado a la pared y empujar hacia ella | Muere; si es lisa, no pasa nada |
| Un gesto mide al menos 18 px | 17 px | No cuenta |
| Las trampas avisan antes de matar | Gas que se está inflando | Todavía no mata |
| Tocar un enemigo mata | Cruzarse de frente entre dos casillas | Muere igual |
| Siempre hay forma de ganar con 3 estrellas | Un enemigo que lo impediría | Se busca otra ronda; si no hay, no se pone |
| La entrada es segura | Quedarse quieto al empezar | Ningún enemigo llega a menos de 4 casillas |
| Ningún deslizamiento se sale de la vista | Tramo recto de 10 casillas | El generador lo descarta (máximo 9) |
| Dificultad gradual | Recinto 2 | Solo púas: el dardo se habilita en el 3, el gas en el 5 y la sierra en el 7 (la primera sale en el 9) |
| | Recintos 3 y 8 | El 3 no tiene enemigos (el espectro sale desde el 4); el rastreador espera al 9 |
| Progreso dañado o bloqueado | Datos ilegibles, navegación privada | Empieza de cero, sin fallar |
| Vista previa `?layout=` | Un valor desconocido | Se ignora y se juega en ascenso |

## 7. Procesos repetitivos

- **Ciclo del juego:** en cada cuadro avanza el reloj, mueve al glifo (una casilla cada 40 ms), revisa
  choques y dibuja. Si el celular se atrasa, un cuadro nunca cuenta más de 50 ms.
- **Crear un recinto:** arma los tramos uno por uno (de 3 a 8). Hace hasta 160 dibujos por forma, descarta
  los injustos y se queda con el mejor; si ninguno sirve, usa un tramo sencillo que siempre funciona.
- **Repartir peligros:** tramo por tramo, cada vez con más intensidad. El primero no lleva púas ni trampas.
- **Probar enemigos:** cada ronda se simula saliendo en 8 momentos distintos, con margen de reacción
  humana, antes de aceptarla.
- **Dibujar el fondo:** la roca se pinta una vez por recinto y luego solo se copia, para ir fluido.

## 8. Funciones principales

| Función | Archivo | Qué hace |
|---|---|---|
| `buildLevel` | `src/core/level.ts` | Crea el recinto completo a partir de su número |
| `buildCourse` | `src/core/course.ts` | Dibuja y encadena los tramos |
| `placeEnemies` / `solveTimed` | `src/core/enemies.ts`, `timedsearch.ts` | Pone enemigos y demuestra que se puede ganar |
| `hazardCellsAt` / `enemyCellAt` | `src/core/hazards.ts`, `enemies.ts` | Dicen qué casilla mata en cada instante |
| `tryStartMove` / `stepSlide` | `src/game/movement.ts` | Aplican el movimiento y sus reglas |
| `themeForChamber` | `src/render/theme.ts` | Da la paleta y el nombre de la zona |
| `showWorldMap` | `src/ui/worldmap.ts` | Muestra el sendero |
| `recordWin` | `src/storage/progress.ts` | Guarda la victoria y abre el siguiente |

## 9. Integración (recorrido punta a punta)

1. Abres el juego: aparece el mapa, centrado en tu último recinto abierto.
2. Lo tocas: el glifo aparece en la entrada, abajo, y la barra de recorrido empieza en cero.
3. Subes por los tramos; el piso recorrido queda iluminado y las estrellas se marcan en la barra.
4. **Camino del sí:** entras al portal, se guarda tu marca y pasas al siguiente recinto.
5. **Camino del no:** mueres, ves qué fue y un consejo, y reintentas el mismo recinto al instante.

Las pruebas ya juegan el recinto con las reglas reales de movimiento: recogen todo y llegan al portal en
una muestra (1, 10, 20 y 30, sin peligros móviles), y ganan con las 3 estrellas en todos los que tienen
enemigos hasta el 30, con trampas y enemigos en marcha. Además, un robot jugó los recintos 1 a 20 en un
navegador de tamaño celular, con deslizamientos: 20 de 20 ganados con 3 estrellas. **Falta** jugarlo a mano
en un celular real.

## 10. Pruebas — 225/225 superadas

Corrida del 2026-12-30: 20 archivos con `pnpm test`, más la verificación de tipos y la compilación, sin
errores. Cubren la creación de recintos, trampas, enemigos, movimiento, paletas, mapa y progreso. El
aspecto visual no se prueba solo: se revisa en pantalla.

## 11. Entrega y mantenimiento

- **URL:** <https://arqui2709.github.io/Glyph_Crypt/>
- **Versión:** 0.6.0, publicada el 2026-12-30 (antes, 0.5.4). Los cambios están en [`CHANGELOG.md`](../CHANGELOG.md).
- **Para publicar:** unir los cambios a `main` (se prueba, compila y publica solo) y repetir el recorrido
  de la sección 9 en la URL. Quien ya jugaba conserva sus estrellas y recintos abiertos, aunque los recintos ahora son otros.
- **Respaldos:** el código y su historia están en GitHub. El progreso de cada jugador solo está en su
  navegador y no tiene copia. Si algo sale mal, se revierte la unión en `main` y se publica de nuevo.
- **Revisión periódica (propuesta, cada 6 meses):** abrir la URL en un celular, actualizar dependencias y
  la versión de Node de la publicación, correr las pruebas y comprobar que instala y abre sin conexión.

## Registro de decisiones

Tuyas:

- 2026-12-29/30 — **Recorrido en ascenso** — lo elegiste después de ver los tres prototipos (ascenso,
  descenso y serpentina). Los otros dos y los cuartos de antes se pueden ver con `?layout=`.
- 2026-12-29/30 — **Portal siempre abierto** — las estrellas son un reto opcional, no un requisito.
- 2026-12-29/30 — **Paleta propia por zona** — reemplaza las paredes siempre azules; cada 5 recintos cambian
  roca, fondo y brillo.
- 2026-12-29/30 — **Mapa como sendero** — reemplaza la cuadrícula: el mapa también es un recorrido.
- 2026-12-29/30 — **Agregar enemigos y rediseñar trampas y personaje** — pediste refinar las trampas y que
  se note el desplazamiento del personaje.

Del equipo:

- 2026-12-30 — **Colores del personaje por zona** — el rosa de la zona 2 y el dorado de la zona 4 se
  confundían con las trampas y las estrellas; ahora son menta y azul hielo. Dorado, rojo, naranja y morado
  quedan reservados para estrellas, trampas, enemigos y portal.
