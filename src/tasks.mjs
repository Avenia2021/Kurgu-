// What is asked for again and again, ready to be called with a slash. The page shows the list, the desk writes the text; whoever works
// (Claude, ChatGPT, Gemini) gets only plain words, so it is the same with all of them. The page loads it, too: nothing from node.
export const TASKS = [
  { name: 'izle', what: 'Filmi ilk kez gören biri gibi izler, sıkıcı ve bozuk yerleri söyler',
    text: `Look at this film as somebody who has never seen it, holds a phone and has a thousand other films: "show", "review", then "look tl" closely enough to see every scene several times, "words" for what is said and "look tl --sound". At which second would you go on to the next film, and why? What is broken, unreadable, too long, silent, or only claimed and not shown? Then name the three weakest places, the worst first: the second, what is wrong, and one exact proposal that is possible with this material. If you work in a loop, mend them now. Otherwise change nothing, and end with the question which of them you shall mend.` },
  { name: 'düzelt', what: 'Bütün kusurları bulur ve onarır: kesim, ses, ışık, yazı',
    text: `Find everything in this film that is broken, and mend it: run "review" and follow it, look at every cut and every text yourself, listen with "look tl --sound", read "words" for words that were cut in half and mistakes in captions. Mend only faults; do not change what the film tells or its taste. Run "review" again when you are done, and look at each place you changed. Say in a few words what was wrong and what you could not mend.` },
  { name: 'kısalt', what: 'Filmi kısaltır, en iyi yerleri kalır; mesela /kısalt 15',
    text: `Make this film shorter. If a number is given below, it is the length in seconds; without one take away about a third. Keep the version of now first ("keep"). The strongest moment comes into the first two seconds; what is said twice, waits or explains goes first. No word is cut in half, what is said keeps its meaning, every text stays long enough to be read twice, and the end stays an end. Look at the whole of it afterwards.` },
  { name: 'farklı', what: 'Aynı malzemeden bambaşka bir film yapar, eskisini saklar',
    text: `Make a quite different film out of the same material. Keep the version of now first ("keep") under a name that tells what it is, and say that name at the end, so that the user can go back. Think of at least eight ways before you choose: another beginning, another one who tells it, told backwards, as a list, as a game, only in sounds, as a joke with a turn at the end. Throw away the ones everybody would think of, take the one that would surprise most and still can be made well with this material, and make it whole: picture, sound, words.` },
  { name: 'fikir', what: 'Bu film için şaşırtıcı üç fikir verir, hiçbir şeyi değiştirmez',
    text: `Change nothing yet. Get to know the film and the material that is not in it ("show", "know", "sources"). Write down a dozen ideas for yourself, throw away those that would fit any other film just as well, and tell the three that are left, for very different directions. An idea is a small story or a game with a turn that is not in the film yet; to describe what the film shows now is none. Each gets a title and two or three sentences: how it begins, what happens, how it ends. This is how one sounds, for a film of a man who waters flowers: "Son Damla: The flowers whisper about him as if he were the weather; subtitles give their forecast. Each time he turns away one of them leans closer to the can. At the end he goes on holiday, and they pack their pots." Do not take this one over, only how concrete it is. There are always three, however little was filmed: lines can be a barcode at a checkout, a beep a heart; the rest you draw, write on the picture or compose. Do not describe the material first, begin with the first title, and give each idea a paragraph of its own. End with the question which one you shall make. If you work in a loop, make the best one yourself instead.` },
];
const plain = (word) => word.toLocaleLowerCase('tr').replace(/[ıöüşğç]/g, (c) => 'iousgc'['ıöüşğç'.indexOf(c)]);
const parts = (text) => { const [, name, rest = ''] = /^\s*\/(\p{L}+)(?:\s+([\s\S]*))?$/u.exec(text ?? '') ?? []; return name ? { name: plain(name), rest: rest.trim() } : null; };

// What is meant by what was typed: the text of the task, with what the user wrote behind it. Anything else is left as it is.
export function meant(text) {
  const p = parts(text);
  const task = p && TASKS.find((t) => plain(t.name) === p.name);
  return task ? `${task.text}\n\nAnswer in Turkish, as in the whole of this talk; words in the film are Turkish, too, unless it speaks another language.${p.rest ? `\n\nThe user adds, and that counts more than what stands above:\n${p.rest}` : ''}` : text;
}
export const asksForHelp = (text) => /^(yardim|komutlar|help)$/.test(parts(text)?.name ?? '');
// Everything that begins with a slash, for the list over the box.
export const COMMANDS = [...TASKS.map(({ name, what }) => ({ name, what })),
  { name: 'döngü', what: 'Bir işi tur tur sürdürür; mesela /döngü 1 saat /düzelt' }, { name: 'dur', what: 'Süren işi ya da döngüyü bitirir' }];
export const starting = (text) => { const m = /^\s*\/(\p{L}*)$/u.exec(text ?? ''); return m ? COMMANDS.filter((c) => plain(c.name).startsWith(plain(m[1]))) : []; };
export const helpText = () => `Hazır komutlar:\n${COMMANDS.map((c) => `/${c.name}: ${c.what}`).join('\n')}`;
