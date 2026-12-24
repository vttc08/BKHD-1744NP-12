# BKHD G31F Mini PC service guide

An eight-step Three.js guide for the G31F with the 1744NP-12-4L DDR4 motherboard and Intel Core i3-1215U. It follows the photographed unit. Check the port layout, board markings and cable routing on your own unit before starting.


## Use

- Press **Next step** to animate the current operation. The back arrow reverses the transition. Select a thumbnail to jump between sections. **Play guide** advances automatically. Dragging or manually navigating stops autoplay.
- Drag to rotate. Scroll, pinch or use the zoom buttons. Use the circular arrow to reset the camera and the eye to toggle annotations.
- The left and right arrow keys change steps. The plus and minus keys zoom. R resets the camera, L toggles labels and Escape closes the notes. The guide respects the system preference for reduced motion.
- Step 3 includes individual RAM and M.2 instructions. **Show removal** demonstrates releasing the selected module, and **Refit** reverses it. Neither upgrade requires removing the I/O shields.
- Step 7 includes a close-up of U2 and the marked reference photo. Step 8 includes CPU cleaning and reassembly notes.

## Model and scope

- The four blue markers identify the screws to remove on the current part. The sequence uses four bottom-cover screws, four USB shield screws, four Ethernet shield screws and four motherboard screws. The four fan-cover screws stay installed. The M.2 screw is separate.
- The memory-side view has USB at the top. After turning the board over, Ethernet is at the top. The eight-pin Winbond device next to U2 is on the left edge. Red marks its position.
- Geometry and camera positions are based on my photos, a rotation video and the [G31F product photographs](https://bkminipc.com/product/g31f-1744np-4l/). The [BKHD motherboard reference](https://www.bkipc.com/en/product/BKHD-1744NP-12-4L.html) supplies additional layout details.
- The model is an illustrative reconstruction. Dimensions, connectors, traces, small components and motion paths are approximate. The guide uses generic RAM and M.2 storage. The optional 2.5-inch SATA drive and its leads are omitted to show the components beneath. The extra holes drilled in my case are omitted. The fan connector is represented, but its cable is omitted for clarity.
- The board reference image is a resized WebP copy of my annotated photo. The other originals and the manufacturer's photographs are not included in the site.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page structure, icons and CDN import map |
| `style.css` | Responsive layout and labels |
| `guide.js` | Steps, instructions, controls, dialogs and image fallback |
| `viewer.js` | Camera, lighting, animations and projected markers |
| `parts.js` | Reusable geometry, fasteners, materials and batching |
| `chassis.js` | Case, cooling section, ports and removable shields |
| `board.js` | Circuit board, RAM, SSD, BIOS chip and CPU |
| `assets/` | Images, mark, Manrope variable font and license |

The hardware steps follow the supplied unit. General service references include Kingston’s [memory installation guidance](https://www.kingston.com/en/blog/pc-performance/upgrade-memory-storage-hp) and [M.2 guide](https://www.kingston.com/unitedkingdom/en/blog/personal-storage/install-m2-ssd), plus iFixit’s [thermal paste guide](https://www.ifixit.com/Guide/How+to+Apply+Thermal+Paste/744). The module setup follows the [Three.js installation guide](https://threejs.org/manual/en/installation.html).
