# Graficador paramétrico

## Modo de creación con IA

El modo de IA usa OpenAI desde un backend local. La clave API se lee desde `.env` y no se envía al navegador. El archivo `.env` está excluido de Git.

1. Crea una clave API en [OpenAI Platform](https://platform.openai.com/api-keys).
2. Abre el archivo `.env` en la carpeta del proyecto y pega tu clave después de `OPENAI_API_KEY=`:

   ```env
   OPENAI_API_KEY=TU_CLAVE_DE_OPENAI
   OPENAI_MODEL=gpt-4.1-mini
   ```

3. Desde PowerShell, ejecuta `python server.py` en la carpeta del proyecto.
4. Abre `http://127.0.0.1:8000` en el navegador.
5. Selecciona **Crear una figura con IA**, describe la figura y pulsa **Generar y graficar**.

El backend usa el endpoint Responses de OpenAI y solicita una respuesta JSON estructurada. El servidor solo lee `OPENAI_API_KEY` y `OPENAI_MODEL`; configura una clave creada en OpenAI Platform.

Cada expresión parametrizada tiene sus propios límites de `t`. Para una superficie esférica cerrada, selecciona **Esfera sólida · 3D** o pide una esfera sólida en modo IA; se dibuja como una superficie completa, no como una espiral. En modo 3D también puedes elegir **Superficie paramétrica (u, v)** y definir `x(u,v)`, `y(u,v)`, `z(u,v)`, sus intervalos y la resolución de la malla. La opacidad, la malla y los sliders de parámetros actualizan la superficie al instante. El modo IA admite superficies libres con las mismas fórmulas.

En modo 3D se muestran cuadrículas en los planos XY, XZ e YZ. Puedes orbitar la vista con el ratón. El modo IA admite sólidos como cubos/cajas, cilindros, conos, toros y esferas; las cajas también están disponibles como **Cubo sólido · 3D**, representado con sus 12 aristas paramétricas. Para cilindros y conos, la IA puede orientar el eje principal en X, Y o Z.

## Fractales geométricos 3D

El modo **Fractales 3D** incluye un árbol ramificado en el eje Z y un tetraedro de Sierpinski. **Detalle según zoom** ajusta el tamaño en píxeles al que se subdividen las ramas o tetraedros: al acercar la vista aparece más detalle y al alejarla se simplifica. La geometría se recalcula al terminar una órbita o un zoom. El nivel de detalle limita la malla entre 6 000 y 50 000 segmentos y 24 niveles de recursión para proteger el navegador; las partes fuera del encuadre se omiten cuando es seguro hacerlo. En el árbol, `a`, `b`, `k` y `d` controlan longitud, apertura, número de ramas y reducción. En Sierpinski controlan tamaño, separación de sub-tetraedros, rotación y escala vertical. Cambiar parámetros o detalle también reconstruye y libera la geometría anterior.

## Expresiones, conexiones y nodos

Cada bloque de **Expresiones paramétricas** define una curva con `x(t)`, `y(t)`, `z(t)` y límites propios de `t`. Escribe en el último bloque vacío y aparecerá otro automáticamente; la cantidad se determina por los bloques con fórmulas, sin seleccionar ni añadir un número de curvas. Una coordenada vacía se interpreta como `0`. En cada expresión posterior puedes activar **Unir con la expresión anterior** para dibujar la arista entre sus extremos. Cada curva puede seleccionarse y ocultarse individualmente. El punto móvil recorre las curvas visibles de forma secuencial según su longitud, mientras que **Mostrar nodos de extremos y uniones** marca sus extremos coincidentes. El selector **Color** ofrece degradado por parámetro, degradado por velocidad y color sólido; las curvas también comparten la animación progresiva de dibujo.

En modo IA, las fórmulas pueden usar `a`, `b`, `k` y `d`. La IA puede devolver hasta 64 expresiones; se muestran sliders para los parámetros usados por el conjunto.

## Estructura del código

- `main.js`: entrada del navegador.
- `js/app.js`: estado del editor, eventos y coordinación de la interfaz.
- `js/scene.js`: escena Three.js, cámara, cuadrículas y ciclo de renderizado.
- `js/curve-engine.js`: evaluación y muestreo de fórmulas paramétricas.
- `js/curve-renderer.js`: renderizado de curvas, aristas de unión, visibilidad, colores y nodos de extremos.
- `js/fractal-engine.js`: generación acotada de segmentos y niveles para fractales 3D.
- `js/presets.js`: figuras incluidas y límites/valores de los sliders.
- `js/ai-client.js`: llamadas al backend y validación de sus respuestas.
- `server.py`: servidor HTTP local, validación de curvas y conexión con OpenAI.

No compartas ni subas el archivo `.env`. El servidor bloquea su acceso HTTP. No abras `index.html` directamente como archivo: la función de IA requiere el backend local.
