# Sungrow (Modbus)

Reads a **Sungrow** inverter on your local network over **Modbus TCP**,
through its WiNet-S dongle or its LAN port: solar power, production today and
in total, power drawn from and fed into the grid, house consumption, and the
battery of a hybrid (level, charging and discharging power, health,
temperature). No cloud, no account. Read-only: the integration never writes
to the inverter.

> **Developed without the hardware: feedback welcome.** The register map
> follows Sungrow's documentation and was tested against the registers of
> real SH and SG inverters, read through a WiNet-S and over the LAN port.

## Requirements

- A **Sungrow SH hybrid** inverter (SH-RS, SH-RT, SH-T, SH-RL…) or an **SG
  string inverter** (SG-RS, SG-RT, SG-CX…).
- Reached through its **WiNet-S or WiNet-S2 dongle** (Modbus TCP is on, port
  502, on current firmware), or through the **LAN port** of the inverter (on
  recent SH-RT firmware, your installer has to enable it).
- A **fixed IP address** for the dongle (a DHCP reservation in your router).
- A Sungrow takes **very few Modbus clients at once**: stop any other
  software reading it over Modbus (EVCC, another home automation). The
  iSolarCloud app keeps working.

## Configuration

1. Open the **Configuration** tab of the integration.
2. Enter the **IP address** of the WiNet-S dongle (or of the inverter). Keep
   port **502** and unit id **1** unless your installer set another one.
3. Pick the **refresh interval** (30 seconds by default, 10 seconds to
   5 minutes) and the **language** of the device texts (names, state).
4. Save, open the **Discovery** tab and add the devices.

**Test the connection** (under the form) reads the inverter at once and shows
its model, serial number, battery and power, or why it cannot be read.

## Devices

**The inverter**, named after its model ("Sungrow SH10RT"):

- **PV power** (W), **Production today** and **Total production** (kWh);
- **Power drawn from the grid** and **Power fed into the grid** (W), **Energy
  drawn from the grid** and **Energy fed into the grid** (kWh), **House
  consumption** (W): on a hybrid always, on an SG only with a Sungrow smart
  meter wired to it;
- **Inverter temperature** and **Inverter state** (Running, Standby, Fault…).

**The battery** of a hybrid, when it has one: **Battery level** (%),
**Charging power** and **Discharging power** (W), **Energy charged** and
**Energy discharged** (kWh), **Battery health** (%), **Battery temperature**.

The energy drawn from the grid is an energy index: Gladys computes your
consumption and its cost from it in the Energy screens. Total production and
the battery's counters are indexes too. A lifetime counter that reads lower
than before (a glitch) is skipped.

## Scenes

Cards in the scene editor, under **Integrations** (pick the inverter in them,
not the battery):

- **Sungrow inverter goes into fault** (trigger) — the inverter enters the
  fault or communication fault state. The next actions can use the fault key
  and its description. The same fault fires at most once every 10 minutes.
- **Sungrow inverter stops answering** (trigger) — three reads in a row failed
  (network, dongle, another Modbus client).
- **Sungrow inverter answers again** (trigger) — it answers again.
- **Read the Sungrow inverter** (action) — reads it now and hands solar power,
  production, grid power and today's grid energy, house consumption, battery
  level and power, and state to the next actions, e.g. for an energy message
  at sunset.

## Dashboard

The **Sungrow energy** widget shows solar power, house consumption, battery
level and today's production, a 24-hour solar chart, and a status list:
inverter state, grid (drawing or feeding in), battery (charging or
discharging), the grid energy of the day, time of the reading. The chart and
the energy of the day each have a setting to hide them.

## Limits

- Read-only: no battery control, no power limitation, no settings written.
- One inverter per installation of the integration: the master of a cluster,
  or one dongle per inverter.
- Through a WiNet-S, some registers are not forwarded (history, firmware
  versions): they are not used.
- Tested against real register captures, not against a running inverter.

## Troubleshooting

- **The connection is refused**: wrong port, Modbus off on the dongle (update
  its firmware), or the LAN port of the inverter disabled.
- **The connection was closed**: another Modbus client is connected. Stop it,
  wait two minutes, then test again.
- **No inverter answers at unit id…**: the unit id is wrong (1 by default).
- Detailed logs: integration logs in Gladys, with `LOG_LEVEL=debug`.
