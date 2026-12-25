<p align="center">
  <img src="assets/anthropic-mark.svg" width="96" height="96" alt="Logotipo de Anthropic">
</p>

<h1 align="center">Activador de modelos personalizados para Claude Desktop y Claude Code CLI</h1>

<p align="center">
  <strong>Usa tus proveedores y modelos en Claude Desktop y Claude Code CLI.</strong><br>
  Aplicación multiplataforma para Windows, macOS y Linux que conecta modelos locales y alojados mediante una puerta de enlace local.
</p>

<p align="center">
  <a href="https://github.com/vahapogut/claude-add-model/actions/workflows/ci.yml"><img src="https://github.com/vahapogut/claude-add-model/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="#instalación"><img src="https://img.shields.io/badge/Node.js-22%2B-339933?logo=nodedotjs&logoColor=white" alt="Node.js 22 o posterior"></a>
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-4c1?logo=electron&logoColor=white" alt="Windows, macOS, Linux">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-2563eb" alt="Licencia Apache 2.0"></a>
  <a href="https://github.com/sponsors/vahapogut"><img src="https://img.shields.io/badge/Sponsor-GitHub-ea4aaa?logo=githubsponsors&logoColor=white" alt="Patrocinar en GitHub"></a>
</p>

<p align="center"><a href="README.md">English</a> · <a href="README_zh.md">简体中文</a> · <strong>Español</strong> · <a href="README_tr.md">Türkçe</a> · <a href="README_ru.md">Русский</a> · <a href="README_hi.md">हिन्दी</a> · <a href="README_ar.md">العربية</a></p>

<p align="center">
  <a href="#instalación">Inicio rápido</a> · <a href="#funciones">Funciones</a> · <a href="#capturas">Capturas</a> · <a href="#referencias">Referencias</a> · <a href="https://github.com/vahapogut/claude-add-model/issues">Informar de un problema</a>
</p>

---

Model Bridge ejecuta una puerta de enlace en tu equipo, convierte las solicitudes de Claude al formato de API de cada proveedor y conecta Claude Desktop y Claude Code CLI mediante sus ajustes compatibles. Usa la configuración oficial de inferencia de terceros de Claude Desktop y la integración documentada de Claude Code con puertas de enlace Anthropic compatibles y descubrimiento de modelos. No modifica ni vuelve a empaquetar los clientes.

Este proyecto es independiente, no está afiliado a Anthropic ni cuenta con su respaldo. Claude es una marca comercial de Anthropic.

## Funciones

