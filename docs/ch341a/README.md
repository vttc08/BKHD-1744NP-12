# CH341A flashing guide for the BKHD G31F

An eight-step Three.js guide to connecting a CH341A programmer, the blue SOP16-8-DIP8 REV4 board and a SOIC8 clip to the Winbond 25Q128JVSQ BIOS chip (U2) of the G31F, checking the connection with a multimeter, and flashing. It follows the photographed kit. Check the markings on your own parts before starting.


## Use

- Press **Next step** to play the current operation. Select a thumbnail to jump between steps. **Play guide** advances automatically. Dragging or manually navigating stops autoplay.
- Drag to rotate. Scroll, pinch or use the zoom buttons. The play button in the toolbar replays the current step from where the camera is. Use the circular arrow to reset the camera and the eye to toggle labels.
- The left and right arrow keys change steps. The plus and minus keys zoom. R resets the camera, L toggles labels and Escape closes the notes. The guide respects the system preference for reduced motion.
- **Pinout** shows the chip's eight pins. **Safety notes** lists what to do before starting.
- Steps 3, 5 and 7 are the three resistance checks. The meter beside the text shows OL until the probes touch, then the expected reading.
- Step 8 has the flashing commands and a short list of what to do when something fails.

## The steps

1. Overview of the kit.
2. Ribbon plug onto the blue board, with the red wire at the end printed 1 and 8.
3. Bare chip: about 1.45 kΩ between pins 4 and 8.
4. Clip onto the chip, with the red line over the pin 1 dot.
5. Underside of the blue board: about 1.4 kΩ between pins 4 and 8.
6. Blue board into the first four socket rows (25XX), printed 1 toward the lever, lever down.
7. Top of the blue board, seated in the programmer: about 1.4 kΩ between pads 4 and 8.
8. USB in, read twice, compare, write.

## Model and scope

- The resistance values are my readings on this board with the PC unplugged. Another board, or a different meter, can read differently. What matters is that the three readings are close to each other.
- Geometry, orientation and pin numbering follow my photos of the kit. Pin 1 of the blue board faces the socket lever, and the board sits in the four rows nearest the USB plug.
- The pinout is the standard one for the W25Q128JV in SOIC-8: 1 /CS, 2 DO, 3 /WP, 4 GND, 5 DI, 6 CLK, 7 /HOLD, 8 VCC.
- The flashing commands are for flashrom on Linux with the `ch341a_spi` programmer and the `W25Q128.V` chip definition. A full image is 16,777,216 bytes.
- The model is an illustrative reconstruction. Dimensions, small components, traces and motion paths are approximate. The board around U2 is a generic section, not a copy of the G31F layout.
- The photos in the notes are resized WebP copies of my originals.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page structure, icons and CDN import map |
| `style.css` | Responsive layout, labels, meter and pinout |
| `guide.js` | Steps, instructions, notes, controls and image fallback |
| `viewer.js` | Camera, lighting, the eight scenes and projected labels |
| `hardware.js` | Programmer, blue board, ribbon, clip, chip and probes |
| `parts.js` | Reusable geometry, materials and batching |
| `assets/` | Step images, kit photos, mark, Manrope variable font and license |

The module setup follows the [Three.js installation guide](https://threejs.org/manual/en/installation.html). flashrom is documented at [flashrom.org](https://www.flashrom.org/).
