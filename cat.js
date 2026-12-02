// FAT CAT: draws the cat as an SVG string. No user text ever goes into this SVG.
(() => {
  "use strict";

  const INK = "#24314A";

  const PALETTES = {
    orange: { label: "Ginger", base: "#F7A657", dark: "#DB7A2C", belly: "#FFE6C9", eye: "#3B2F3A" },
    gray:   { label: "Smokey", base: "#AEB3C6", dark: "#7E849C", belly: "#ECEEF5", eye: "#3B2F3A" },
    black:  { label: "Midnight", base: "#4B4556", dark: "#2E2936", belly: "#6E667C", eye: "#FFD45E" },
    white:  { label: "Snow", base: "#FFFBF5", dark: "#E6DCD0", belly: "#FFFFFF", eye: "#3B2F3A" },
    cream:  { label: "Biscuit", base: "#F4DDB6", dark: "#D7B47F", belly: "#FFF7E8", eye: "#3B2F3A" },
    pink:   { label: "Bubblegum", base: "#FFBCD3", dark: "#F08DB1", belly: "#FFE9F1", eye: "#3B2F3A" },
  };

  // bw/bh: body half-width/half-height, hrx: head half-width, sink: how far the head sinks into the body
  const SHAPES = {
    skinny: { bw: 30, bh: 46, hrx: 38, sink: -6 },
    fit:    { bw: 42, bh: 48, hrx: 42, sink: 0 },
    normal: { bw: 52, bh: 50, hrx: 44, sink: 4 },
    fat:    { bw: 68, bh: 54, hrx: 49, sink: 10 },
    chonky: { bw: 88, bh: 58, hrx: 55, sink: 16 },
  };

  const STAGES = {
    skinny: { label: "Skinny Cat", emoji: "🦴", color: "#8EC9FF",
      lines: ["I'm wasting away... a snack, maybe? 🥺", "Is this... hunger? Feed me, human.", "Too few calories! Eat something nice 🍙"] },
    fit: { label: "Fit Cat", emoji: "💪", color: "#7FD8BE",
      lines: ["Look at these abs! 💪", "Feline fine. Keep it up!", "I could catch a bird right now. Maybe two."] },
    normal: { label: "Normal Cat", emoji: "🐱", color: "#FFD66B",
      lines: ["Life is purrfect. 😺", "Just a regular cat, doing regular things.", "Log something! I want to know what we ate."] },
    fat: { label: "Fat Cat", emoji: "🍔", color: "#FFB672",
      lines: ["Did someone say second dinner? 🍔", "I'm not fat, I'm fluffy. (I'm fat.)", "A little walk wouldn't hurt... right? 🚶"] },
    chonky: { label: "CHONKY", emoji: "🐷", color: "#FF7B6B",
      lines: ["I am become CHONK. Walk me, human. 🐷", "Help. I can't see my paws anymore.", "The couch and I are one now. 🛋️"] },
  };

  const STAGE_ORDER = ["skinny", "fit", "normal", "fat", "chonky"];

  function catSVG(stage, fur) {
    const S = SHAPES[stage] || SHAPES.normal;
    const P = PALETTES[fur] || PALETTES.orange;
    const st = SHAPES[stage] ? stage : "normal";
    const cx = 120, ground = 205;
    const { bw, bh, hrx } = S;
    const hry = 40;
    const bodyCy = ground - bh;
    const bodyTop = ground - 2 * bh;
    const hcy = bodyTop - 14 + S.sink;
    const ex = hrx * 0.38, ey = hcy + 2;
    const o = `stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"`;

    // tail (behind everything)
    const bx = cx + bw * 0.82, by = ground - 14;
    const tailPath = `M${bx} ${by} C${bx + 38} ${by} ${bx + 44} ${by - 50} ${bx + 22} ${by - 64}`;
    const tail = `<g class="cat-tail" style="transform-origin:${bx}px ${by}px">
      <path d="${tailPath}" fill="none" stroke="${INK}" stroke-width="19" stroke-linecap="round"/>
      <path d="${tailPath}" fill="none" stroke="${P.base}" stroke-width="12" stroke-linecap="round"/>
    </g>`;

    // body
    let body = `<ellipse cx="${cx}" cy="${bodyCy}" rx="${bw}" ry="${bh}" fill="${P.base}" ${o}/>
      <ellipse cx="${cx}" cy="${bodyCy + bh * 0.2}" rx="${bw * 0.62}" ry="${bh * 0.62}" fill="${P.belly}"/>`;
    if (st === "skinny") {
      for (let i = 0; i < 3; i++) {
        const y = bodyCy + 6 + i * 9;
        body += `<path d="M${cx - 11} ${y} Q${cx} ${y + 5} ${cx + 11} ${y}" fill="none" stroke="${P.dark}" stroke-width="2.5" stroke-linecap="round"/>`;
      }
    }
    if (st === "fat" || st === "chonky") {
      body += `<path d="M${cx - 5} ${bodyCy + 14} q5 5 10 0" fill="none" stroke="${P.dark}" stroke-width="2.5" stroke-linecap="round"/>`;
    }
    const pawX = bw * 0.42;
    body += `<ellipse cx="${cx - pawX}" cy="${ground - 5}" rx="13" ry="8" fill="${P.base}" ${o}/>
      <ellipse cx="${cx + pawX}" cy="${ground - 5}" rx="13" ry="8" fill="${P.base}" ${o}/>`;

    // ears
    const ear = (side) => {
      const s = side;
      const p1 = [cx + s * hrx * 0.86, hcy - 12];
      const p2 = [cx + s * hrx * 0.64, hcy - 52];
      const p3 = [cx + s * hrx * 0.16, hcy - 34];
      const c = [(p1[0] + p2[0] + p3[0]) / 3, (p1[1] + p2[1] + p3[1]) / 3];
      const shrink = (p) => [c[0] + (p[0] - c[0]) * 0.5, c[1] + (p[1] - c[1]) * 0.5 + 3];
      const [q1, q2, q3] = [shrink(p1), shrink(p2), shrink(p3)];
      return `<path d="M${p1} L${p2} L${p3} Z" fill="${P.base}" ${o}/>
        <path d="M${q1} L${q2} L${q3} Z" fill="#FFB8A0"/>`;
    };

    // head
    let head = ear(-1) + ear(1) +
      `<ellipse cx="${cx}" cy="${hcy}" rx="${hrx}" ry="${hry}" fill="${P.base}" ${o}/>`;
    head += [[-10, 2], [0, 0], [10, -2]].map(([dx, tilt]) =>
      `<path d="M${cx + dx} ${hcy - hry + 1} l${tilt} 11" stroke="${P.dark}" stroke-width="4" stroke-linecap="round"/>`).join("");

    // face
    let face = "";
    face += `<ellipse cx="${cx - hrx * 0.62}" cy="${hcy + 15}" rx="7.5" ry="4.5" fill="#FFA98C" opacity=".55"/>
      <ellipse cx="${cx + hrx * 0.62}" cy="${hcy + 15}" rx="7.5" ry="4.5" fill="#FFA98C" opacity=".75"/>`;
    for (const s of [-1, 1]) {
      for (const k of [-1, 0, 1]) {
        face += `<path d="M${cx + s * (hrx - 16)} ${hcy + 15 + k * 4} L${cx + s * (hrx + 10)} ${hcy + 11 + k * 9}" stroke="${INK}" stroke-width="2" stroke-linecap="round" opacity=".55"/>`;
      }
    }
    const openEyes = (rx, ry, shines) => {
      let e = `<g class="cat-eyes" style="transform-origin:${cx}px ${ey}px">`;
      for (const s of [-1, 1]) {
        const x = cx + s * ex;
        e += `<ellipse cx="${x}" cy="${ey}" rx="${rx}" ry="${ry}" fill="${P.eye}"${P.eye !== "#3B2F3A" ? ` stroke="${INK}" stroke-width="2"` : ""}/>`;
        if (P.eye !== "#3B2F3A") e += `<ellipse cx="${x}" cy="${ey}" rx="${rx * 0.35}" ry="${ry * 0.8}" fill="#2B2233"/>`;
        e += `<circle cx="${x + 2}" cy="${ey - 3}" r="2.4" fill="#fff"/>`;
        if (shines > 1) e += `<circle cx="${x - 2.5}" cy="${ey + 3}" r="1.3" fill="#fff"/>`;
      }
      return e + "</g>";
    };
    const arcEyes = (dy) => [-1, 1].map((s) => {
      const x = cx + s * ex;
      return `<path d="M${x - 7} ${ey + 1} Q${x} ${ey + dy} ${x + 7} ${ey + 1}" fill="none" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>`;
    }).join("");
    const brows = (worried) => [-1, 1].map((s) => {
      const x = cx + s * ex;
      const inner = worried ? -18 : -12, outer = worried ? -12 : -17;
      return `<path d="M${x - s * 7} ${ey + outer} L${x + s * 5} ${ey + inner}" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`;
    }).join("");

    const nose = `<path d="M${cx - 5} ${hcy + 11} L${cx + 5} ${hcy + 11} L${cx} ${hcy + 16} Z" fill="#F59A86" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>`;
    const mouth3 = (w) => `<path d="M${cx - w} ${hcy + 19} Q${cx - w / 2} ${hcy + 25} ${cx} ${hcy + 19} Q${cx + w / 2} ${hcy + 25} ${cx + w} ${hcy + 19}" fill="none" stroke="${INK}" stroke-width="2.5" stroke-linecap="round"/>`;
    const openMouth = `<path d="M${cx - 10} ${hcy + 19} Q${cx} ${hcy + 33} ${cx + 10} ${hcy + 19} Z" fill="#8A3449" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M${cx - 5} ${hcy + 25} Q${cx} ${hcy + 22} ${cx + 5} ${hcy + 25} Q${cx} ${hcy + 30} ${cx - 5} ${hcy + 25}" fill="#FF8FA3"/>`;

    let extra = "";
    if (st === "skinny") {
      face += openEyes(7.5, 9.5, 2) + brows(true) + nose +
        `<path d="M${cx - 7} ${hcy + 25} Q${cx} ${hcy + 19} ${cx + 7} ${hcy + 25}" fill="none" stroke="${INK}" stroke-width="2.5" stroke-linecap="round"/>` +
        `<path d="M${cx - ex - 6} ${ey + 10} q4 7 0 10 q-4 -3 0 -10 Z" fill="#8EC9FF" stroke="${INK}" stroke-width="1.5"/>`;
    } else if (st === "fit") {
      face += openEyes(6, 8, 1) + brows(false) + nose + openMouth;
      extra += `<path d="M${cx - hrx + 3} ${hcy - 18} Q${cx} ${hcy - 58} ${cx + hrx - 3} ${hcy - 18}" fill="none" stroke="${INK}" stroke-width="15" stroke-linecap="round"/>
        <path d="M${cx - hrx + 3} ${hcy - 18} Q${cx} ${hcy - 58} ${cx + hrx - 3} ${hcy - 18}" fill="none" stroke="#FF5A6E" stroke-width="9" stroke-linecap="round"/>
        <path d="M${cx + hrx - 4} ${hcy - 18} l14 6 M${cx + hrx - 4} ${hcy - 18} l12 -9" stroke="#FF5A6E" stroke-width="5" stroke-linecap="round"/>
        <text x="${cx - hrx - 26}" y="${hcy - 30}" font-size="22">✨</text>`;
    } else if (st === "normal") {
      face += openEyes(6, 8, 1) + nose + mouth3(9);
    } else if (st === "fat") {
      face += arcEyes(-8) + nose + openMouth +
        `<circle cx="${cx + 17}" cy="${hcy + 30}" r="2.2" fill="#C98B4B"/><circle cx="${cx + 22}" cy="${hcy + 25}" r="1.6" fill="#C98B4B"/><circle cx="${cx - 18}" cy="${hcy + 31}" r="1.8" fill="#C98B4B"/>`;
    } else {
      face += arcEyes(4) + nose + mouth3(12) +
        `<path d="M${cx - 24} ${hcy + 36} Q${cx} ${hcy + 49} ${cx + 24} ${hcy + 36}" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`;
      extra += `<path d="M${cx + hrx - 4} ${hcy - 26} q7 10 0 15 q-7 -5 0 -15 Z" fill="#8EC9FF" stroke="${INK}" stroke-width="2"/>
        <text x="${cx - hrx - 30}" y="${hcy - 18}" font-size="22">💦</text>`;
    }

    const shadow = `<ellipse cx="${cx}" cy="${ground + 4}" rx="${bw + 22}" ry="8" fill="#1F2D46" opacity=".12"/>`;

    return `<svg class="cat cat-${st}" viewBox="0 0 240 222" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${STAGES[st].label}">
      ${shadow}${tail}
      <g class="cat-all" style="transform-origin:${cx}px ${ground}px">
        <g class="cat-body" style="transform-origin:${cx}px ${ground}px">${body}</g>
        <g class="cat-head" style="transform-origin:${cx}px ${hcy + 30}px">${head}${face}${extra}</g>
      </g>
    </svg>`;
  }

  window.FatCat = { catSVG, PALETTES, STAGES, STAGE_ORDER };
})();
