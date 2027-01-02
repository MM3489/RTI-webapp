import { h, icon, section, hint } from './dom.js';

const row = (i, text) => h('li', null, icon(i), h('span', null, text));
const a = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);

export function help() {
  return { title: 'How it works', over: 'Guide', sub: 'From photos with a moving light to a textile you can relight.', back: '', el: h('div', { cls: 'page text' },
    section('Where to scan', h('ul', { cls: 'icons' },
      row('dome', 'With the light dome: the relightCam app on an iPhone, or this page in Chrome on Android. Safari can’t control the dome.'),
      row('sliders', 'With the dome on a laptop and any phone: Control the dome, on the start screen, lights the LEDs one by one while you take the photos.'),
      row('photos', 'On a laptop: import the photos of a scan made with any camera, one photo per light.'),
      row('import', 'From the iPhone app: share the RTI, or zip the project folder in Files (On My iPhone › relightCam › Projects). Then import the .zip here.'))),
    section('The dome on a laptop, the photos with any phone', h('p', null, 'For a phone that can’t be connected to the dome. Connect the dome to a laptop with a USB data cable, open this page there in Chrome or Edge and choose Control the dome.'),
      h('p', null, 'Press Space for the next LED and take one photo per LED, or let the LEDs go by themselves and take a photo at every beep. The relightCam app can keep pace: choose Manual there, with the same time between photos and the same start timer, and start both at the same moment. Then bring the photos to the laptop as JPEG and choose Import the photos: they get the light directions in the order of the LEDs.')),
    section('Without a dome', h('ul', { cls: 'icons' },
      row('camera', 'The camera on a tripod or copy stand, aimed at the object. It must not move.'),
      row('sphere', 'A shiny black sphere next to the object, in the same plane (a ball bearing, a black glass marble or a snooker ball).'),
      row('sun', 'A separate hand-held light: a torch, an LED panel or a second phone’s flashlight.')),
    h('ol', null, h('li', null, 'Darken the room. Frame the object and the sphere, set the focus and brightness with the light on, and tap Lock.'),
      h('li', null, 'Choose an interval (2 s is a good start) and press the red button.'),
      h('li', null, 'Between photos, move the light to a new spot at the same distance (roughly 3–4× the object size). Go all the way around at several heights, from low raking light (about 15°) to high (about 75°). 30–60 photos is plenty.'))),
    section('Calibration pallet (optional)', h('p', null, 'The pallet gives the RTI its real size and corrected colours. Push it into the dome and scan it once. In the scan, choose Mark the pallet, put L and R on the two checkered corners (50 mm apart) and tap Read pallet.'),
      h('p', null, 'Colours need a reference: import the measured values of the card (CIELAB, D50, 2°) as a .csv, or use one scan as the reference for the others. The second makes scans comparable, but says nothing about absolute colour.'),
      h('p', null, 'Then take the pallet out. Next scans can use the same calibration as long as the zoom and the height of the camera stay the same.')),
    section('Cloth larger than the dome', h('p', null, 'Scan one piece, slide the cloth along and scan the next piece. Neighbouring pieces must share about a third of the photo, the zoom must stay the same, and the cloth must lie flat. In the first scan, choose Join with other scans and add the pieces: relightCam finds the edge of each piece in the one before it and makes one RTI.'),
      h('p', null, 'When a pattern repeats, more than one place can fit. Then say which way the cloth moved, and lay it within a third of a repeat of the right place.')),
    section('Delete scans', h('p', null, 'Choose Your scans on the start screen, then the bin on a scan, or Select for several at once. A scan can’t be brought back after that, so save a backup first if you may need it.')),
    section('Even light', h('p', null, 'LEDs in a small dome light one side of the cloth more than the other. relightCam evens this out in every RTI, worked out from the photos. It does so more precisely with a scan of a plain, matt white sheet under the same LEDs and with the same zoom: choose Use a white sheet when you build the RTI.')),
    section('Remove or add photos', h('p', null, 'In a scan, choose View and edit photos. Tap a photo to see it with its light, leave it out of the RTI or delete it. Tap the + beside it to add photos at that spot; an open place shows which LED has no photo yet. Then rebuild the RTI.')),
    section('Process and view', h('p', null, 'Set the light directions, build the RTI, then explore it: drag to move the light, or drape the textile in the 3D cloth viewer.'),
      h('p', null, 'For the highest quality, export the photos with the .lp file and process them in RelightLab on a desktop.')),
    section('Your data', h('p', null, 'Everything is calculated on this device. Photos and scans are stored in this browser and never uploaded. Clearing the browser’s data removes them, so save a backup of scans you want to keep.')),
    section(null, h('a', { cls: 'btn', href: '#/credits' }, icon('file'), h('span', null, 'Credits and licenses')))) };
}

