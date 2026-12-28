// Whose fault was it? Saving people from what the player's own miracle did to them earns only half
// (TUNING.amends): they fold their arms, then wave after all. What the other god, nature or bad luck did counts in full.
//
// Every place the player's fire, lightning or meteor hurt something of theirs is remembered for MEMORY
// seconds, with the thing itself. A rain or a heal is only making amends when it falls on such a place and
// nothing hurt by anybody else is there to be saved.
const MEMORY = 120, NEAR = 1.5;

export function createAmends(game) {
  const { world } = game;
  let marks = []; // { id, x, y, t }
  let time = 0;
  const own = (id) => marks.some((m) => m.id === id);

  return {
    update(dt) { time += dt; if (marks.length && time - marks[0].t > MEMORY) marks = marks.filter((m) => time - m.t <= MEMORY); },
    /** The player's miracle has hurt e, or set it alight. */
    blame(e) {
      if (!e || e.owner === 'player') return;
      const m = marks.find((o) => o.id === e.id);
      if (m) { marks.splice(marks.indexOf(m), 1); m.t = time; m.x = e.x; m.y = e.y; marks.push(m); } else marks.push({ id: e.id, x: e.x, y: e.y, t: time });
    },
    /** Would helping within r of (x, y) only undo the player's own work? */
    due(x, y, r) {
      if (!marks.some((m) => Math.hypot(m.x - x, m.y - y) <= r + NEAR)) return false;
      return !world.query({ x, y, r }).some((e) => !own(e.id) && e.owner !== 'player' && (e.burning > 0 || (e.kind === 'building' && e.hp > 0 && e.hp < 0.95) || e.dying > 0));
    },
    get marks() { return marks; },
    save: () => ({ marks, time }),
    load(s) { marks = s?.marks ?? []; time = s?.time ?? 0; },
  };
}
