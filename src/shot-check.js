/* Check my shot: the findings of the shot scan (aiScanShot in main.js) in words for a person. The scan's own texts are written for the
 * assistant and name its tools; these say what is wrong (say) and what to do about it (fix). Pure.
 *
 * f: a finding { key, kind, text, v, d, by }; n(id): an item's name. Returns { say, fix, ids, cam } (ids: the items it is about; none, or cam: the camera is what to change),
 * or null for a note that is not worth a person's time. */
const M = v => Math.round(v * 10) / 10, KMH = v => Math.round(v * 3.6);
export function sayFinding(f, n) {
  const k = f.key || '';
  if (f.kind === 'note' || f.kind === 'frame') return null;
  if (k.startsWith('cam:')) {
    const w = k.slice(4);
    if (w === 'floor') return { say: 'The camera is under the floor', fix: 'Lift the camera.', ids: [] };
    if (w === 'pan') return { say: 'The camera pans too fast to follow', fix: 'Give the pan more time, or use a wider lens.', ids: [] };
    if (w === 'fast') return { say: `The camera flies at ${KMH(f.v)} km/h`, fix: 'Give the move more time, or a shorter path.', ids: [] };
    if (w === 'jerk') return { say: f.d && f.d[2] > 75 ? 'The camera turns a sharp corner' : 'The camera jerks', fix: f.d && f.d[2] > 75 ? 'Add a key to round the corner, or slow down there.' : 'Move the camera keys so the speed changes gently.', ids: [] };
    if (w === 'tilt') return { say: 'The horizon is slightly tilted', fix: 'Level the camera (Dutch roll 0), or tilt it more if you mean it.', ids: [] };
    if (w === 'rock') return { say: 'The horizon rocks from side to side', fix: 'Keep the camera\u2019s roll the same on every key.', ids: [] };
    return null;
  }
  const at = k.search(/[>+]/);
  if (k.startsWith('cam>')) return { say: `The camera ${f.whole ? 'is inside' : 'goes through'} ${n(k.slice(4))}`, fix: 'Move the camera\u2019s path round it, unless you mean to film from inside.', ids: [k.slice(4)], cam: true };
  if (k.startsWith('lens>')) return { say: `${n(k.slice(5))} blocks the picture`, fix: 'Move it or the camera, unless you mean to shoot past it.', ids: [k.slice(5)] };
  if (k === 'nobody') return { say: 'Nobody is in the picture', fix: 'Aim the camera at someone, or move them into view.', ids: [] };
  if (k === 'headroom') return { say: 'There is a lot of empty space above the heads', fix: 'Tilt the camera down, or move closer.', ids: [] };
  if (at > 0) {
    const a = k.slice(0, at), b = k.slice(at + 1).split('#')[0];
    if (k[at] === '+' && /overlap where they stand/.test(f.text || '')) return { say: `${n(a)} and ${n(b)} stand in the same place`, fix: 'Move one of them.', ids: [a, b] };
    if (k[at] === '+') return { say: `${n(a)} and ${n(b)} go through each other`, fix: 'Move one of them aside, or change the timing.', ids: [a, b] };
    return { say: `${n(a)} ${f.whole ? 'is inside' : 'goes through'} ${n(b)}`, fix: `Move ${n(a)}, or lead the path round ${n(b)}.`, ids: [a, b] };
  }
  const i = k.lastIndexOf(':'), id = k.slice(0, i), w = k.slice(i + 1), who = n(id), r = (say, fix, cam) => ({ say: who + say, fix, ids: [id], ...(cam ? { cam: true } : {}) });
  switch (w) {
    case 'pace': return r(' moves too fast', / runs at /.test(f.text || '') ? 'Give the path more time.' : 'Give the path more time, or pick Run.');
    case 'slow': return r(' moves too slowly for the steps', 'Give the path less time.');
    case 'spot': return r(/ runs /.test(f.text || '') ? ' runs on the spot' : ' walks on the spot', 'Pick Walk in the box and say where to, unless you mean it (a treadmill).');
    case 'slide': return r(' slides without taking steps', 'Pick Walk or Run for the path.');
    case 'jump': return r(' jumps to another place', 'Give the move between the two keys more time.');
    case 'spin': return r(' spins round too fast', 'Give the turn more time.');
    case 'turn': return r(' turns a corner too sharply', 'Round the corner of the path, or slow down there.');
    case 'lead': return r(' has little room in front', 'Leave more of the picture free on the side they move towards.', true);
    case 'head': return r('\u2019s head is cut off', 'Tilt the camera up, or move back.', true);
    case 'cut': { const j = /at the (ankles|knees|neck)/.exec(f.text || ''); return r(' is cut off at the ' + (j ? j[1] : 'legs'), 'Show a little more or a little less of them.', true); }
    case 'eye': if (/look set to/.test(f.text || '')) return r(' looks at something behind them', 'Turn them towards it: a head only turns so far.');
      return r(' talks to someone they are not facing', 'Turn them towards each other, or set Look at.');
    case 'back': return r(' has their back to the camera all shot', 'Turn them, or move the camera round, unless you mean it.');
    case 'lost': return r(' is out of the picture for most of the shot', 'Move the camera back, or use a wider lens.', true);
    case 'hidden': return { say: `${who} is hidden behind ${f.by || 'something'}`, fix: 'Move the camera, or what is in the way.', ids: [id], cam: true };
    case 'fast': return r(` drives at ${KMH(f.v)} km/h`, 'Give the path more time.');
    case 'grip': return r(' takes the corner too fast', 'Slow down into the corner, or make it wider.');
    case 'crab': return r(' drives sideways', 'Turn it to face the way it goes.');
    default: return null;
  }
}