const credit = (name, by, what, license, url) => h('div', { cls: 'credit' }, h('strong', null, name), h('small', null, by), h('p', null, what), h('small', null, license, '. ', a(url, 'Website')));
const method = (topic, citation) => h('div', { cls: 'credit' }, h('strong', null, topic), h('p', null, citation));

export function credits() {
  return { title: 'Credits', over: 'Guide', sub: 'What relightCam is built on.', back: 'help', el: h('div', { cls: 'page text' },
    section(null, h('p', null, 'relightCam for the web is a port of ', a('https://github.com/JoukeVerlinden/relightcam-ios', 'relightCam for iOS'), ', developed by Jouke Verlinden at the University of Antwerp. It was changed in 2026: rewritten for the browser, with import of photos, a light file per scan and the calibration pallet.'),
      h('p', null, 'relightCam is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License, version 3 or later. It comes with ABSOLUTELY NO WARRANTY. ', a('LICENSE', 'Read the license'), ' or the ', a('https://github.com/MM3489/RTI-webapp', 'source code'), '.')),
    section('Built on',
      credit('relight', 'CNR-ISTI Visual Computing Lab', 'The capture-to-RTI pipeline that relightCam ports: highlight detection on the sphere, PTM and HSH fitting, and the web format.', 'Core LGPL-3.0, GPL-3.0 components', 'https://github.com/cnr-isti-vclab/relight'),
      credit('OpenLIME 1.2.6', 'CNR-ISTI Visual Computing Lab and CRS4 Visual and Data-intensive Computing Group', 'The web viewer included in RTI exports.', 'GPL-3.0', 'https://github.com/cnr-isti-vclab/openlime'),
      credit('Inter', 'The Inter Project Authors', 'The typeface of this app.', 'SIL Open Font License 1.1', 'https://github.com/rsms/inter')),
    section('Methods',
      method('Polynomial texture maps (PTM)', 'T. Malzbender, D. Gelb, H. Wolters. Polynomial texture maps. SIGGRAPH 2001.'),
      method('Hemispherical harmonics (HSH)', 'P. Gautron, J. Křivánek, S. Pattanaik, K. Bouatouch. A novel hemispherical basis for accurate and efficient rendering. EGSR 2004.'),
      method('Photometric stereo (normal maps)', 'R. J. Woodham. Photometric method for determining surface orientation from multiple images. Optical Engineering, 1980.'),
      method('Cloth simulation (XPBD, small steps)', 'M. Macklin, M. Müller, N. Chentanez. XPBD: position-based simulation of compliant constrained dynamics. MIG 2016. M. Macklin et al. Small steps in physics simulation. SCA 2019.'),
      method('Long-range attachments', 'T. Kim, N. Chentanez, M. Müller-Fischer. Long range attachments: a method to simulate inextensible clothing in computer games. SCA 2012.'),
      method('Fabric bending length', 'F. T. Peirce. The “handle” of cloth as a measurable quantity. Journal of the Textile Institute, 1930.')),
    hint('relightCam is not affiliated with CNR-ISTI.')) };
}
