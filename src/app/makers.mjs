// Whoever was chosen for the work: Claude, ChatGPT or Gemini, each through its own program and with the plan of the user. All three are
// spoken to in the same way (claude.mjs), so whoever has something to be done need not know who does it.
import { byOf, namesOf } from '../names.mjs';
import { openGemini, placeOf as placeOfGemini } from './agy.mjs';
import { openClaude } from './claude.mjs';
import { openCodex } from './codex.mjs';

const OPEN = { claude: openClaude, gpt: openCodex, gemini: openGemini };

// The folder somebody works in. A talk is found again only there.
export const placeOf = (model, how) => (byOf(model) === 'gemini' ? placeOfGemini(how) : how.cwd);

// how: as for openClaude, with program for Claude and programs: { gpt, gemini } for the others. The model says who it is, and the end of
// every answer says it, too: by then somebody else may be chosen.
export function openMaker({ programs = {}, program, emit, ...how }) {
  const by = byOf(how.model);
  return OPEN[by]({ ...how, program: by === 'claude' ? program : programs[by] ?? null, emit: (e) => emit(e.type === 'done' ? { ...e, by } : e) });
}

// None of them knows a talk that was held with another one, or in another folder: it is told what was said.
export function soFar(items) {
  // What was stopped or never answered must not look as if it were still to be done.
  const said = items.map((i) => {
    const text = i.trouble ? '' : i.text?.length > 1500 ? `${i.text.slice(0, 1500)}…` : i.text;
    const words = [text, i.trouble ? '[no answer came]' : i.stopped && '[the user stopped this]'].filter(Boolean).join(' ');
    return words && `${i.who === 'claude' ? namesOf(i.by).name : 'User'}: ${words}`;
  }).filter(Boolean).slice(-12);
  return said.length ? `[The talk so far, before you came:\n${said.join('\n')}\n]\n` : '';
}
