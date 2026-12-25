// The title and the text a film goes out with. They are written by a Claude that sees the film and what is known about it, and can
// do nothing else; the user reads them before anything goes out, or has said that they need not.
import { PLACES } from '../post/places.mjs';
import { formatIdea, readStudio } from '../studio.mjs';
import { openMaker } from './makers.mjs';

const PATIENCE = 5 * 60_000;

export function parseWords(answer) {
  const [, title, text] = /\**TITLE:\**[ \t]*(.*?)[ \t]*\r?\n+\**TEXT:\**\s*([\s\S]+)$/.exec(answer) ?? [];
  if (!text?.trim()) throw Object.assign(new Error('no words came'), { code: 'TROUBLE', kind: 'other' });
  return { title: title.replace(/^["“”*]+|["“”*]+$/g, '').trim().slice(0, 100), text: text.trim() };
}

// name: the film, below Bitenler. platforms: where it goes. wish: what the user said about the text.
export async function writeWords(root, { hands, claude, idea, name, platforms, wish, patience = PATIENCE }) {
  const sheet = await hands.ask('posters', 'sheet', { name });
  const { ideas, notes } = readStudio(root);
  const known = idea && ideas.some((i) => i.id === idea) ? formatIdea(root, idea).join('\n') : null;
  const names = platforms.map((p) => PLACES[p].name).join(', ');
  const ask = [
    `Write the TITLE and the TEXT this film goes out with, on ${names}. The picture shows moments of it, from the upper left to the lower right.`,
    known && `What it was meant to be:\n${known}`,
    notes.all && `What is known about all of this:\n${notes.all.text}`,
    wish && `What the user says about the text: ${wish}`,
  ].filter(Boolean).join('\n\n');
  let it, timer;
  try {
    return parseWords(await new Promise((done, refuse) => {
      const trouble = (kind, text, more = {}) => refuse(Object.assign(new Error(text || kind), { code: 'TROUBLE', kind, ...more }));
      timer = setTimeout(() => trouble('server', 'no answer'), patience);
      it = openMaker({
        ...claude, bare: true, free: false, guide: claude.guides.words, model: claude.model(),
        emit(e) { if (e.type === 'done') { if (e.trouble) trouble(e.trouble, e.text, { by: e.by, resets: e.resets }); else done(e.text); } },
      });
      it.say(ask, [sheet]);
    }));
  } finally { clearTimeout(timer); it?.close(); }
}
