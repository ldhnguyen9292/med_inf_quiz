// Cute chibi fighters (inline SVG, drawn facing right) and their course-themed skills.
(() => {
  "use strict";
  const OUT = "#2b2b2b";
  const eyes = (x1, x2, y) => `
    <ellipse cx="${x1}" cy="${y}" rx="4.2" ry="5.4" fill="${OUT}"/><circle cx="${x1 + 1.4}" cy="${y - 2}" r="1.6" fill="#fff"/>
    <ellipse cx="${x2}" cy="${y}" rx="4.2" ry="5.4" fill="${OUT}"/><circle cx="${x2 + 1.4}" cy="${y - 2}" r="1.6" fill="#fff"/>`;
  const blush = (x1, x2, y) => `
    <ellipse cx="${x1}" cy="${y}" rx="4.5" ry="2.6" fill="#ff9aa2" opacity=".75"/>
    <ellipse cx="${x2}" cy="${y}" rx="4.5" ry="2.6" fill="#ff9aa2" opacity=".75"/>`;
  const smile = (x, y) => `<path d="M${x - 4} ${y} q4 4 8 0" stroke="${OUT}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
  const feet = (c) => `
    <ellipse cx="48" cy="131" rx="9" ry="5" fill="${c}" stroke="${OUT}" stroke-width="3"/>
    <ellipse cx="72" cy="131" rx="9" ry="5" fill="${c}" stroke="${OUT}" stroke-width="3"/>`;

  const SVG = {
    doctor: () => `
      ${feet("#3b4a6b")}
      <path d="M36 92 q24 -10 48 0 l6 36 q-30 8 -60 0z" fill="#fdfdfd" stroke="${OUT}" stroke-width="3"/>
      <path d="M60 90 l0 38" stroke="#cfd8e3" stroke-width="2.5"/>
      <rect x="66" y="104" width="11" height="9" rx="2" fill="#7fd1c7" stroke="${OUT}" stroke-width="2"/>
      <path d="M46 92 q-4 16 8 20 q12 2 10 -10" stroke="#5c6b7a" stroke-width="3" fill="none"/>
      <circle cx="64" cy="102" r="4" fill="#9aa7b4" stroke="${OUT}" stroke-width="2"/>
      <circle cx="60" cy="56" r="34" fill="#ffd9b8" stroke="${OUT}" stroke-width="3"/>
      <path d="M27 52 q2 -30 33 -32 q30 2 33 30 q-14 -14 -34 -12 q-18 0 -32 14z" fill="#6b4226" stroke="${OUT}" stroke-width="3"/>
      <rect x="44" y="21" width="32" height="12" rx="5" fill="#fff" stroke="${OUT}" stroke-width="2.5"/>
      <path d="M57 27 h6 M60 24 v6" stroke="#e5484d" stroke-width="2.6"/>
      ${eyes(50, 74, 60)}${blush(43, 82, 70)}${smile(63, 72)}`,
    wizard: () => `
      ${feet("#4b2e83")}
      <path d="M34 94 q26 -12 52 0 l8 34 q-34 9 -68 0z" fill="#7b5cd6" stroke="${OUT}" stroke-width="3"/>
      <path d="M52 100 q8 6 0 12 q-8 6 0 12 M68 100 q-8 6 0 12 q8 6 0 12" stroke="#ffe066" stroke-width="2.4" fill="none"/>
      <line x1="96" y1="70" x2="92" y2="130" stroke="#8a5a2b" stroke-width="5" stroke-linecap="round"/>
      <path d="M90 58 q8 6 0 12 q-8 6 0 12 M102 58 q-8 6 0 12 q8 6 0 12" stroke="#58e1ff" stroke-width="2.6" fill="none"/>
      <circle cx="96" cy="56" r="5" fill="#58e1ff" stroke="${OUT}" stroke-width="2"/>
      <circle cx="58" cy="62" r="32" fill="#ffe0c2" stroke="${OUT}" stroke-width="3"/>
      <path d="M22 48 q36 -8 72 0 q-10 -18 -28 -44 q-4 18 -22 22 q-16 6 -22 22z" fill="#5a3fb5" stroke="${OUT}" stroke-width="3"/>
      <circle cx="66" cy="6" r="4" fill="#ffe066" stroke="${OUT}" stroke-width="2"/>
      <path d="M50 30 l3 6 6 1 -5 4 1 6 -5 -3 -5 3 1 -6 -5 -4 6 -1z" fill="#ffe066"/>
      <path d="M38 80 q20 22 40 0 q-4 14 -20 16 q-16 -2 -20 -16z" fill="#f1f1f1" stroke="${OUT}" stroke-width="2.5"/>
      ${eyes(48, 70, 62)}${blush(41, 77, 71)}`,
    robot: () => `
      ${feet("#58636f")}
      <rect x="38" y="90" width="44" height="38" rx="10" fill="#9fc3e6" stroke="${OUT}" stroke-width="3"/>
      <rect x="48" y="100" width="24" height="14" rx="4" fill="#e8f4ff" stroke="${OUT}" stroke-width="2"/>
      <text x="60" y="111" font-size="9" font-weight="800" text-anchor="middle" fill="#2563eb" font-family="system-ui">RAG</text>
      <line x1="60" y1="20" x2="60" y2="8" stroke="${OUT}" stroke-width="3"/>
      <circle cx="60" cy="7" r="5" fill="#ff6b6b" stroke="${OUT}" stroke-width="2.5"/>
      <rect x="22" y="20" width="76" height="68" rx="20" fill="#cfe3f5" stroke="${OUT}" stroke-width="3"/>
      <rect x="15" y="44" width="9" height="20" rx="4" fill="#9fc3e6" stroke="${OUT}" stroke-width="2.5"/>
      <rect x="96" y="44" width="9" height="20" rx="4" fill="#9fc3e6" stroke="${OUT}" stroke-width="2.5"/>
      <rect x="32" y="32" width="56" height="42" rx="12" fill="#1f2a44" stroke="${OUT}" stroke-width="2.5"/>
      <path d="M42 54 q6 -8 12 0 M66 54 q6 -8 12 0" stroke="#5cf2c4" stroke-width="3.4" fill="none" stroke-linecap="round"/>
      <path d="M54 62 q6 5 12 0" stroke="#5cf2c4" stroke-width="2.6" fill="none" stroke-linecap="round"/>
      <ellipse cx="40" cy="64" rx="4" ry="2.2" fill="#ff9aa2" opacity=".8"/><ellipse cx="80" cy="64" rx="4" ry="2.2" fill="#ff9aa2" opacity=".8"/>`,
    ninja: () => `
      ${feet("#1d2433")}
      <path d="M36 92 q24 -10 48 0 l5 36 q-29 8 -58 0z" fill="#2f3a56" stroke="${OUT}" stroke-width="3"/>
      <rect x="36" y="106" width="49" height="7" fill="#e5484d" stroke="${OUT}" stroke-width="2"/>
      <path d="M70 108 l6 -6 2 6 6 2 -6 2 -2 6 -2 -6 -6 -2z" fill="#c9d3e0" stroke="${OUT}" stroke-width="1.6"/>
      <circle cx="60" cy="58" r="33" fill="#2f3a56" stroke="${OUT}" stroke-width="3"/>
      <rect x="31" y="48" width="58" height="22" rx="10" fill="#ffd9b8" stroke="${OUT}" stroke-width="2.5"/>
      <rect x="27" y="34" width="66" height="9" rx="4" fill="#e5484d" stroke="${OUT}" stroke-width="2.5"/>
      <path d="M28 38 q-14 -2 -20 8 M28 40 q-10 6 -12 16" stroke="#e5484d" stroke-width="5" fill="none" stroke-linecap="round"/>
      <text x="60" y="42" font-size="7" font-weight="900" text-anchor="middle" fill="#ffe066" font-family="system-ui">BLAST</text>
      ${eyes(49, 71, 59)}
      <path d="M44 51 l9 3 M76 51 l-9 3" stroke="${OUT}" stroke-width="2.4" stroke-linecap="round"/>`,
  };

  const CHARACTERS = {
    doctor: { name: "Dr. FHIR", skill: "FHIR Fireball", emoji: "🔥", color: "#ff7a1a",
      desc: "Hurls an HL7 FHIR-standard fireball" },
    wizard: { name: "Gene Wizard", skill: "Double Helix Beam", emoji: "🧬", color: "#7b5cd6",
      desc: "Fires a twisting DNA double-helix beam" },
    robot: { name: "RAG Robot", skill: "RAG Tornado", emoji: "🌪️", color: "#2f9bff",
      desc: "Spins up a tornado of retrieved documents" },
    ninja: { name: "BLAST Ninja", skill: "BLAST Shuriken", emoji: "⚡", color: "#ffcc00",
      desc: "Throws shurikens that always find the best hit" },
  };
  for (const id in CHARACTERS) {
    CHARACTERS[id].svg = () =>
      `<svg viewBox="0 0 120 140" class="chibi chibi-${id}" aria-label="${CHARACTERS[id].name}">${SVG[id]()}</svg>`;
  }

  window.CHARACTERS = CHARACTERS;
  window.renderCharacter = (el, id, { flip = false } = {}) => {
    el.innerHTML = id && CHARACTERS[id] ? CHARACTERS[id].svg() : "";
    el.classList.toggle("flip", flip);
  };
})();
