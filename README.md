# RTI webapp

relightCam in the browser: make, relight and drape RTI scans of textiles on a phone or a laptop. It is the web
version of the [relightCam iPhone app](https://github.com/MM3489/relightcam-ios) and opens the same scans.

Everything is calculated on the device itself. Photos and scans stay in the browser and are never uploaded.

## What works where

| | iPhone (Safari) | Android (Chrome) | Laptop (Chrome, Edge) |
|---|---|---|---|
| Scan with the light dome | no, use the iPhone app | yes, over USB MIDI | the laptop lights the LEDs, any phone takes the photos |
| Import photos, scans and `.lp` files | yes | yes | yes |
| Remove photos from a scan, or add them in between | yes | yes | yes |
| Even light, and joining scans of a cloth larger than the dome | yes | yes | yes |
| Light directions, calibration pallet, PTM/HSH, normal map | yes | yes | yes |
| Relightable image and 3D cloth | yes | yes | yes |
| AR | the cloth as a still 3D model | live, on phones with ARCore | no |
| Share, backup, use without a connection | yes | yes | yes |

Safari has no Web MIDI and gives a web page no control over exposure and focus. That is why an iPhone can't scan
with the dome here. How well an Android phone locks its camera differs per phone; the capture screen says what
could not be locked.

It needs Safari 16.4 or a recent Chrome, Edge or Firefox. **Safari deletes stored scans after 7 days without a
visit**, unless the page is on the Home Screen (Share › Add to Home Screen). Save a backup of scans you want to keep.

## From the iPhone app to here

In Files, open On My iPhone › relightCam › Projects, hold a scan and choose Compress. Import that `.zip` here.
A backup made here goes back the same way: unzip it into that folder.

## The dome on a laptop, the photos with any phone

For a phone that can't be connected to the dome. Connect the dome's Arduino to a laptop with a USB data cable, open the
site in Chrome or Edge and choose *Control the dome* on the start screen. The browser asks once to allow MIDI devices.

- **By hand:** Space or → lights the next LED, ← the previous one, Esc turns it off. Clicking an LED in the drawing lights
  that one. Take one photo per LED, starting with LED 1.
- **By itself:** every LED is on for the chosen time and a beep halfway says when to take the photo. The iPhone app
  keeps pace in *Manual* mode with the same time between photos and the same start timer, when both start together.

Bring the photos to the laptop as JPEG (Chrome can't open HEIC) and choose *Import the photos* there. Photo 1 gets the
light direction of LED 1, and so on. The messages are those in the iPhone app's `ios/docs/dome-midi.md`, so the sketch
on the Arduino stays the same.

## Remove or add photos

Open a scan and choose *View and edit photos*. Tap a photo to see it with its light, to leave it out of the RTI or to
delete it (with *Select* or Shift for several at once). The + on either side adds photos at that spot.

Every photo keeps the light it was taken with. In a dome scan an open place shows which LED has no photo; a photo
put there gets that LED's direction. Where no LED is open, the app asks which one lit the photo. In a scan with a
sphere, the light is found on the sphere in the new photos. New photos need the same proportions as the others,
and the camera must not have moved. Rebuild the RTI afterwards; the scan says so when it is out of date.

## Delete scans

*Your scans* on the start screen lists all scans. The bin on a scan deletes it after a question; *Select* does so for
several at once. A deleted scan can't be brought back, so save a backup first if you may need it.

## Cloth larger than the dome

Scan one piece, slide the cloth along and scan the next one. Neighbouring pieces must share about a third of the photo
and need the same zoom and height. On an Android phone *Scan the next piece* shows the previous piece faintly over the
camera picture. Elsewhere, import the photos of each piece. In the first scan, *Join with other scans* puts the pieces in
order, finds the edge of each one in the piece it lies against, and makes one RTI (`lib/join.js`).

A pattern that repeats fits in more than one place. The page says so, and you can then choose which way the cloth moved.

## Even light

In a small dome each LED lights the near side of the cloth more than the far side. Every RTI is evened out for that
(`lib/light.js`): from a scan of a plain, matt white sheet if there is one (*Use a white sheet*), otherwise worked out
from the photos themselves. RTIs made before this was added ask to be rebuilt; they can still be opened as they are.

## Put it online

There is no build step: the repository is the site.

1. Settings › Pages.
2. Source: *Deploy from a branch*. Branch: `main`, folder `/ (root)`. Save.
3. After a minute or two it is at <https://mm3489.github.io/RTI-webapp/>.

Doesn't it start? Choose the source again and save, or change something on `main`: both start a build.

Every change on `main` goes online by itself. The camera and MIDI only work over https, which Pages provides.

## Development

- `python3 -m http.server` in this folder, then open <http://localhost:8000>.
- `node --test` runs the tests (Node 22, nothing to install).
- `app.js` holds the routes, `ui/` the screens, `lib/` the calculations and `lib/cloth/` the 3D cloth.
- The look follows the assembly booklet of the dome: white pages, thin titles, blue for what is on or next. The plan of the
  dome in `lib/domeplan.js` has the same arms, joints and LED numbers as the booklet. Tools where you judge colour are neutral grey.
- New files must be added to the list in `sw.js`, or they are missing without a connection. A test checks this.

The built-in light file `assets/dome-60.lp` comes from the drawing of the dome, not from a measurement. Check it
once on the real dome: stand a pin upright in the middle with LED 1 on, and compare its shadow with the light plot.

## License

GPL-3.0-or-later, see [LICENSE](LICENSE). This is a changed version of
[relightCam for iOS](https://github.com/JoukeVerlinden/relightcam-ios) by Jouke Verlinden (University of Antwerp),
which ports parts of [relight](https://github.com/cnr-isti-vclab/relight) by CNR-ISTI. `openlime/` holds
[OpenLIME](https://github.com/cnr-isti-vclab/openlime) 1.2.6 (GPL-3.0), and `assets/fonts/` the typeface
[Inter](https://github.com/rsms/inter) (SIL Open Font License 1.1). All credits are in the app under How it works › Credits.
