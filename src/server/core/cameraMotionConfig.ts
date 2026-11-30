export const CAMERA_MOTION_THRESHOLD = { min: 1, max: 50, default: 5 } as const;
export const MAX_CAMERA_MOTION_ZONES = 8;

/** Rectangle in whole percentages of the unmirrored camera frame, from the top-left. */
export interface CameraMotionZone {
  x: number;
  y: number;
  width: number;
  height: number;
}
