/**
 * Video frame capture currently uses the browser's native video + canvas APIs.
 * Card/unit/tower recognition is intentionally not fabricated: a trained,
 * validated detection model must be supplied before automatic labels are shown.
 */
export type VisionCapability = {
  frameExtraction: 'available';
  cardRecognition: 'not-configured';
  unitRecognition: 'not-configured';
  towerRecognition: 'not-configured';
  elixirRecognition: 'not-configured';
};

export const visionCapability: VisionCapability = {
  frameExtraction: 'available',
  cardRecognition: 'not-configured',
  unitRecognition: 'not-configured',
  towerRecognition: 'not-configured',
  elixirRecognition: 'not-configured'
};
