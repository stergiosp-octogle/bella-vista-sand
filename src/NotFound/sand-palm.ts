// The palm's shadow over the beach (SandElement), drawn once on a canvas: a crown of fronds seen from above, each a
// curved rib with narrow leaflets either side, so its mipmaps blur it into a soft shadow.

const FRONDS = 11;
const LEAFLETS = 30;

// A fixed sequence, so the same palm stands over every visit.
function seeded(seed: number) {
  let state = seed;

  return () => {
    state = (state * 16807) % 2147483647;

    return state / 2147483647;
  };
}

export function palmShadow(size = 1024): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d") as CanvasRenderingContext2D;
  const random = seeded(73);
  const crown = { x: size * 0.72, y: size * 0.28 };

  canvas.width = size;
  canvas.height = size;
  context.fillStyle = "#000";
  context.strokeStyle = "#000";
  context.lineCap = "round";

  for (let frond = 0; frond < FRONDS; frond++) {
    const angle = (frond / FRONDS) * Math.PI * 2 + random() * 0.4;
    const length = size * (0.3 + random() * 0.16);
    const bend = (random() - 0.5) * 0.9;
    const rib = (t: number) => {
      const turn = angle + bend * t * t;

      return { x: crown.x + Math.cos(turn) * length * t, y: crown.y + Math.sin(turn) * length * t };
    };

    context.lineWidth = size * 0.006;
    context.beginPath();

    for (let step = 0; step <= 24; step++) {
      const point = rib(step / 24);

      if (step === 0) {
        context.moveTo(point.x, point.y);
      } else {
        context.lineTo(point.x, point.y);
      }
    }

    context.stroke();

    for (let leaflet = 2; leaflet < LEAFLETS; leaflet++) {
      const t = leaflet / LEAFLETS;
      const base = rib(t);
      const ahead = rib(Math.min(1, t + 0.01));
      const heading = Math.atan2(ahead.y - base.y, ahead.x - base.x);
      const reach = length * 0.2 * Math.sin(Math.PI * Math.min(1, t * 1.15)) * (0.75 + random() * 0.4);

      for (const side of [-1, 1]) {
        const spread = heading + side * (0.7 + random() * 0.35);
        const tip = { x: base.x + Math.cos(spread) * reach, y: base.y + Math.sin(spread) * reach };
        const width = size * 0.007 * (1 - t * 0.5);

        context.beginPath();
        context.moveTo(base.x, base.y);
        context.quadraticCurveTo(
          (base.x + tip.x) / 2 + Math.cos(spread + side * 1.4) * width * 2,
          (base.y + tip.y) / 2 + Math.sin(spread + side * 1.4) * width * 2,
          tip.x,
          tip.y
        );
        context.lineWidth = width;
        context.stroke();
      }
    }
  }

  return canvas;
}
