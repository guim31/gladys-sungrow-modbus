# Sungrow (Modbus)

Lee un inversor **Sungrow** en su red local por **Modbus TCP**, a través de
su dongle WiNet-S o de su puerto LAN: potencia fotovoltaica, producción de
hoy y total, potencia tomada de la red e inyectada, consumo de la casa, y la
batería de un híbrido (nivel, potencia de carga y de descarga, salud,
temperatura). Sin nube, sin cuenta. Solo lectura: la integración nunca
escribe en el inversor.

> **Desarrollada sin el hardware: sus comentarios son bienvenidos.** La tabla
> de registros sigue la documentación de Sungrow y se ha probado con los
> registros de inversores SH y SG reales, leídos por un WiNet-S y por el
> puerto LAN.

## Requisitos

- Un inversor **híbrido Sungrow SH** (SH-RS, SH-RT, SH-T, SH-RL…) o un
  **inversor de red SG** (SG-RS, SG-RT, SG-CX…).
- Accesible por su **dongle WiNet-S o WiNet-S2** (Modbus TCP activo, puerto
  502, con el firmware actual), o por el **puerto LAN** del inversor (en los
  SH-RT recientes, su instalador debe activarlo).
- Una **dirección IP fija** para el dongle (reserva DHCP en su router).
- Un Sungrow acepta **muy pocos clientes Modbus a la vez**: detenga cualquier
  otro software que lo lea por Modbus (EVCC, otra domótica). La aplicación
  iSolarCloud sigue funcionando.

## Configuración

1. Abra la pestaña **Configuración** de la integración.
2. Introduzca la **dirección IP** del dongle WiNet-S (o del inversor).
   Mantenga el puerto **502** y el identificador de unidad **1**, salvo que su
   instalador haya configurado otro.
3. Elija el **intervalo de actualización** (30 segundos por defecto, de
   10 segundos a 5 minutos) y el **idioma** de los textos de los dispositivos
   (nombres, estado).
4. Guarde, abra la pestaña **Descubrir** y añada los dispositivos.

**Probar la conexión** (bajo el formulario) lee el inversor de inmediato y
muestra su modelo, su número de serie, su batería y su potencia, o por qué no
se puede leer.

## Dispositivos

**El inversor**, con el nombre de su modelo («Sungrow SH10RT»):

- **Potencia fotovoltaica** (W), **Producción de hoy** y **Producción total**
  (kWh);
- **Potencia tomada de la red** y **Potencia inyectada a la red** (W),
  **Energía tomada de la red** y **Energía inyectada a la red** (kWh),
  **Consumo de la casa** (W): siempre en un híbrido, en un SG solo con un
  contador inteligente Sungrow conectado al inversor;
- **Temperatura del inversor** y **Estado del inversor** (En marcha, En
  espera, Fallo…).

**La batería** de un híbrido, si tiene una: **Nivel de la batería** (%),
**Potencia de carga** y **Potencia de descarga** (W), **Energía cargada** y
**Energía descargada** (kWh), **Salud de la batería** (%), **Temperatura de
la batería**.

La energía tomada de la red es un índice de energía: Gladys calcula con él su
consumo y su coste en las pantallas de Energía. La producción total y los
contadores de la batería también son índices. Un contador acumulado que se
lee más bajo que antes (una anomalía) se ignora.

## Escenas

Tarjetas del editor de escenas, en **Integraciones** (elija en ellas el
inversor, no la batería):

- **El inversor Sungrow entra en fallo** (disparador): el inversor pasa al
  estado de fallo o de fallo de comunicación. Las acciones siguientes pueden
  usar la clave del fallo y su descripción. Un mismo fallo se dispara como
  mucho una vez cada 10 minutos.
- **El inversor Sungrow deja de responder** (disparador): tres lecturas
  seguidas fallaron (red, dongle, otro cliente Modbus).
- **El inversor Sungrow responde de nuevo** (disparador): responde de nuevo.
- **Leer el inversor Sungrow** (acción): lo lee ahora y pasa a las acciones
  siguientes la potencia fotovoltaica, la producción, la potencia y la
  energía del día intercambiadas con la red, el consumo de la casa, el nivel
  y la potencia de la batería, y el estado; por ejemplo para un mensaje de
  energía al atardecer.

## Panel

El widget **Energía Sungrow** muestra la potencia solar, el consumo de la
casa, el nivel de la batería y la producción de hoy, una curva solar de
24 horas y una lista de estado: estado del inversor, red (tomando o
inyectando), batería (cargando o descargando), energía de red del día, hora
de la lectura. La curva y la energía del día tienen cada una un ajuste para
ocultarlas.

## Límites

- Solo lectura: sin control de la batería, sin limitación de potencia,
  ningún ajuste escrito.
- Un inversor por instalación de la integración: el maestro de una cascada,
  o un dongle por inversor.
- A través de un WiNet-S, algunos registros no se transmiten (historial,
  versiones de firmware): no se usan.
- Probada con capturas de registros reales, no con un inversor en
  funcionamiento.

## Solución de problemas

- **La conexión es rechazada**: puerto incorrecto, Modbus inactivo en el
  dongle (actualice su firmware), o puerto LAN del inversor desactivado.
- **Se cortó la conexión**: otro cliente Modbus está conectado. Deténgalo,
  espere dos minutos y vuelva a probar.
- **Ningún inversor responde en el identificador de unidad…**: el
  identificador es incorrecto (1 por defecto).
- Registros detallados: registros de la integración en Gladys, con
  `LOG_LEVEL=debug`.
