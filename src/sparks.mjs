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

const drawn = (list, n, random) => { const left = [...list]; return Array.from({ length: Math.min(n, left.length) }, () => left.splice(Math.floor(random() * left.length), 1)[0]); };

// What happened to an idea says what the user thinks of it.
function fateOf(i) {
  const own = i.approvedAt && !['loop', 'rule'].includes(i.by);
  return [i.state === 'dropped' ? 'thrown away by the user' : own ? 'chosen by the user' : i.files?.length ? 'made' : 'left lying', i.asked?.length && `they wanted changed: ${i.asked.join(' | ').slice(0, 300)}`].filter(Boolean).join('; ');
}
export function historyOf(ideas) {
  return ideas.slice(-40).map((i) => `- ${i.title}: ${[i.style, i.line].filter(Boolean).join('; ').slice(0, 200)} (${i.seconds}s; ${fateOf(i)})`);
}

// New ideas come in two answers. Asked to think of many and to store the best, ChatGPT stores the first that come; so the many have to be
// written down first, and are chosen from in an answer of their own.
// ideas: all that there are; random is given by tests.
export function gather(n, ideas, random = Math.random) {
  const many = Math.max(12, n * 5);
  const [forms, eyes, rules] = [FORMS, EYES, RULES].map((list) => drawn(list, 6, random));
  const history = historyOf(ideas);
  return [
    `Now only gather, store nothing yet ("idea add" comes in the next message). What the user asks for goes before all of this.`,
    '1. Write down the five films everybody would make of these recordings (the day in order, the portrait with music, ...). They are forbidden from here on, also in other clothes.',
    `2. Write a numbered list of ${many} other films, one or two sentences each: what one sees first, what is strange or funny about it, how it ends. Start from what is odd in THESE recordings: a sound, a movement, a sentence, a mistake.`,
    '   At least half of them take a form that is no ordinary film. These were drawn by lot to push you off the usual way (a form / an eye / a rule); use, mix or break them:',
    ...forms.map((form, k) => `   - ${form} / ${eyes[k]} / ${rules[k]}`),
    '   Also write down those that seem too mad. Judging comes later. What can be drawn, built out of cut-out pieces of the recordings, or told by sound alone is possible as well.',
    ...(history.length ? ['', 'What there is already, and what became of it. Take the same form for nothing new. From what the user chose, threw away and wanted changed, learn what they like, and go further there, not the same way again:', ...history] : []),
  ].join('\n');
}
export function choose(n) {
  return [
    `Now be the judge of your list. Throw away what could be made of anybody's recordings just as well, what is only a montage with a nice mood, and what one would not tell a friend about in one sentence. Do not fall back on the safe ones: of two that are left, the bolder one wins, as long as it can be made well.`,
    `Keep the best ${n}${n > 1 ? ', each in another form' : ''}. Give each a turn or a surprise that the scenes really show, scene by scene, so that somebody who only reads the concept makes exactly this film and not a tame one.`,
  ].join('\n');
}
