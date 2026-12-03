# Cómo ejecutar la plantilla del Módulo 1

## Antes de empezar

Necesita Windows 10/11, Internet, un navegador actualizado, un editor como Visual Studio Code y Node.js LTS.

Node.js ejecuta las herramientas del visor. `npm`, incluido con Node.js, instala automáticamente todas las dependencias. Descargue Node.js desde <https://nodejs.org/>, elija **LTS**, instálelo con las opciones predeterminadas y reinicie Visual Studio Code.

Compruebe la instalación en PowerShell:

```powershell
node --version
npm --version
```

Los dos comandos deben mostrar números de versión.

## Primera ejecución

1. Descomprima la plantilla si la recibió como ZIP. No trabaje dentro del ZIP.
2. Abra en Visual Studio Code la carpeta que contiene este README y `package.json`.
3. Abra **Terminal > Nueva terminal**.
4. Compruebe que PowerShell está situado en `plantilla_ejemplo_modulo1`.
5. Instale las dependencias:

```powershell
npm install
```

6. Cuando termine, inicie el servidor:

```powershell
npm run dev
```

7. Mantenga la terminal abierta y abra:

```text
http://127.0.0.1:5173/ejemplo_integracion_formacion.html
```

Debe aparecer «Mapa interactivo de ejemplo», el mapa de Canarias y el panel de Contenido, Leyenda y Búsqueda.

No utilice `localhost` en equipos donde produzca HTTP 404. No abra el HTML con doble clic ni mediante `file://`.

## Siguientes sesiones

`npm install` solo es necesario la primera vez. Después basta con:

```powershell
npm run dev
```

Para detener el servidor, pulse `Ctrl + C` en su terminal.

## Archivos de las prácticas

- `ejemplo_integracion_formacion.html`: página, título, textos, tamaño y URL del `iframe`.
- `public/config/ejemplo-formacion.json`: interfaz, carpetas y capas.
- `public/data/municipios.json`: catálogo de los 88 municipios.
- `public/municipios/escudos`: escudos utilizados por el modo municipal.

No edite `node_modules` ni los archivos generados dentro de `dist`.

## Direcciones útiles

```text
Página integrada:
http://127.0.0.1:5173/ejemplo_integracion_formacion.html

Visor con configuración:
http://127.0.0.1:5173/?config=/config/ejemplo-formacion.json

Modo municipal recomendado:
http://127.0.0.1:5173/?cmun=38005

Alternativa compatible:
http://127.0.0.1:5173/?mun=38005
```

## Compilar y comprobar la publicación

Detenga antes el servidor con `Ctrl + C` y ejecute:

```powershell
npm run build
npm run preview
```

`build` genera `dist`. `preview` sirve esa versión para revisarla. Abra la dirección indicada por Vite Preview y deténgalo después con `Ctrl + C`.

## Solución de problemas

- **`node` o `npm` no se reconocen:** instale Node.js LTS y reinicie la terminal.
- **No existe `package.json`:** la terminal está en la carpeta equivocada.
- **HTTP 404 con `localhost`:** use `127.0.0.1`.
- **Se muestra `C:\`:** abrió el HTML directamente; use `npm run dev`.
- **Puerto 5173 ocupado:** detenga otro Vite con `Ctrl + C`.
- **Mapa vacío:** compruebe Internet y recargue con `Ctrl + F5`.
- **Los cambios no aparecen:** guarde el archivo y compruebe que edita la misma carpeta que está ejecutando.
- **Error JSON:** elimine comentarios y comas finales; use comillas dobles.

No desactive CORS ni las protecciones del navegador para completar la formación.
