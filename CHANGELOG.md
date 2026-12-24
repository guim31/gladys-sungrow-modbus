# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

### Added

- Sungrow SH hybrid and SG string inverters on the local network, over Modbus
  TCP through the WiNet-S dongle or the LAN port of the inverter: PV power,
  production today and in total, power drawn from and fed into the grid and
  their energy indexes, house consumption, inverter temperature and state.
- A battery device for the SH hybrids with a battery: level, charging and
  discharging power, energy charged and discharged, health, temperature.
- "Sungrow energy" dashboard widget: solar, house, battery and grid at a
  glance, today's production, 24-hour solar chart, state.
- Scene triggers: inverter goes into fault, inverter stops answering, inverter
  answers again; scene action "Read the Sungrow inverter".
- "Test the connection" action.
- Texts and documentation in English, French, German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-sungrow-modbus/commits/main
