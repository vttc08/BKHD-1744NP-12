# BKHD G31F Mini PC service guide

A 3D guide in eight steps for opening the G31F with the 1744NP-12-4L DDR4 motherboard and Intel Core i3-1215U. It's modelled after my own unit, so check the ports, board markings and cables on yours before you start.

## Use

- Press **Next step** to play the current step, or the back arrow to play it in reverse. Click a thumbnail to jump to a step. **Play guide** goes through all of them until you drag or click something.
- Drag to rotate. Scroll, pinch or use the zoom buttons. The circular arrow resets the camera and the eye toggles the labels.
- The left and right arrow keys change steps. The plus and minus keys zoom. R resets the camera, L toggles labels and Escape closes the notes. If your system is set to reduced motion, the guide follows that.
- Step 3 has separate instructions for RAM and M.2. **Show removal** shows how to release the module, and **Refit** puts it back. You don't have to remove the I/O shields for either.
- Step 7 has a close-up of U2 and my marked photo. Step 8 has notes for cleaning the CPU and putting it back together.

## About the model

- The four blue markers are the screws to remove on the current part. You remove four each from the bottom cover, the USB shield, the Ethernet shield and the motherboard. The four fan-cover screws stay in. The M.2 screw is separate.
- The memory-side view has USB at the top. After turning the board over, Ethernet is at the top. The eight-pin Winbond device next to U2 is on the left edge. Red marks its position.
- I based the model on my photos, a rotation video and the [G31F product photographs](https://bkminipc.com/product/g31f-1744np-4l/). The [BKHD motherboard reference](https://www.bkipc.com/en/product/BKHD-1744NP-12-4L.html) has more details of the layout.
- It's not to scale. Sizes, connectors, traces, small components and movements are approximate, and the RAM and SSD are generic.
- I left out the optional 2.5-inch SATA drive and its cables, so you can see what's under it. The fan cable and the extra holes drilled in my case are also not shown.
- The board photo is my own, resized and marked. The manufacturer's photos are not included.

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

For general instructions I used Kingston's [memory installation guidance](https://www.kingston.com/en/blog/pc-performance/upgrade-memory-storage-hp) and [M.2 guide](https://www.kingston.com/unitedkingdom/en/blog/personal-storage/install-m2-ssd), and iFixit's [thermal paste guide](https://www.ifixit.com/Guide/How+to+Apply+Thermal+Paste/744). The module setup follows the [Three.js installation guide](https://threejs.org/manual/en/installation.html).
