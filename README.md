# Juegos de Año Nuevo 2026/2027

Proyecto integrado con una pantalla de inicio, Trivia multijugador en tiempo real y Bingo de 61 imágenes.

## Estructura
- `/` pantalla principal.
- `/trivia/` acceso, QR y conducción de la trivia.
- `/player/join.html` registro de participantes.
- `/host/` vista de conducción (requiere `HOST_CODE`).
- `/bingo/` bolillero de imágenes.
- `server/questions.json` contiene las 20 preguntas.

## Ejecutar localmente
1. Instalar Node.js 18 o superior.
2. Ejecutar `npm install`.
3. Copiar `.env.example` como `.env` y cambiar `HOST_CODE`.
4. Ejecutar `npm start`.
5. Abrir `http://localhost:3000`.

La trivia utiliza Express y Socket.IO y debe desplegarse en un servicio Node persistente (por ejemplo Render). Vercel puede servir una versión estática, pero no alojar este servidor Socket.IO tradicional como proceso persistente. El bingo y la pantalla principal son estáticos.

El QR de `/trivia/` se construye automáticamente con el dominio donde esté publicada la aplicación y apunta al formulario de ingreso con el PIN configurado. Para producción, actualizar el PIN mostrado en `public/trivia/index.html` si se cambia `GAME_PIN`.

El progreso del bingo se guarda en el almacenamiento local del navegador que opera el bolillero. La partida de trivia conserva estado mientras el servidor Node siga activo; para conservarla ante reinicios del servidor habría que agregar almacenamiento persistente de sesiones.


## Trivia con Kahoot
La opción Trivia abre una pantalla de instrucciones con un QR y un enlace a https://www.kahoot.it. El PIN de la partida se comunica en el momento por quien conduce el juego. La partida se administra directamente desde Kahoot.
