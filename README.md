# Sungrow (Modbus) for Gladys Assistant

An external integration for [Gladys Assistant](https://gladysassistant.com)
that reads **Sungrow** solar inverters **on the local network**, over
**Modbus TCP**, through the WiNet-S dongle or the LAN port of the inverter.
No cloud, no account. Read-only.

> **Developed without the hardware: feedback welcome.** The code is tested
> against the real registers of Sungrow SH10RS, SH15T, SH10RT and SG15RT /
> SG15RT-P2 inverters (read through a WiNet-S and over the LAN port, from the
> diagnoses published by the Home Assistant integration below), served by a
> simulated Modbus TCP server, not yet on a running inverter. Please report
> what works and what does not in an issue.

Not affiliated with Sungrow Power Supply Co., Ltd. Sungrow, WiNet-S and
iSolarCloud are trademarks of their owners.

Looking for the cloud instead? [LM1LC3N7/gladys-sungrow](https://github.com/LM1LC3N7/gladys-sungrow)
reads Sungrow installations through the iSolarCloud API. This one stays on
your network and needs no account.

## What it does

- **The inverter**, named after its model: PV power, production today, total
  production (energy index), power drawn from and fed into the grid, energy
  drawn from the grid (the consumption index of the Energy screens) and fed
  into it, house consumption, inverter temperature and state.
- **The battery** of an SH hybrid, as its own device: level, charging and
  discharging power, energy charged and discharged (indexes), health (state
  of health), temperature.
- **Dashboard widget "Sungrow energy"**: solar, house, battery and grid at a
  glance, today's production, 24-hour solar chart, state.
- **Scene triggers**: inverter goes into fault, inverter stops answering,
  inverter answers again.
- **Scene action** "Read the Sungrow inverter": fresh values for the next
  actions (a daily energy message, for example).
- **Action**: test the connection (model, serial number, battery, power).
- Feature names and texts in English, French, German or Spanish.

The user documentation is in [`docs/`](docs/en.md) (English, French, German,
Spanish); Gladys shows it from the Configuration screen.

## Supported hardware

- **SH hybrid inverters** (SH-RS, SH-RT, SH-T, SH-RL and the MG with the same
  map), with or without a battery, from Sungrow's "Communication Protocol of
  Residential Hybrid Inverter".
- **SG string inverters** (SG-RS, SG-RT, SG-RT-P2, SG-CX, SG-KTL…), from the
  "Communication Protocol of PV Grid-Connected String Inverters". The grid
  values need a Sungrow smart meter wired to the inverter.
- Through a **WiNet-S or WiNet-S2** dongle (port 502), or the **LAN port** of
  the inverter. The model is recognised from its device type code; an unknown
  code still works, named by its code.

Not supported: RS-485 without a Modbus TCP gateway, the Logger1000, several
inverters through one integration, any control (battery, power limitation,
settings).

## Requirements

- Gladys **5.2.0** or later (grid, battery storage and maintenance feature
  types).
- The dongle on the same network as Gladys, with a fixed IP address.
- No other Modbus client on the inverter: a Sungrow takes very few at once.

## Installation

1. In Gladys, open **Integrations → Install from GitHub** and enter
   `https://github.com/guim31/gladys-sungrow-modbus` (or install it from the
   store once it is listed).
2. In the **Configuration** tab, enter the IP address of the WiNet-S dongle
   and save. **Test the connection** shows what was found.
3. In the **Discovery** tab, add the inverter and its battery: only added
   devices are refreshed.
4. Add the **Sungrow energy** widget to a dashboard, and use the triggers and
   the action in your scenes.

## How it works

- At start and on every configuration change, the identity block (input
  registers 4990-5001 of Sungrow's documents) gives the serial number and the
  device type code: hybrid or SG, and the model. A hybrid has a battery when
  its battery health or voltage reads; an SG has a meter when its meter
  counters do. The layout is kept in `/data`, so the devices are published
  again after a restart even if the inverter is silent.
- Every refresh interval (10 s to 5 min, 30 s by default), the container's
  own timer reads two blocks on a hybrid (5003-5021 and 13000-13047), one to
  three on an SG. Only the changed states are published, with a heartbeat
  every 6 hours. A lifetime counter that reads lower than before is skipped.
- One Modbus connection, kept open; a busy answer or a reset is retried once.
- The direction of the battery power comes from the power flow bits of
  register 13001, as Sungrow documents it.
- Local network only: no quota.

## Limits

- One inverter per installation of the integration.
- Read-only.
- The SG meter block was only tested with simulated values (no published
  capture of an SG with a meter).
- The fault trigger follows the inverter state (fault, communication fault),
  not the detailed fault codes.

## Development

```bash
npm ci
npm run format:check && npm run lint && npm test
npx -y github:GladysAssistant/integration-store --skip-image-check .
```

See [`CLAUDE.md`](CLAUDE.md) for the architecture and the pitfalls.

## Credits

- Register map, model table, state codes and the register captures of real
  inverters (`test/fixtures/sungrow/`, serial numbers invented) from
  [mkaiser/Sungrow-SHx-Inverter-Modbus-Home-Assistant](https://github.com/mkaiser/Sungrow-SHx-Inverter-Modbus-Home-Assistant)
  (MIT, Copyright (c) 2025 Martin Kaiser), and from the users who published
  their diagnoses there.
- Modbus client and fake Modbus server from
  [guim31/gladys-kaco](https://github.com/guim31/gladys-kaco) and
  [guim31/gladys-modbus](https://github.com/guim31/gladys-modbus).
- Logo on the cover: Sungrow (trademark of its owner), from
  [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Sungrow_Power_Supply.svg)
  (public domain there), originally published by Sungrow Power Supply.

## License

[Apache-2.0](LICENSE).
