# Visual guides

- `teardown/`: opening the G31F case and reaching the BIOS chip
- `ch341a/`: connecting a CH341A programmer and clip, checking the contact, reading and writing the chip

They are plain web pages, but browsers block them when opened as local files. Either turn on GitHub Pages for this folder (Settings > Pages > branch `main`, folder `/docs`), or serve it yourself:

```bash
cd docs && python3 -m http.server 8000      # then open http://localhost:8000
```

The 3D models load Three.js from cdn.jsdelivr.net.
