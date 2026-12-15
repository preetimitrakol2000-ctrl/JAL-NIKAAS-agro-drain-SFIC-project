# Jal-Nikaas: Agro-Drain

Smart agricultural field drainage and waterlogging early-alert prototype for Eastern India.
Two interfaces: a farmer view (colour status, voice advice, Bengali / Hindi / English)
and a Gram Panchayat officer dashboard (monitoring, GIS map, alerts, work orders).

The dashboard uses simulated demo readings by default. It can also receive live
two-sensor readings from the Raspberry Pi 5; see
[`raspberry_pi/README.md`](raspberry_pi/README.md) for setup.
Configure `PI_TELEMETRY_API_KEY` on the website server and the Pi before sending
readings; both Pi upload endpoints require the same bearer token.

## Run locally

Prerequisites: Node.js 20 or newer.

1. Install dependencies: `npm install`
2. Start the app: `npm run dev`
3. Open http://localhost:3000

Maps use Leaflet with free, keyless map tiles (OpenStreetMap, OpenTopoMap, Esri). The map background needs an internet connection.

## Presenter mode (for demos)

Open http://localhost:3000/?demo=1 (or add #demo to the address), or press **Shift + D**, to show the presenter panel.
It sets the selected area's readings so the screen changes live:

| Key | Button | Result |
|---|---|---|
| 1 | All clear | Field drains normally (green) |
| 2 | Rising water | Water above caution level (amber) |
| 3 | Backflow | Canal higher than field (red) |
| 4 | Flood | Above the 75 cm danger level (red) |
| 0 | Reset | Back to the starting sample data |

## Checks

- `npm run lint` type-checks the code
- `npm test` runs the risk-engine tests
