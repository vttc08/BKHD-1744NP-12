# Visual guides and BIOS tools

Live at <https://vttc08.github.io/BKHD-1744NP-12/>

- `teardown/`: opening the G31F case and reaching the BIOS chip
- `ch341a/`: connecting a CH341A programmer and clip, checking the contact, reading and writing the chip
- `bios-builder/`: puts newer microcode into your own BIOS dump and shows the hidden menus, in the browser, [more](bios-builder/)
- `bios-simulator/`: the stock and unlocked Setup menus of this board, to click through without flashing

The bar on top of every page links them in the order you need them, its style is in `path.css`. You use `ch341a/` twice, to read the chip and later to write it. Both 3D guides can open at a step, eg. `ch341a/#8`.

These are plain web pages, but browsers block the two guides and the builder if you open them as local files. To use them offline, serve the folder:

```bash
cd docs && python3 -m http.server 8000      # then open http://localhost:8000
```

The 3D models still load Three.js from cdn.jsdelivr.net. The simulator and the builder load nothing from outside.

The fonts have their own licences, not this repo's MIT licence: WebPlus IBM VGA 9x16 by VileR is CC BY-SA 4.0 and Manrope is under the SIL Open Font License.
