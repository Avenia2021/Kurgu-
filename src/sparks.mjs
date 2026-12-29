// What keeps new ideas from being the ones everybody has first: a few things drawn by lot to start from, and what was thought up here before,
// with what became of it. Asked for "something original", all three think of the same films each time.

// What a film can pretend to be.
const FORMS = ['a silent film with title cards', 'a news flash from the field', 'a nature documentary that watches a machine as if it were an animal', 'a video game with levels', 'a fairy tale cut out of paper',
  'a chat between two phones', 'a letter that is read aloud', 'a courtroom', 'a cooking recipe', 'a weather forecast', 'a sports broadcast with a replay', 'a detective who follows traces', 'an instruction sheet that comes alive',
  'a duel in the old west', 'a train board that keeps changing', 'one single take that seems never to end', 'a map on which everything happens', 'a music box or machine that plays the song itself', 'a museum of the future',
  'a countdown', 'a comic strip whose frames fill one by one', 'a diary with dates', 'a lost-and-found notice', 'a school lesson on a blackboard', 'a love story between two things', 'an old television that changes channels',
  'a crossword that is solved', 'a shop window at night', 'a flip book', 'a voice message nobody was meant to hear'];
// Who tells it.
const EYES = ['the thing itself speaks', 'seen by an animal that lives there', 'told by the thing that is no longer needed', 'by a child who asks why', 'by the wind, the soil or the light', 'by somebody a hundred years from now', 'by a neighbour who does not believe it',
  'by the hands only, no face', 'by the shadow of it', 'told backwards, from the end', 'by two who disagree', 'by a machine that counts everything', 'by the first drop, seed or screw', 'by nobody: only things move'];
// What it has to do without, or must hold to. A rule makes more of an idea than freedom does.
const RULES = ['not one written word before the last second', 'only sounds from the recordings, and out of them the music', 'everything happens in one place', 'only two colours and the skin of the picture', 'each picture answers the one before',
  'the same movement returns three times, and the third time differently', 'one thing never stops moving through the whole film', 'the biggest thing is shown very small and the smallest very large', 'a joke that is only understood at the end',
  'the picture and the voice tell two different things', 'silence at the most important moment', 'every cut lies on a sound', 'the last picture fits the first, so that it can run in a circle', 'something goes wrong, and that is the best of it', 'a question at the start that only the last picture answers'];

// What it looks like, where it is drawn. Left to themselves they all cut it out of paper.
const LOOKS = ['chalk on a blackboard, wiped and drawn over', 'a print in two inks that do not quite meet', 'white lines on blue, like a building plan', 'thick dots and few colours, like an old console', 'stitches on cloth', 'black shadows before one warm light',
  'one unbroken line that draws everything', 'cut paper with real shadows', 'ink and brush, with much left empty', 'coloured glass with dark edges', 'lamps on a board, each on or off', 'clay with fingerprints', 'neon tubes in the rain',
  'a woodcut, hard and black', 'crayon by a child, far too large', 'an old map with folds and stains', 'stickers on a scratched machine', 'only letters and signs, which become things'];

const taken = (list, n, random) => { const left = [...list]; return Array.from({ length: Math.min(n, left.length) }, () => left.splice(Math.floor(random() * left.length), 1)[0]); };
// lots: { name: what was drawn from that list so far }, kept from one time to the next (studyo.json). Nothing comes again before all of it was there:
// drawn anew each time, half of what the fifth round starts from had been there before.
function drawn(name, list, n, random, lots) {
  const before = Array.isArray(lots[name]) ? lots[name].filter((x) => list.includes(x)) : [];
  const now = taken(list.filter((x) => !before.includes(x)), n, random);
  const more = now.length < n ? taken(list.filter((x) => !now.includes(x)), n - now.length, random) : [];
  lots[name] = more.length ? [...now, ...more] : [...before, ...now];
  return [...now, ...more];
}

// What happened to an idea says what the user thinks of it.
function fateOf(i) {
  const own = i.approvedAt && !['loop', 'rule'].includes(i.by);
  return [i.state === 'dropped' ? 'thrown away by the user' : own ? 'chosen by the user' : i.files?.length ? 'made' : 'left lying', i.asked?.length && `they wanted changed: ${i.asked.join(' | ').slice(0, 300)}`].filter(Boolean).join('; ');
}
export function historyOf(ideas) {
  return ideas.slice(-40).map((i) => `- ${i.title}: ${[i.style, i.line].filter(Boolean).join('; ').slice(0, 200)} (${i.kind === 'post' ? 'a post' : `${i.seconds}s`}; ${fateOf(i)})`);
}

