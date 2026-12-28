# Visual guides and BIOS simulator

Live at <https://vttc08.github.io/BKHD-1744NP-12/>

- `teardown/`: opening the G31F case and reaching the BIOS chip
- `ch341a/`: connecting a CH341A programmer and clip, checking the contact, reading and writing the chip
- `bios-simulator/`: the stock and unlocked Setup menus of this board, to click through without flashing

They are plain web pages. Browsers block the two guides when opened as local files, so serve the folder yourself if you want them offline:

```bash
cd docs && python3 -m http.server 8000      # then open http://localhost:8000
```

The 3D models load Three.js from cdn.jsdelivr.net. The simulator loads nothing from outside.

The fonts have their own licences, not this repo's MIT licence: WebPlus IBM VGA 9x16 by VileR is CC BY-SA 4.0 and Manrope is under the SIL Open Font License.
