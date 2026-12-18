# Browser tests

Headless Microsoft Edge driven through the DevTools protocol (no npm packages needed, Node 22+).

```
python -m http.server 8000          # in the project folder, keep running
node tests/smoke.mjs                # every page loads, no JavaScript errors
node tests/flows.mjs                # LoL, team, TFT, Dota interactions
node tests/flows2.mjs               # Valorant / CS2 draft → match plan → map planner → share link
node tests/battle.mjs               # TFT battle simulator: units, stars, items, drag, replay, 300 fights
```
Edge path is set in `cdp.mjs`. Tests use their own temporary browser profile.
