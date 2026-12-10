# Plan 04 · Realtime QA

Este registro conserva la preparación. El cierre y los resultados de OpenAI
están en la nota del 4 de diciembre. [Pruebas reales](../12-04/openai-live.md)

El driver del registro de GEN-3660 está en el checkout local de `realtime-qa`,
paquete `0.1.0` con `ws` 8.23.0. El directorio es una exportación sin
metadatos Git. Se conserva la huella de fuente en el manifiesto.
SHA-256 de `src/transports.mjs` en la prueba del 2 de diciembre
`45aee6b31bb4c363cc54c7390dc27d8aac16b464e071172eb5aacd9662d597f1`.
SHA-256 actual `2e489f84a116f89647d1b5c9b83c3652f233d52041781d327b29a320c7aac2f2`.

El runner comparte la conexión del driver e incorpora una entrada opcional
PCM16 mono 24 kHz. Confirma la configuración de sesión, correlaciona el audio
comprometido y la respuesta, y permite cancelar y truncar una respuesta
concreta para probar una rectificación. El diseño empareja texto y audio de
seis guiones con el mismo modelo Realtime 2.1. Los fallos históricos de
repetición y pérdida del valor corregido corresponden en parte a una cohorte
GPT-Live distinta.

Pasaron 44 pruebas deterministas, incluidas dos nuevas de entrada PCM e
interrupción. En el primer intento, `say` devolvió archivos con cabecera y duración cero para
cuatro voces. AVSpeechSynthesizer también devolvió cero cuadros. El intento
usó el permiso de almacenamiento vigente de LAB, un caché temporal
observado de 203 MiB y limpieza al terminar.

El segundo intento generó los 18 AIFF con la acción nativa Text to Audio File
de Automator y la voz Samantha. El preparador convirtió los 18 ficheros a
PCM16 mono 24 kHz, comprobó que los originales fueran distintos y midió 17 dB
de relación señal/ruido en los dos turnos ruidosos. El lote suma 51,4 s y el
rango por clip es 1,563–4,233 s. Los guiones de Automator se cotejaron con el
oráculo de cada turno. El manifiesto de audio conserva sus 18 huellas y los
originales, el flujo y el recibo de conversión se guardaron en privado.

**Real** 0/12 sesiones, 0/6 guiones y 0 USD. No hubo audio de proveedor ni
prueba telefónica. Quedan pendientes las dos reproducciones con datos
nuevos, la latencia observada y cualquier reparación validada en vivo.
Un sondeo WebSocket sin credenciales al endpoint exacto devolvió `ENOTFOUND`
antes de abrir una sesión.

[Ejecutor](../../../../scripts/openai-real.mjs) ·
[Preparador de audio](../../../../scripts/prepare-openai-real-audio.mjs) ·
[Transporte](../../../../src/transports.mjs) ·
[Regresiones](../../../../test/transports.test.mjs) ·
[Registro y ejecución](../../../../../../SIDE/project-delivery-notes/openai-real-20261202/README.md)
