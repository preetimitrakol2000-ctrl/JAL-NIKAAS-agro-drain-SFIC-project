# Raspberry Pi 5 telemetry setup

The website's Express server accepts authenticated Pi readings at `POST /api/telemetry`.
The website and Pi must both be online; use the public HTTPS base URL of the running
website (not the Pi's local dashboard URL). The server keeps the latest reading in
memory, so it becomes available again after the Pi's next upload if the website restarts.

## Configure the website

Generate a long random secret (for example, with
`python3 -c "import secrets; print(secrets.token_urlsafe(32))"`). Set it as
`PI_TELEMETRY_API_KEY` in the website server's environment and use the same value
on the Pi. For local development, copy `.env.example` to `.env` and set the value.
For a deployed site, add it in the hosting provider's server environment, then
restart or redeploy. Both Pi upload endpoints require this bearer token. Do not put
the key in frontend code or commit a real key.

## Files to put on the Pi

Put all three Python files in the same folder:

1. `jalnikaas_base.py` — the current script, unchanged but renamed.
2. `jalnikaas.py` — rename `updated_jalnikaas.py` from this folder to this name.
3. `website_telemetry.py` — the upload helper from this folder.

The launcher loads the original monitor, preserving its sensors, local Flask dashboard,
alerts, and SQLite logging while sending readings to the website.

## Step-by-step Pi setup

1. Back up the current Pi script, then rename it from `jalnikaas.py` to
   `jalnikaas_base.py`.
2. Upload `updated_jalnikaas.py` and `website_telemetry.py` from this repository's
   `raspberry_pi` folder to the same folder on the Pi. Rename
   `updated_jalnikaas.py` to `jalnikaas.py`.
3. On Raspberry Pi OS, install `python3-rpi-lgpio` for the original script's
   `RPi.GPIO` import on Pi 5. Do not install legacy `RPi.GPIO` alongside it. Keep
   the original script's other dependencies, including Flask, installed.
4. Configure the website server with `PI_TELEMETRY_API_KEY` (a long random secret).
   Set the same secret in the Pi's `config.json`; keep that file private.
5. Add or merge these entries into the existing `config.json` beside
   `jalnikaas_base.py`. Preserve your existing sensor calibration and alert settings:

```json
{
  "website_url": "https://your-deployed-site.example",
  "website_api_key": "the-same-long-random-secret",
  "node_code": "JN-001",
  "website_upload_interval_s": 5
}
```

The website URL must be the public HTTPS address of the website, not the Pi's local
dashboard address. The API accepts `JN-001` through `JN-012`; `JN-001` is the default
for this two-sensor unit.

6. Test without hardware using `python3 jalnikaas.py --sim`, then run normally with
   `python3 jalnikaas.py`.
7. In the website's **Officer → Live Monitoring** view, select the configured node.
   It should show **Pi connected**, live levels, alerts, and the last received time.
   Data older than 30 seconds is marked stale.

## Alternative: direct bench bridge

For the HC-SR04 bench rig, `scripts/pi_bench_bridge.py` posts directly to the
authenticated bench endpoint. Set the same `PI_TELEMETRY_API_KEY` in the Pi's
environment and pass the website's full endpoint URL:

```sh
export PI_TELEMETRY_API_KEY="the-same-long-random-secret"
python3 scripts/pi_bench_bridge.py \
  --url https://your-deployed-site.example/api/telemetry/bench --node N1
```

For local development, use
`http://localhost:3000/api/telemetry/bench`. Network URLs must use HTTPS. The bridge
also accepts `JAL_NIKAAS_BENCH_URL` in place of `--url`; it reports HTTP errors such
as `401` (wrong/missing key) or `503` (website key not configured).

The Pi's local dashboard remains at `http://<pi-ip>:5000`. Network connections require
HTTPS; plain HTTP is allowed only for localhost testing.
