# Long Duplex Listening

Static listening page: how full-duplex speech models' voices change over a
60-minute conversation (Moshi, PersonaPlex, MiniCPM-o 4.5, Lychee-FD; Baseline,
IAP, DRP, IAP+DRP, IAP+DRP+).

Each clip is the 15 s with the most model speech within four minutes of the
time point (model channel only). Ratings stay in the listener's browser and can
be exported as CSV.

Local preview:

```bash
python -m http.server 8130 --directory .
```

Rebuild clips and `data.json` from the parent project:

```bash
.venv_raon/bin/python collapse_listening/build_site.py
```
