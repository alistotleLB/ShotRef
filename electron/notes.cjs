/* What's new: comparing versions, and tidying the notes (electron/whats-new.json) for a list of several versions. Pure, no Electron and
 * no Node: the desktop's main process (electron/main.cjs) and the web page (src/main.js, src/web-updates.js) use the same rules. */
const verParts = v => String(v || '').split(/[.+-]/).slice(0, 3).map(n => parseInt(n, 10) || 0);
function verCmp(a, b) { const x = verParts(a), y = verParts(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; return 0; }
/* the usable entries of a list read from a file or the network, newest first; everything in them is text */
const cleanNotes = list => (Array.isArray(list) ? list : []).filter(n => n && typeof n.version === 'string' && Array.isArray(n.items) && n.items.length)
  .sort((a, b) => verCmp(b.version, a.version));
/* Small releases say only GENERAL_LINE. When several versions show at once, that line appears once, at the end of the
   newest version; an older version left with nothing else is dropped, so a jump over several small releases is not a stack of copies.
   atEnd (the web's scrolling list): the line comes back beside the list instead, for the very end: { notes, general } */
const GENERAL_LINE = 'General performance and stability improvements.';
const isGeneral = t => String(t).trim().replace(/\.$/, '').toLowerCase() === GENERAL_LINE.slice(0, -1).toLowerCase();
function foldGeneral(notes, atEnd = false) {
  if (!atEnd && notes.length < 2) return notes;
  let had = false;
  const out = [];
  notes.forEach((n, i) => {
    const items = n.items.filter(t => { const g = isGeneral(t); if (g) had = true; return !g; });
    if (atEnd ? items.length : i === 0 || items.length) out.push({ ...n, items });
  });
  if (atEnd) return { notes: out, general: had };
  if (had) out[0].items.push(GENERAL_LINE);
  return out;
}

module.exports = { verCmp, cleanNotes, foldGeneral, GENERAL_LINE };
