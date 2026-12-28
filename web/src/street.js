// The seven shopfronts. box is the shutter opening in the 1920x1080 drawing, pole is where the line hangs.
const FRONTS = [
  { box: [126, 645, 193, 190], pole: [222, 545] },
  { box: [374, 618, 197, 200], pole: [480, 503] },
  { box: [616, 625, 203, 176], pole: [722, 531] },
  { box: [861, 608, 196, 182] },
  { box: [1113, 607, 198, 186], pole: [1334, 468] },
  { box: [1362, 664, 191, 164], pole: [1466, 572] },
  { box: [1610, 664, 191, 170], pole: [1716, 534] },
];
const LIFT = 46;
const tip = (i) => [FRONTS[i].pole[0], FRONTS[i].pole[1] - LIFT];

export function makeStreet(svg, img) {
  const lit = `${img}street-lit.webp`, shut = `${img}street-shut.webp`;
  svg.innerHTML = `<image href="${lit}" width="1920" height="1080"/>
    <svg y="1030" width="1920" height="50" viewBox="0 975 1920 50"><image href="${lit}" width="1920" height="1080"/></svg>
    ${FRONTS.map(() => `<svg class="shutter"><image href="${shut}" width="1920" height="1080"/></svg>`).join("")}
    <g class="lines"></g>`;
  const shutters = [...svg.querySelectorAll(".shutter")], lines = svg.querySelector(".lines");

  // down[i] is how far shutter i has fallen, 0 to 1. off lists shops that never offered to stay.
  return function paint(down, { off = [], fanBroken = false } = {}) {
    FRONTS.forEach(({ box: [x, y, w, h] }, i) => {
      const k = Math.max(0.001, down[i]);
      const at = { x, y, width: w, height: h * k, viewBox: `${x} ${y + h * (1 - k)} ${w} ${h * k}` };
      for (const name in at) shutters[i].setAttribute(name, at[name]);
      shutters[i].style.display = down[i] ? "" : "none";
    });
    const up = FRONTS.map((f, i) => i).filter((i) => FRONTS[i].pole && !off.includes(i));
    let g = up.map((i) => `<path class="pole" d="M${tip(i)}V${tip(i)[1] + LIFT + 6}"/>`).join("");
    for (let n = 1; n < up.length; n++) {
      const [ax, ay] = tip(up[n - 1]), [bx, by] = tip(up[n]);
      if (down[up[n - 1]] < 0.5 && down[up[n]] < 0.5) g += `<path class="cord" d="M${ax} ${ay}Q${(ax + bx) / 2} ${(ay + by) / 2 + 34} ${bx} ${by}"/>`;
    }
    for (const i of up) if (down[i] >= 0.5) g += `<path class="cord cut" d="M${tip(i)}q24 4 26 36"/>`;
    if (fanBroken) g += `<path class="cross" d="M1236 485l60 60m0 -60l-60 60"/><circle class="ring" cx="1266" cy="515" r="48"/>`;
    lines.innerHTML = g;
  };
}