| Función | Descripción |
|---|---|
| Una puerta de enlace local | Conecta todos los proveedores y modelos habilitados. |
| Gestión de modelos | Añade modelos manualmente o descúbrelos; busca, edita, duplica y activa o desactiva modelos y proveedores. La ventana de contexto se rellena sola cuando la lista del proveedor la indica; en los modelos que ya tienes la rellena **Fill in from providers**, en la página **Claude Code**. |
| Prueba de conexión | Envía una solicitud breve y muestra la respuesta o el error del proveedor. |
| Opciones por modelo | Configura el alias, el comportamiento de Claude, el esfuerzo máximo y la opción de contexto de 1 M. Un límite de tokens de salida y una ventana de contexto mantienen cada solicitud dentro de lo que acepta un modelo más pequeño. Claude Code también recibe la ventana de contexto de cada modelo, a partir de 100 000 tokens, para resumir a tiempo una conversación larga. |
| Imágenes para modelos que no las leen | Desactiva **Reads images** en un modelo que no lee imágenes y elige uno de tus modelos en **Describe images with**. Ese modelo describe cada imagen que se le envía, y la descripción ocupa su lugar. Sin un modelo elegido, una nota indica que la imagen se omitió, en lugar de un error del proveedor. |
| Búsqueda web para tus modelos | La búsqueda web de Claude Code solo funciona en la API de Anthropic. Elige en **Search the web with** uno de tus modelos cuyo proveedor pueda buscar (OpenAI con el formato Responses, Anthropic, Google Gemini u OpenRouter), y las búsquedas de Claude Code se harán con él, con las páginas encontradas como enlaces. Un modelo cuyo proveedor puede buscar hace sus propias búsquedas. Cualquier otro responde que no se hizo ninguna búsqueda, en lugar de responder de memoria. |
| Reintentos y alternativas | Reintenta errores de red, límites de velocidad y errores del servidor; puede probar hasta tres modelos alternativos antes de que empiece la respuesta. Un modelo que sigue fallando tras sus reintentos se aparta durante un minuto, más si vuelve a fallar, para que sus alternativas respondan sin esperarlo. **Use again** termina ese tiempo antes, y se puede desactivar en **Settings**. |
| Modelos para cada tarea de Claude Code | Elige cuál de tus modelos usa Claude Code para las sesiones nuevas, los subagentes, las tareas en segundo plano y cuando algo pide `sonnet`, `opus` o `fable`. Las solicitudes a un modelo que ninguna ruta atiende aparecen en **Requests** como **Not routed**. |
| Línea de estado para Claude Code | Una línea debajo del campo de entrada de Claude Code en la terminal indica cuál de tus modelos responde, cuánto de su ventana de contexto está ocupado y cuánto ha costado la sesión con tus precios. Si respondió un modelo alternativo, nombra ese modelo y el que falló. Está desactivada hasta que la activas en la página **Claude Code**. |
| Puerto del gateway | El gateway escucha en el puerto 4317 salvo que elijas otro en **Settings**, por ejemplo si otro programa ya usa el 4317. La configuración de Claude Code pasa al nuevo puerto al momento; en Claude Desktop hay que exportar e importar de nuevo la configuración. Si el puerto está ocupado al iniciar el gateway, Model Bridge lo indica y propone uno libre. |
| Panel | Consulta solicitudes, tokens, duración y errores; las últimas 300 solicitudes solo se guardan en memoria. |
| Inspector de solicitudes | Activa **Keep contents** en la página **Requests** para leer lo que contenía una solicitud: la solicitud del cliente, la que se envió a cada modelo probado tras la traducción, la respuesta del proveedor y la respuesta que recibió el cliente, con un stream unido en un solo mensaje. Desactivado por defecto y solo en memoria. Las claves se ocultan y los datos base64 se omiten. |
| Comprobación de la configuración | Una página indica si Model Bridge está **Ready**, **Partly ready** o **Not ready**, revisando el gateway, el almacén de claves, la clave de cada proveedor, los modelos alternativos, el archivo de configuración de Claude Code y las últimas solicitudes. Cada problema tiene un botón que abre la página donde se corrige. **Copy report** copia el resultado sin ninguna clave y **Test every model** envía una solicitud breve a cada modelo. |
| Uso y coste estimado | Totales por día y modelo (solicitudes, errores y tokens) guardados en tu equipo durante 365 días. Con los precios del modelo se muestra un coste estimado. Nunca se guardan los mensajes ni las respuestas. |
| Saldo del proveedor | En la página **Providers**, **Check balance** muestra el dinero que queda en OpenRouter, DeepSeek o Moonshot (Kimi) y avisa cuando el proveedor rechazará solicitudes hasta que recargues saldo. No se consulta nada hasta que pulsas el botón. OpenRouter solo muestra los créditos de la cuenta a una clave de gestión (management key); con una clave normal ves lo que la clave aún puede gastar dentro de su límite, o lo que ya ha gastado. |
| Aviso de actualización | Comprueba en GitHub si hay una versión más reciente al abrir la app y una vez al día, y lo indica en **Settings** con un enlace a la página de la versión. Nunca descarga ni instala nada, y la comprobación se puede desactivar. |
| Exportar e importar la lista de proveedores | **Export list** guarda tus proveedores y modelos en un archivo sin ninguna clave de API. **Import list** añade lo que falta desde ese archivo, en este u otro equipo, después de mostrarte las direcciones que añadiría. No cambia nada de lo que ya tienes. |
| Proveedores preconfigurados | 36 opciones locales y alojadas. Admite Anthropic Messages, OpenAI Chat Completions, OpenAI Responses y Gemini `generateContent`. |
| Ejecución en segundo plano | El gateway puede iniciarse con la aplicación, permanecer en la bandeja y abrirse al iniciar sesión. |

## Capturas

Las capturas de la interfaz usan datos de demostración. Las capturas de Claude Desktop y Claude Code CLI son de una ejecución real.

**Claude Code CLI: selector de modelos y respuesta correcta**

| Modelo del gateway en `/model` | Respuesta correcta en el terminal |
|---|---|
| ![DeepSeek V4.1 Flash aparece en el selector de Claude Code](assets/claude-code-cli-model-picker.png) | ![DeepSeek V4.1 Flash responde a una solicitud del terminal a través de Model Bridge](assets/claude-code-cli-response.png) |

**Configuración de Claude Code en Model Bridge**

![Página de Model Bridge con ajustes separados para Claude Desktop Code y CLI/IDE](assets/claude-code-cli.png)

**Selector de modelos de Claude Desktop Code**

![DeepSeek V4.1 Flash seleccionado en la pestaña Code de Claude Desktop](assets/claude-desktop-code-model-picker.png)

## Cómo funciona

![Claude Desktop y Claude Code envían solicitudes Anthropic Messages a Model Bridge, un gateway local que las traduce al formato de cada proveedor, como OpenAI, DeepSeek, OpenRouter, Google Gemini, Z.AI y Ollama](assets/how-it-works.png)

