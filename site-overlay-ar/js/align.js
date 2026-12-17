// Two-point alignment on a level floor. Pure maths, no DOM, so it runs in Node tests.
// Model points mA, mB and real points rA, rB are {x,y,z}, Y up, metres.
// Returns yaw (radians, about +Y, same sense as three.js rotation.y), the position for the
// model root, and checks: model distance, real distance, scale error (cm) and height gap (cm).

export function headingXZ(v) { return Math.atan2(-v.z, v.x); }

export function rotateY(p, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { x: p.x * c + p.z * s, y: p.y, z: -p.x * s + p.z * c };
}

export function solveTwoPoint(mA, mB, rA, rB) {
  const dm = { x: mB.x - mA.x, y: 0, z: mB.z - mA.z };
  const dr = { x: rB.x - rA.x, y: 0, z: rB.z - rA.z };
  const lenM = Math.hypot(dm.x, dm.z), lenR = Math.hypot(dr.x, dr.z);
  if (lenM < 0.05 || lenR < 0.05) throw new Error('Points A and B are too close together.');
  let yaw = headingXZ(dr) - headingXZ(dm);
  yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  // Use the midpoint of both pairs so a tap error is shared between A and B.
  const mMid = { x: (mA.x + mB.x) / 2, y: (mA.y + mB.y) / 2, z: (mA.z + mB.z) / 2 };
  const rMid = { x: (rA.x + rB.x) / 2, y: (rA.y + rB.y) / 2, z: (rA.z + rB.z) / 2 };
  const m = rotateY(mMid, yaw);
  const position = { x: rMid.x - m.x, y: rMid.y - m.y, z: rMid.z - m.z };
  return {
    yaw, position,
    modelDistance: lenM, realDistance: lenR,
    scaleErrorCm: (lenR - lenM) * 100,
    heightGapCm: (rB.y - rA.y) * 100,
  };
}

// Apply root transform (yaw + position) to a model-space point.
export function modelToWorld(p, yaw, position) {
  const r = rotateY(p, yaw);
  return { x: r.x + position.x, y: r.y + position.y, z: r.z + position.z };
}
