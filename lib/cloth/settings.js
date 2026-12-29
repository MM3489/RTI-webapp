// Choices of the 3D cloth viewer, with the same names as in the iPhone app's project.json
// (ios/RelightCam/Core/ClothSettings.swift).

export const SUPPORTS = { board: 'Board', dressForm: 'Dress form', free: 'Free' };
export const FORMS = {
  modern: 'Modern form', panniers1770: '1770s, stays and panniers', corset1860: '1860s, corset and crinoline',
  bustle1880: '1880s, bustle', straight1920: '1920s, straight',
};
export const TILINGS = { off: 'Off', repeating: 'Repeat', mirrored: 'Mirror repeat' };
export const LIGHT_MODES = { lamp: 'Lamp', headlamp: 'Headlamp', orbit: 'Orbit' };
export const TILT_MODES = { off: 'Off', room: 'Room', walkAround: 'Walk around' };

/**
 * Fabric presets. Relaxation values are dimensionless per-substep compliances (0 = rigid), so behaviour
 * does not depend on grid resolution or mass. bendingLength is Peirce's cantilever length c (metres);
 * bendingCalibration makes the Peirce test (overhang 2c → ≈ 41.5° droop) hold.
 */
export const MATERIALS = {
  silk: { title: 'Silk', density: 0.05, thread: 0.0005, bias: 0.08, bendingLength: 0.012, bendingCalibration: 1.0, friction: 0.25, thickness: 0.0015, damping: 0.6 },
  linen: { title: 'Linen', density: 0.18, thread: 0.0003, bias: 0.02, bendingLength: 0.030, bendingCalibration: 0.22, friction: 0.4, thickness: 0.002, damping: 0.9 },
  wool: { title: 'Wool', density: 0.30, thread: 0.0004, bias: 0.04, bendingLength: 0.025, bendingCalibration: 0.22, friction: 0.55, thickness: 0.003, damping: 1.0 },
  tapestry: { title: 'Tapestry', density: 0.80, thread: 0.0001, bias: 0.004, bendingLength: 0.070, bendingCalibration: 0.62, friction: 0.6, thickness: 0.005, damping: 1.4 },
};
export const bendingRigidity = (m) => m.density * 9.81 * m.bendingLength ** 3 * m.bendingCalibration;

export const defaultCloth = () => ({
  support: 'board', material: 'linen', form: 'modern', grainAngle: 0, tiling: 'off', panelWidth: 1.0, panelHeight: 1.1,
  repeatRect: [0, 0, 1, 1], selfCollision: true, showGrainline: false, lightMode: 'lamp', tiltMode: 'off',
  lightAzimuth: 135, lightElevation: 40, pins: [], pinsKey: '',
});

export const sheenEnabled = (s) => s.sheen ?? s.material === 'silk';

/**
 * Lamp from the front-left above: in the dome's frame that's upper-left for upright supports and lower-left
 * (towards the viewer) for horizontal ones.
 */
export const defaultAzimuth = (support) => (support === 'dressForm' ? 225 : 135);

/** What decides the shape of the cloth: when this changes, the scene is made again. */
export const sceneKey = (s) => [s.support, s.material, s.form, s.grainAngle, s.tiling, s.panelWidth, s.panelHeight, s.selfCollision, s.sampleWidthOverride ?? 0].join('|');