1. Añade proveedores y modelos habilitados en Model Bridge.
2. Claude Desktop usa el archivo de configuración de inferencia de terceros. Claude Code CLI usa la URL del gateway, el token local y el descubrimiento de modelos que se guardan en el `settings.json` del usuario.
3. El gateway dirige cada solicitud al proveedor correspondiente y devuelve la respuesta a Claude.

### Conectar Claude Desktop

En la página **Claude Desktop** de Model Bridge, exporta el archivo de configuración. En Claude Desktop, activa Developer Mode; después abre **Developer → Configure Third-Party Inference…**, importa el archivo, aplica los cambios y reinicia.

### Conectar Claude Code CLI

Inicia el gateway y, en la página **Claude Code** de Model Bridge, selecciona **Configure CLI and IDE**. Cierra y vuelve a abrir el terminal, ejecuta `claude`, escribe `/model` y elige el modelo del gateway. Reinicia la sesión CLI después de añadir, quitar o renombrar modelos.

## Verificación

La configuración de Claude Desktop se verificó en una instalación real de Windows. Claude Code CLI se verificó en Windows con **v2.1.216**: el modelo del gateway apareció en `/model` y respondió correctamente a una solicitud del terminal. La integración con extensiones de IDE no se verificó por separado.

## Antes de usarlo

- En el modo de terceros, Claude Desktop usa los modelos del gateway; no muestra a la vez los modelos de la suscripción Claude.ai.
- El gateway debe estar activo para que Claude Desktop y CLI respondan.
- El `settings.json` de Claude Code guarda el token del gateway en texto sin cifrar. Mantén ese archivo privado. El botón **Disconnect** de la página Claude Code quita esos ajustes; antes de conectar se guarda una copia del archivo en la misma carpeta.
- Las capacidades dependen del proveedor; añadir un modelo no le proporciona automáticamente uso de herramientas, entrada de imágenes ni contexto largo.
- Algunas funciones exclusivas de Anthropic no se pueden traducir a otros formatos de API.

## Instalación

Descarga el instalador desde la [última versión publicada](https://github.com/vahapogut/claude-add-model/releases/latest). Para ejecutarlo desde el código fuente necesitas Git y Node.js 22 o posterior:

```sh
git clone https://github.com/vahapogut/claude-add-model.git
cd claude-add-model
npm ci
npm run dev
```

**Plataformas:** Windows x64, macOS universal y Linux x64. Los paquetes se generan en CI y quedan disponibles 14 días; la compilación de macOS no está firmada ni notarizada. Linux requiere GNOME Keyring, KWallet o un Secret Service compatible para guardar claves de forma segura. Las sesiones reales de Claude en macOS/Linux aún no se han verificado. Consulta los [detalles de instalación en inglés](README.md#installation).

## Seguridad

- El gateway solo escucha en `127.0.0.1`, en el puerto 4317 salvo que lo cambies en **Settings**, y exige el token local.
- La dirección de la línea de estado responde sin ese token, porque otros usuarios del equipo podrían leerlo en el comando que ejecuta Claude Code. Solo da el nombre, el proveedor y la ventana de contexto de un modelo, y el coste de una sesión a quien conoce su ID.
- Las claves de proveedores y del gateway se cifran con el almacén seguro del sistema mediante Electron `safeStorage`. En Linux se necesita GNOME Keyring, KWallet o un Secret Service compatible; el almacenamiento de respaldo no seguro se rechaza.
- La clave de un proveedor solo se envía a ese proveedor: cuando se usan sus modelos, cuando obtienes su lista de modelos o rellenas desde ella las ventanas de contexto, y cuando pulsas **Check balance**.
- Los proveedores remotos deben usar HTTPS; HTTP solo se acepta para servicios locales como Ollama.
- El archivo exportado incluye el token del gateway. No lo compartas públicamente.

## Referencias

- [Configuración del gateway de Claude Desktop](https://claude.com/docs/third-party/claude-desktop/gateway)
- [Guía de compatibilidad de gateways de Claude Code](https://code.claude.com/docs/en/llm-gateway-protocol)
- [Configuración de modelos de Claude Code](https://code.claude.com/docs/en/model-config)

## Apoya el proyecto

Model Bridge es gratuito y de código abierto. Si te ahorra tiempo o dinero, puedes apoyar su desarrollo en [GitHub Sponsors](https://github.com/sponsors/vahapogut), cada mes o una sola vez, con la cantidad que elijas. Dar una estrella al repositorio también ayuda.

## Licencia

Apache-2.0. Consulta [LICENSE](LICENSE). Este proyecto es independiente y no está afiliado a Anthropic ni cuenta con su respaldo.

Maintained by [vahapogut](https://github.com/vahapogut) · [LinkedIn](https://www.linkedin.com/in/abdulvahap-ogut-343992398/)
