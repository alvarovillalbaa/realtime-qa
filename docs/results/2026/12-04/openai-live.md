# Plan 04 · Phone QA en vivo

La prueba de lectura deletreada volvió a usar los mismos audios con una
instrucción de sesión explícita y un tope de 512 tokens. Pasaron las cuatro
repeticiones emparejadas. Las otras cuatro repeticiones con el tope de 512 y
la instrucción original también pasaron. [Detalles y resultados iniciales](../../../../../../SIDE/project-delivery-notes/openai-real-20261202/readback-20261204.md)

La ampliación añadió diez sesiones. La pareja de texto pasó y el caso de
audio ralentizado volvió a fallar con «East Court». [Informe de ampliación](../../../../../../SIDE/project-delivery-notes/openai-real-20261202/extension-20261204.md)

Se ejecutó el driver local por WebSocket con `gpt-realtime-2.1`, audio
sintético PCM16 mono a 24 kHz y una pareja por guion. El socket `ws`
directo falló antes de abrir sesión. Al usar el agente explícito del proxy
HTTPS de la sesión, el mismo driver completó el piloto de voz
`ce5eeaba7f864b85bc3e` y el de texto `94d03a616aefa33a7b1c`.

| Guion | Texto | Audio |
|---|---|---|
| 01 · Corrección de fecha | 3/3 | 3/3 |
| 02 · Cambio de nombre | 3/3 | 3/3 |
| 03 · Dígitos | 3/3 | 3/3 |
| 04 · Interrupción y rectificación, versión 2 | 3/3 | 3/3 |
| 05 · Repetición solicitada | 3/3 | 2/3 |
| 06 · Ruido moderado | 3/3 | 3/3 |
| 07 · Interrupción inédita | 3/3 | 3/3 |

En las 14 sesiones comparables, pasaron 13 diálogos (7/7 texto y 6/7 voz)
y hubo cero respuestas duplicadas. La primera salida de voz tardó una
mediana de 1.255 ms desde el envío de `commit` (n=21; rango 786–3.872 ms).
Se observaron entrada comprometida, audio de salida e identificadores de
turno. La prueba cubre el transporte WebSocket del producto.

**Interrupción.** Con el límite original de 180 tokens, el servidor marcó
incompleta la explicación en ambos modos. En audio el límite coincidió
con la orden de cancelar y el driver cerró la sesión sin truncar la parte
en cola. Ahora usa el identificador de cancelación para atribuir un
error tardío, acepta la terminación de la misma respuesta cuando ya recibió
audio suficiente y exige la confirmación del truncado por elemento,
índice y tiempo. La regresión determinista cubre cancelación, finalización
y llegada al límite. La primera repetición con 180 confirmó el truncado,
pero agotó el plazo del siguiente turno.

Se versionó el guion 04 con un tope de 768 tokens para la explicación.
La pareja `8ac72d1f27739ff360e0` / `644d26444ca9c0a69111` terminó y
conservó el marcador rectificado. El guion inédito 07
(`203cf1c2f5e3f8013c78` / `f0ed03be179e55e10d32`) también pasó en ambos
modos con los mismos límites.

**Valor hablado.** El clip y la transcripción auxiliar dicen «East Court».
La transcripción de salida devolvió «east cord» y luego «East Quay» en la
repetición bajo las mismas condiciones. El par de texto conservó «east
court». El veredicto exacto de voz permanece fallido. La divergencia se
observa después de la entrada, en la generación de voz o su transcripción.
Para el próximo ciclo queda probar valores alfanuméricos con confirmación
deletreada. La transcripción de salida, por sí sola, no separa pronunciación
y reconocimiento.

**Verificación y coste.** `node --test` pasó las 46 pruebas deterministas.
Hubo 18 sesiones reales y un fallo antes de abrir sesión. El coste estimado
fue 0,175852 USD sin partidas pendientes. El coste de las dos sesiones
incompletas del guion 04 original se recuperó de los eventos `response.done`
guardados. La telefonía queda fuera del alcance.
El directorio local carece de Git y el acceso al repositorio remoto no se
pudo confirmar. La huella SHA-256 del driver ensayado es
`b12cd3865308bc08a5c7cd12e41740359db3beb2c2331a128e03cd009f4f5e21`.
[Driver](../../../../src/transports.mjs) ·
[Preparación](../12-03/openai-real.md) ·
[Eventos Realtime](https://developers.openai.com/api/reference/resources/realtime/client-events)
