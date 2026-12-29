/**
 * The paint-pen signature on the back of the tool crib. It is drawn here, stroke by stroke, so the
 * lettering is the same on every classroom computer. Only the live view has it: the film never does.
 */
export const SIGNATURE = 'Jared Vogler wuz here 12/7/2026';
/** Where it is written: the crib's outer panel, facing away from the work. Metres. */
export const SIGNATURE_AT = { x: -27.9925, y: 1.36, z: 6.64, w: 0.8, h: 0.35 };

const GLYPHS = {
  J: 'M2 1 L10 0 M8 1 Q9 22 1 13',
  a: 'M9 6 C2 2 -2 19 3 15 L9 7 L9 16',
  r: 'M1 6 L1 16 Q5 4 9 6',
  e: 'M1 12 Q13 8 7 5 C0 4 -3 22 10 14',
  d: 'M9 8 C5 0 -4 18 4 15 Q9 12 10 0 L9 16',
  V: 'M0 1 L4 16 L11 0',
  o: 'M5 5 C-1 5 -1 17 5 16 C11 15 11 4 5 5',
  g: 'M9 7 C1 0 -3 20 4 15 L9 7 Q10 27 0 20',
  l: 'M3 1 Q0 19 7 15',
  w: 'M0 6 L2 16 L6 9 L8 16 L12 6',
  u: 'M1 6 Q0 24 9 7 L9 16',
  z: 'M1 7 L10 6 L1 16 L11 15',
  h: 'M2 0 L1 16 Q9 -2 9 16',
  0: 'M6 1 C-1 1 -1 17 5 16 C12 16 11 1 6 1',
  1: 'M1 5 L6 1 L6 16',
  2: 'M1 5 C5 -5 18 1 1 16 L11 15',
  6: 'M9 1 C-2 8 -1 17 6 16 C13 14 10 5 2 10',
  7: 'M1 2 L11 1 L4 16',
  '/': 'M10 0 L1 18',
};

export function drawSignature() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 448;
  const g = c.getContext('2d');
  g.lineJoin = g.lineCap = 'round';
  function write(str, x, y, scale, color) {
    g.save();
    g.translate(x, y);
    g.transform(scale, -0.045 * scale, -0.16 * scale, scale, 0, 0);
    g.strokeStyle = color;
    g.lineWidth = 1.9;
    [...str].forEach((char, i) => {
      if (char !== ' ') {
        g.save();
        g.rotate(Math.sin(i * 2.1) * 0.06);
        g.stroke(new Path2D(GLYPHS[char]));
        g.restore();
      }
      g.translate(char === ' ' ? 9 : 13, Math.sin(i * 4) * 0.9);
    });
    g.restore();
  }
  const [name, rest] = SIGNATURE.split(' wuz ');
  write(name, 66, 68, 6.05, '#22203c');
  write(`wuz ${rest}`, 67, 254, 4.04, '#112338');
  g.strokeStyle = '#8c3321';
  g.lineWidth = 9;
  g.beginPath();
  g.moveTo(228, 392);
  g.quadraticCurveTo(457, 350, 948, 354);
  g.stroke();
  return c;
}
