export interface CatSkin {
  id: string;
  name: string;
  title: string;
  blurb: string;
  colors: Record<string, string>;
  grid: string[];
}

/** Tokens: O main fur, D dark fur, L light belly, E eye white, K pupil, N nose, M mouth, B blush, S shades, W glint, P skin, C team collar. */
const BASE: string[] = [
  '................',
  '..O..........O..',
  '.OOO........OOO.',
  '.ODO........ODO.',
  '..OOOOOOOOOOOO..',
  '..OOKOOOOOOKOO..',
  '..OOEEOOOOEEOO..',
  '..OOKKOOOOKKOO..',
  '..OOOOONNOOOOO..',
  '..OOOOMOOMOOOO..',
  '....CCCCCCCC....',
  '...OOOOOOOOOOOO.',
  '...OOOOOOOOOO.OO',
  '...OOOOOOOOOO.O.',
  '...OOO....OOO...',
  '..OOOO....OOOO..',
];

function variant(overrides: Record<number, string>): string[] {
  const rows = BASE.slice();
  for (const key of Object.keys(overrides)) {
    rows[Number(key)] = overrides[Number(key)];
  }
  return rows;
}

export const CAT_SKINS: CatSkin[] = [
  {
    id: 'orange',
    name: 'Rusty',
    title: 'Angry Orange',
    blurb: 'Small, furious, and convinced the wind is personally against him.',
    colors: {
      O: '#ff9a3c', D: '#e06a1f', L: '#ffd29a', E: '#fff7e6', K: '#231a1a',
      N: '#ff7a9a', M: '#7a2b1f', B: '#ffb48a',
    },
    grid: variant({
      4: '..ODDOOOOOODDO..',
      12: '...OOODOODOOO.OO',
    }),
  },
  {
    id: 'chonk',
    name: 'Chonk',
    title: 'Round Grey Boy',
    blurb: 'Technically a cat. Mostly a boulder with opinions.',
    colors: {
      O: '#9aa3b2', D: '#6d7686', L: '#d7dde8', E: '#fff7e6', K: '#1c1f26',
      N: '#ff8fa3', M: '#3c3f4a', B: '#ffb3c1',
    },
    grid: variant({
      4: '..ODDOOOOOODDO..',
      10: '...CCCCCCCCCC...',
      11: '..OOOOOOOOOOOO..',
      12: '..OOLLLLLLLLOO..',
      13: '..OOOOOOOOOOOO..',
      14: '.OOOOOOOOOOOOOO.',
      15: '..OOO......OOO..',
    }),
  },
  {
    id: 'void',
    name: 'Void',
    title: 'Grumpy Black Cat',
    blurb: 'Has never approved of anything, including this match.',
    colors: {
      O: '#2e2d3f', D: '#1c1b29', L: '#4a4963', E: '#ffd84a', K: '#14131c',
      N: '#c98a9a', M: '#8a6a7a', B: '#5a5975',
    },
    grid: variant({
      5: '..OKKOOOOOOKKO..',
    }),
  },
  {
    id: 'marshmallow',
    name: 'Marshmallow',
    title: 'Innocent White Cat',
    blurb: 'Would never hurt a fly. Will absolutely vaporize your team.',
    colors: {
      O: '#f7f2e8', D: '#d8cfc0', L: '#ffffff', E: '#2f9bff', K: '#1e1e2e',
      N: '#ff9fb5', M: '#c98a97', B: '#ffc2d1',
    },
    grid: variant({
      7: '..OOEKOOOOEKOO..',
      8: '..OBOOONNOOOBO..',
    }),
  },
  {
    id: 'cool',
    name: 'Ziggy',
    title: 'Cool Ginger',
    blurb: 'Too cool for aiming. Wears sunglasses at night and underground.',
    colors: {
      O: '#f08a2c', D: '#c05a18', L: '#ffd29a', E: '#fff7e6', K: '#231a1a',
      N: '#ff7a9a', M: '#7a2b1f', B: '#ffb48a', S: '#17161f', W: '#8de1ff',
    },
    grid: variant({
      4: '..ODDOOOOOODDO..',
      5: '..OOSSSSSSSSOO..',
      6: '..OOSWSSSSWSOO..',
      7: '..OOSSSSSSSSOO..',
    }),
  },
  {
    id: 'wrinkles',
    name: 'Wrinkles',
    title: 'Hairless Thinker',
    blurb: 'Not a single thought behind those eyes. Extremely dangerous.',
    colors: {
      O: '#f2b6a0', D: '#d98a76', L: '#ffe0d2', E: '#ffffff', K: '#1e1e2e',
      N: '#d96b7a', M: '#a14a5a', B: '#f08f8f', P: '#f2b6a0', R: '#d98a76',
    },
    grid: [
      '................',
      '..P..........P..',
      '.PPP........PPP.',
      '.PRP........PRP.',
      '..PPPPPPPPPPPP..',
      '..PPRPPPPPPRPP..',
      '..PPEEPPPPEEPP..',
      '..PPEKPPPPEKPP..',
      '..PPPPPNNPPPPP..',
      '..PPPPMPPMPPPP..',
      '....CCCCCCCC....',
      '...PPPPPPPPPP...',
      '...PRRPPPPRRP...',
      '...PPPPPPPPPP...',
      '...PPP....PPP...',
      '..PPPP....PPPP..',
    ],
  },
];

export const CAT_SKIN_IDS: string[] = CAT_SKINS.map((s) => s.id);

export function isCatSkinId(value: unknown): value is string {
  return typeof value === 'string' && CAT_SKIN_IDS.includes(value);
}

export function getCatSkin(id: string): CatSkin {
  return CAT_SKINS.find((s) => s.id === id) ?? CAT_SKINS[0];
}

export function defaultLoadout(): string[] {
  return ['orange', 'chonk', 'void'];
}

export function catDisplayName(skinId: string, slot: number): string {
  const skin = getCatSkin(skinId);
  const suffixes = ['', ' Jr.', ' III'];
  return `${skin.name}${suffixes[slot] ?? ''}`;
}
