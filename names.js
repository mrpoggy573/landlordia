const LOOKALIKE = {
  0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 6: 'g', 7: 't', 8: 'b', 9: 'g', '!': 'i',
  а: 'a', в: 'b', е: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', т: 't', у: 'y', х: 'x',
  і: 'i', ј: 'j', ѕ: 's', ԁ: 'd', ɡ: 'g', ı: 'i', ł: 'l', ø: 'o',
};
const SWAP = { i: '[il]', l: '[li]', u: '[uv]', v: '[vu]' };

const ANYWHERE = [
  'nigg', 'niga', 'niger', 'nigr', 'fuck', 'fuk', 'fck', 'phuck', 'motherf', 'shit', 'bitch', 'biatch',
  'cunt', 'fag', 'whore', 'slut', 'pussy', 'penis', 'vagina', 'porn', 'retard', 'nazi', 'hitler',
  'kike', 'chink', 'tranny', 'twat', 'jizz', 'dildo', 'bastard', 'asshole', 'dumbass',
  'jackass', 'stfu', 'wtf', 'goddam', 'dammit',
];
const START = [
  'ass', 'cum', 'rape', 'rapist', 'cock', 'dick', 'tits', 'titty', 'titties', 'hoe', 'piss', 'anal',
  'homo', 'sex', 'kys', 'boob', 'crap', 'damn', 'fk', 'wank',
];
const SAFE = [
  'assassin', 'assist', 'assum', 'assembl', 'asset', 'assign', 'assert', 'assess', 'assort', 'associat',
  'cockatoo', 'cockatiel', 'cockroach', 'dickens', 'analog', 'analy', 'sextant', 'homogen', 'cumul',
];

const pattern = (word) => new RegExp([...word].map((ch) => `${SWAP[ch] ?? ch}+`).join(''), 'g');
const RULES = [
  ...ANYWHERE.map((word) => ({ re: pattern(word), start: false })),
  ...START.map((word) => ({ re: pattern(word), start: true })),
];

export function censor(name) {
  const chars = [...name];
  let letters = '';
  const from = [];
  const begins = [];
  let gap = true;
  chars.forEach((ch, k) => {
    const plain = ch.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');
    let any = false;
    for (const c of plain) {
      const l = LOOKALIKE[c] ?? c;
      if (l < 'a' || l > 'z' || l.length !== 1) continue;
      letters += l;
      from.push(k);
      begins.push(gap);
      gap = false;
      any = true;
    }
    if (!any && !/[\p{L}\p{N}]/u.test(ch)) gap = true;
  });
  const star = new Array(chars.length).fill(false);
  for (const { re, start } of RULES) {
    re.lastIndex = 0;
    for (let m = re.exec(letters); m; m = re.exec(letters)) {
      const i = m.index;
      if (start && (!begins[i] || SAFE.some((s) => letters.startsWith(s, i)))) { re.lastIndex = i + 1; continue; }
      for (let k = from[i]; k <= from[i + m[0].length - 1]; k++) star[k] = true;
    }
  }
  return chars.map((ch, k) => (star[k] && ch !== ' ' ? '*' : ch)).join('');
}
