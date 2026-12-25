// The places a film can be posted to, and what each of them takes. Looked up on the 24th of December 2026.
import { instagram, facebook } from './meta.mjs';
import { linkedin } from './linkedin.mjs';
import { tiktok } from './tiktok.mjs';
import { youtube } from './youtube.mjs';

const lasts = (s) => (s < 60 ? `${s} seconds` : `${s / 60} minutes`);
// name; from, to: how long a film may be, in seconds; mb: how large; most: how many letters; ahead: it takes the film before its time;
// wide: it shows a lying film better than an upright one; gives: it gives back what waits there.
function place({ sender, ...facts }) {
  const { name, from, to, mb, most, tags } = facts;
  return {
    ...facts, ...sender,
    fits(film, words, account) {
      const { text = '', title = '' } = words;
      return [
        ...((from && film.seconds < from) || (to && film.seconds > to) ? [`${name} takes films from ${lasts(from)} to ${lasts(to)}`] : []),
        ...(mb && film.size > mb * 1e6 ? [`${name} takes ${mb} MB at most`] : []),
        ...(most && text.length > most ? [`${name} takes ${most} letters at most, this has ${text.length}`] : []),
        ...(tags && (text.match(/#[\p{L}\p{N}_]+/gu) ?? []).length > tags ? [`${name} takes ${tags} hashtags at most`] : []),
        ...sender.fits(film, { text, title }, account),
      ];
    },
  };
}
export const PLACES = {
  instagram: place({ name: 'Instagram', from: 3, to: 900, mb: 300, most: 2200, tags: 30, sender: instagram }),
  facebook: place({ name: 'Facebook', most: 63206, ahead: true, gives: true, sender: facebook }),
  youtube: place({ name: 'YouTube', most: 5000, ahead: true, wide: true, sender: youtube }),
  linkedin: place({ name: 'LinkedIn', from: 3, to: 1800, mb: 500, most: 3000, wide: true, sender: linkedin }),
  tiktok: place({ name: 'TikTok', from: 3, to: 600, mb: 4000, sender: tiktok }),
};
