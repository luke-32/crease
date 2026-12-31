# Crease: notes

App for designing goalie mask stickers in 3D and printing them flat at real size.
For my own mask: CCM XF, size M. Last updated: 31 December 2026.

**Open it:** http://localhost:4184 (best, saves your design) or double-click `index.html`.

## What it can do

**Mask**
- [x] 3D mask traced from reference images (not my CCM XF yet, size is assumed)
- [x] Eight edge-to-edge parts: forehead, crown, temples, sides, chin, back plate
- [x] Shows how much the vinyl has to stretch on each part

**Separate panels**
- [x] One image per part: move, resize, rotate, flip, copy to the other side
- [x] Change the cut shape with handles, add your own stickers
- [x] Tick only the parts you want to print

**Full mask**
- [x] One design over the whole mask, made of several images
- [x] Images keep their shape on the mask ("True on mask"), with a switch per image
- [x] Drag images directly on the 3D mask
- [x] "Cover mask" for backgrounds

**Both modes**
- [x] Transparent base
- [x] Cut around artwork, with a 0-10 mm margin
- [x] Automatic saving in the browser, and "Start over"
- [x] Print PDF: real size, cut lines, 3 mm bleed, 100 mm test line
- [x] SVG export

## What's next

Order is a suggestion, change it as you like.

1. [ ] **Put it online:** Vercel + private GitHub repository. Project and `/publish` skill are ready; still needs the GitHub repository, its key and the Vercel import
2. [ ] **Polish for phones**, since people will open the link there
3. [ ] **Paper test:** print one page at 100% and measure the 100 mm line
4. [ ] **Fit pages together:** several small stickers on one A4 instead of one page each
5. [ ] **Remove the 2-second pause** when dropping an image that overlaps another
6. [ ] **My real mask (CCM XF, M):** straight-on photos of side, front, top and back, plus height, width and depth in mm. For the best fit: 60-150 photos for a 3D scan
7. [ ] **Relief cuts** for the forehead, crown and back plate (after the real mask is in)
8. [ ] **Vinyl test** on the real mask

**Ideas, not decided**
- [ ] Text, shapes and a duplicate button in Full mask
- [ ] Save a design as a file, for backup or another computer
- [ ] Skip empty panels in the PDF when not cutting around artwork

## Known limits

- The mask is not measured, so don't cut vinyl for the real one yet.
- Nothing has been printed or cut for real so far.
- Forehead, crown and back plate are too curved to lie flat in one piece.
- Images on the forehead bend the most: about 8% at 8 cm, 20% at 12 cm.
- Designs are saved per browser and address. Clearing browser data deletes them.
- The file preview in the Claude pane can't save designs.
- Help text overlaps the mask a little on phones.

## For changes in the code

Edit the files in `src/`, then run `python3 build.py`. Don't edit `index.html`, it gets overwritten.

Online, Vercel publishes only `index.html` and `icon.png` (see `vercel.json`). Publish with the `/publish` skill: it builds, checks, uploads to GitHub and confirms the live page.