// New ideas come in two answers. Asked to think of many and to store the best, ChatGPT stores the first that come; so the many have to be
// written down first, and are chosen from in an answer of their own.
// ideas: all that there are; random is given by tests.
export function gather(n, ideas, random = Math.random, lots = {}) {
  const many = Math.max(12, n * 5);
  const [forms, eyes, rules, looks] = Object.entries({ forms: FORMS, eyes: EYES, rules: RULES, looks: LOOKS }).map(([name, list]) => drawn(name, list, 6, random, lots));
  const history = historyOf(ideas);
  return [
    `Now only gather, store nothing yet ("idea add" comes in the next message). What the user asks for goes before all of this.`,
    '1. Write down the five films everybody would make of these recordings (the day in order, the portrait with music, ...). They are forbidden from here on, also in other clothes.',
    '2. Write down in two sentences who is to see this (your notes and the user say it; if not, who would): where they are when it comes up on their phone, what they are doing in that very minute, and what they know of it but nobody has ever shown them. At least a third of your list starts from that minute.',
    `3. Write a numbered list of ${many} other films, one or two sentences each: what one sees first, what is strange or funny about it, how it ends. Start from what is odd in THESE recordings: a sound, a movement, a sentence, a mistake.`,
    '   At least half of them take a form that is no ordinary film. These were drawn by lot to push you off the usual way (a form / an eye / a rule / what it looks like, if it is drawn); use, mix or break them:',
    ...forms.map((form, k) => `   - ${form} / ${eyes[k]} / ${rules[k]} / ${looks[k]}`),
    '   Also write down those that seem too mad. Judging comes later. What can be drawn, built out of cut-out pieces of the recordings, or told by sound alone is possible as well.',
    ...(history.length ? ['', 'What there is already, and what became of it. Take the same form for nothing new. From what the user chose, threw away and wanted changed, learn what they like, and go further there, not the same way again:', ...history] : []),
  ].join('\n');
}
// The same two answers for posts: pictures that are drawn, to swipe through or alone.
const TURNS = ['one huge thing and one small word', 'the thing seen from inside or from straight above', 'something is missing, and one notices only what', 'a shadow that shows something else than what throws it', 'the same place twice, and only one thing is another',
  'one line that runs through all pictures and becomes something at the end', 'a map of something nobody maps', 'a cut through the ground, a machine or a day', 'a scale: the smallest beside the largest', 'a warning sign, a ticket or a label from a world that does not exist',
  'an animal that does the work of a machine, or the other way round', 'a hand that reaches from one picture into the next', 'a real photo in which one thing is drawn', 'a counting that goes wrong', 'an instruction with one step too many', 'a question whose answer can only be seen'];
export function gatherPosts(n, ideas, random = Math.random, lots = {}) {
  const history = historyOf(ideas);
  return [
    'This time it is about POSTS: one picture, or 2 to 10 to swipe through, all of them drawn. Now only gather, store nothing yet ("idea add" comes in the next message). What the user asks for goes before all of this.',
    '1. Write down the five posts everybody would make here (the tip list with icons, the quote on a colour, "did you know", ...). They are forbidden from here on, also in other clothes.',
    '2. Write down in two sentences who is to see this (your notes and the user say it; if not, who would): where they are when it comes up on their phone, what they are doing in that very minute, and what they know of it but nobody has ever shown them. At least a third of your list starts from that minute.',
    `3. Write a numbered list of ${Math.max(10, n * 4)} others, one sentence each: what ONE sees in the first picture, and why one stays or swipes. Start from what your notes and the recordings tell: a thing, a number that was really said, a mistake, a sentence. Is there no recording, start from what the user told.`,
    '   These were drawn by lot to push you off the usual way; use, mix or break them:',
    ...drawn('turns', TURNS, 6, random, lots).map((x) => `   - ${x}`),
    ...(history.length ? ['', 'What there is already, and what became of it. Take the same for nothing new:', ...history] : []),
  ].join('\n');
}
export function choosePosts(n) {
  return [
    'Now be the judge of your list. Throw away what is only words on a ground, what has the name of the firm or a time of day for its idea, what needs an explanation, and what one has scrolled past a hundred times. What stays is understood in three seconds, by its picture and not by its words.',
    `Store the best ${n} with "idea add", each with "kind":"post", in the form of a post, with a picture idea of its own. The line says the idea in one sentence. Every picture says what is seen on it, large, and the few words that stand on it, letter by letter; "say" stays out where no word is needed. If the notes or the user say how many pictures, every post has that many; otherwise as many as the thought needs and not one more: one is often the strongest. The pictures are drawn by code: choose a look that is strong that way (cut paper, ink, a print in two colours, shadows, one large shape in hard light) and never one that has to pass for a photo; only a photo of theirs looks like a photo. Faces and whole bodies come out clumsy (a hand that holds, takes or points does not): tell it with things, places, light and shadows, and keep people small or outside the picture.`,
  ].join('\n');
}
export function choose(n) {
  return [
    `Now be the judge of your list. Throw away what could be made of anybody's recordings just as well, what is only a montage with a nice mood, and what one would not tell a friend about in one sentence. Ask of each what those it is for see of themselves in it; if nothing, it has to be very good for another reason. Do not fall back on the safe ones: of two that are left, the bolder one wins, as long as it can be made well.`,
    `Keep the best ${n}${n > 1 ? ', each in another form, and those that are drawn each with another look' : ''}. Give each a turn or a surprise that the scenes really show, scene by scene, so that somebody who only reads the concept makes exactly this film and not a tame one.`,
    'Ask of each as well: if a stranger sees it once, on a phone, without sound, can they say what it is about? What these people make, sell or mend has to be seen whole and in its own colours by the middle, not only be meant. An idea that needs its own explanation ("the line is really a spring") is out, or it shows the thing itself first.',
    'Where the user or the note about "all" names a length, a shape or what must be in it, EVERY one of these films keeps to it to the second ("15 seconds" is 15, never 18 or 28), and tells less rather than longer. Only where nothing is named may the lengths differ.',
  ].join('\n');
}
