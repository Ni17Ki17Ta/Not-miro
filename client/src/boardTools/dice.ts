import { diceDuration, reducedDiceDuration } from '../../../server/src/socket/gameTiming';
import type { Widget } from '../../../server/src/socket/widgetSchema';

type Dice = Extract<Widget, { kind: 'dice' }>;
type Vector = [number, number, number];
const tau = 2 * Math.PI;
const normals: Vector[] = [
  [0, 0, 1],
  [1, 0, 0],
  [0, -1, 0],
  [0, 1, 0],
  [-1, 0, 0],
  [0, 0, -1],
];
const poses: Vector[] = [
  [0, 0, 0],
  [0, -Math.PI / 2, 0],
  [-Math.PI / 2, 0, 0],
  [Math.PI / 2, 0, 0],
  [0, Math.PI / 2, 0],
  [0, Math.PI, 0],
];
const dots = [
  [[0, 0]],
  [
    [-1, -1],
    [1, 1],
  ],
  [
    [-1, -1],
    [0, 0],
    [1, 1],
  ],
  [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ],
  [
    [-1, -1],
    [1, -1],
    [0, 0],
    [-1, 1],
    [1, 1],
  ],
  [
    [-1, -1],
    [1, -1],
    [-1, 0],
    [1, 0],
    [-1, 1],
    [1, 1],
  ],
];
export const diceMotionDuration = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
    ? reducedDiceDuration
    : diceDuration;
function rotate([x, y, z]: Vector, [rx, ry, rz]: Vector): Vector {
  const cy = Math.cos(rx),
    sy = Math.sin(rx),
    cx = Math.cos(ry),
    sx = Math.sin(ry),
    cz = Math.cos(rz),
    sz = Math.sin(rz);
  const a = y * cy - z * sy,
    b = y * sy + z * cy;
  const c = x * cx + b * sx,
    d = -x * sx + b * cx;
  return [c * cz - a * sz, c * sz + a * cz, d];
}
export function paintDice(
  ctx: CanvasRenderingContext2D,
  dice: Dice,
  w: number,
  h: number,
  fill: string,
) {
  const reduced = diceMotionDuration() === reducedDiceDuration;
  const front = (value: number) => (dice.sides === 6 ? Math.max(1, Math.min(6, value)) - 1 : 0);
  const start = poses[front(dice.previousResult ?? dice.result)],
    end = poses[front(dice.result)];
  const t = Math.max(0, Math.min(1, (Date.now() - dice.rolledAt) / diceMotionDuration()));
  const ease = 1 - (1 - t) ** 3;
  const turn: Vector = [0, 1, 2].map(
    (axis) =>
      start[axis] + ease * (end[axis] - start[axis] + (reduced ? 0 : tau * (axis === 2 ? 1 : 2))),
  ) as Vector;
  const orient = (p: Vector) => rotate(rotate(p, turn), [-0.37, 0.46, -0.08]);
  const unit = Math.min(w, h) * 0.283;
  const project = (p: Vector) => {
    const [x, y, z] = orient(p),
      scale = (unit * 8) / (8 - z);
    return { x: w / 2 + x * scale, y: h / 2 + y * scale };
  };
  ctx.save();
  for (const [index, normal] of normals.entries()) {
    const n = orient(normal);
    if (n[2] <= 0.12) continue;
    const u: Vector = normal[0] ? [0, 0, 1] : [1, 0, 0];
    const v: Vector = normal[1] ? [0, 0, 1] : [0, 1, 0];
    const point = (a: number, b: number) =>
      project(normal.map((value, i) => value + a * u[i] + b * v[i]) as Vector);
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    const rounded = (a: number, b: number) => point(a, b);
    ctx.beginPath();
    for (const [i, [a, b]] of corners.entries()) {
      const [x, y] = corners[(i + 3) % 4],
        [xx, yy] = corners[(i + 1) % 4];
      const first = rounded(a + (x - a) * 0.1, b + (y - b) * 0.1),
        last = rounded(a + (xx - a) * 0.1, b + (yy - b) * 0.1),
        corner = point(a, b);
      if (i === 0) ctx.moveTo(first.x, first.y);
      else ctx.lineTo(first.x, first.y);
      ctx.quadraticCurveTo(corner.x, corner.y, last.x, last.y);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.fillStyle = 'rgba(25,27,17,' + 0.34 * (1 - n[2]) + ')';
    ctx.fill();
    ctx.strokeStyle = '#28271e45';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#fffcf2';
    if (dice.sides !== 6) {
      if (index !== 0) continue;
      const p = point(0, 0);
      ctx.font = '700 ' + Math.max(8, unit * 0.85) + 'px Arial';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(t < 1 ? (dice.previousResult ?? dice.result) : dice.result), p.x, p.y);
      continue;
    }
    for (const [a, b] of dots[index]) {
      ctx.beginPath();
      for (let i = 0; i < 16; i++) {
        const angle = (i * tau) / 16,
          p = point(a * 0.48 + Math.cos(angle) * 0.14, b * 0.48 + Math.sin(angle) * 0.14);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}
