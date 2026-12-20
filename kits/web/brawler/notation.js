// How a move is done, written for a person (kits/web/brawler): the stick as arrows and the button. Pure.

export const ARROW = { 1: "↙", 2: "↓", 3: "↘", 4: "←", 5: "", 6: "→", 7: "↖", 8: "↑", 9: "↗" };

/** "236P" as the stick and button a person presses. */
export function notation(input) {
  if (!input) return "(follows)";
  const m = /^(j\.)?(?:\[([46])\])?([1-9]*)(.+)$/.exec(input);
  if (!m) return input;
  const [, air, charge, motion, button] = m;
  const stick = charge ? `[${ARROW[charge]}]${ARROW[6]}` : motion === "2" ? "crouch +" : [...motion].map((d) => ARROW[d]).join("");
  return `${air ? "jump · " : ""}${stick} ${button.replace("P", "P").replace("+", " + ")}`.trim();
}

const ASSIST = { 5: "O", 6: "→ + O", 4: "← + O", 2: "crouch + O" };
/** The special button's way to a move ("O" alone, "→ + O"...), or "" for a move without one. */
export const easy = (m) => (m?.assist ? ASSIST[m.assist] ?? "" : "");
