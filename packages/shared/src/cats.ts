export interface CatSkin {
  id: string;
  name: string;
  title: string;
  blurb: string;
  colors: Record<string, string>;
  /** 24x24 pixel grid. Tokens: O main fur, D dark fur, S shade, L light fur, K ink, E eye base, P pupil/iris, W eye glint, N nose, M mouth/inner ear, B blush, C team collar, G shades lens, H lens glint, Y gold bell. */
  grid: string[];
}

/** All cats use the same 24x24 grid rendered at 2x (48x48 logical pixels) with an automatic dark outline and procedural whiskers. */
export const CAT_GRID_SIZE = 24;

export const CAT_SKINS: CatSkin[] = [
  {
    id: 'orange',
    name: 'Rusty',
    title: 'Angry Orange',
    blurb: 'Small, furious, and convinced the wind is personally against him.',
    colors: { O: '#ff9a3c', D: '#e06a1f', S: '#c9561a', L: '#ffd9a8', K: '#2a1610', E: '#fff8e8', P: '#3fae5a', W: '#ffffff', N: '#ff7d9c', M: '#ffb0c0', B: '#ffb48a', G: '#1b1b26', H: '#8de1ff', Y: '#ffd23f' },
    grid: [
      '........................',
      '....OO............OO....',
      '...OOOO..........OOOO...',
      '...OMMO..........OMMO...',
      '..OOMMOO........OOMMOO..',
      '...OOOOOOOOOOOOOOOOOO...',
      '..OOOOOOOOOOOOOOOOOOOO..',
      '..OOOOOOOOOOOOOOOOOOOO..',
      '..OODDOOOOOOOOOOOODDOO..',
      '..OOOKKKKKOOOOKKKKKOOO..',
      '..OOKEEEEKOOOOKEEEEKOO..',
      '.OOOKWPPEKOOOOKEPPWKOOO.',
      '.OOOKEPPEKOOOOKEPPEKOOO.',
      '.OOOKEEEEKOOOOKEEEEKOOO.',
      '..OOOLLLLLLNNLLLLLLOOO..',
      '...OOLLLLLMMMMLLLLLOO...',
      '.....CCCCCCCCCCCCCC..DO.',
      '.....CCCCCCYYCCCCCC..OOD',
      '.....OOOLLLLLLLLOOO.....',
      '....OODOLLLLLLLLODOO....',
      '....OOOOLLLDDLLLOOOO.OOD',
      '.....OOOOO....OOOOO.ODO.',
      '....OOOOOO....OOOOOO....',
      '........................',
    ],
  },
  {
    id: 'chonk',
    name: 'Chonk',
    title: 'Round Grey Boy',
    blurb: 'Technically a cat. Mostly a boulder with opinions.',
    colors: { O: '#9aa3b2', D: '#6f7888', S: '#565e6e', L: '#dbe1ea', K: '#1b1e26', E: '#fff8e8', P: '#5a8fd8', W: '#ffffff', N: '#ff8fa3', M: '#ffc0cc', B: '#ffb3c1', G: '#1b1b26', H: '#8de1ff', Y: '#ffd23f' },
    grid: [
      '........................',
      '....OO............OO....',
      '...OOOO..........OOOO...',
      '...OMMO..........OMMO...',
      '..OOMMOO........OOMMOO..',
      '...OOOOOOOOOOOOOOOOOO...',
      '..OOOOOOOOOOOOOOOOOOOO..',
      '..OOOOOOOOOOOOOOOOOOOO..',
      '..OODDOOOOOOOOOOOODDOO..',
      '..OOOKKKKKOOOOKKKKKOOO..',
      '..OOKEEEEKOOOOKEEEEKOO..',
      '.OOOKWPPEKOOOOKEPPWKOOO.',
      '.OOOKEPPEKOOOOKEPPEKOOO.',
      '.OOOKEEEEKOOOOKEEEEKOOO.',
      '..OOOLLLLLLNNLLLLLLOOO..',
      '..OOLLLLLLMMMMLLLLLL....',
      '....CCCCCCCCCCCCCCCC....',
      '....CCCCCCCYYCCCCCCC....',
      '...OOOLLLLLLLLLLLLOO....',
      '..OOOLLLLLLLLLLLLLLO.D..',
      '..OOOLLLLLLOOLLLLLLO.OD.',
      '..OOOOOOLLOOOOLLOOOOOO..',
      '..OOOOOOOOOOOOOOOOOODO..',
      '........................',
    ],
  },
  {
    id: 'void',
    name: 'Void',
    title: 'Grumpy Black Cat',
    blurb: 'Has never approved of anything, including this match.',
    colors: { O: '#343346', D: '#1e1d2b', S: '#13121c', L: '#5a5878', K: '#0c0b12', E: '#ffd84a', P: '#1a1420', W: '#fff7c2', N: '#c98a9a', M: '#8a6a7a', B: '#5a5975', G: '#1b1b26', H: '#8de1ff', Y: '#ffd23f' },
    grid: [
      '........................',
      '....OO............OO....',
      '...OOOO..........OOOO...',
      '...OMMO..........OMMO...',
      '..OOMMOO........OOMMOO..',
      '...OOOOOOOOOOOOOOOOOO...',
      '..OOOOOOOOOOOOOOOOOOOO..',
      '..OOOOOOOOOOOOOOOOOOOO..',
      '..OOOOOOOOOOOOOOOOOOOO..',
      '..OOKKKKKKKOOKKKKKKKOO..',
      '..OOKEEEEKOOOOKEEEEKOO..',
      '.OOOKWPPEKOOOOKEPPWKOOO.',
      '.OOOKEPPEKOOOOKEPPEKOOO.',
      '.OOOKEEEEKOOOOKEEEEKOOO.',
      '..OOOLLLLLLNNLLLLLLOOO..',
      '...OOLLLLLMMMMLLLLLOO...',
      '.....CCCCCCCCCCCCCC..DO.',
      '.....CCCCCCYYCCCCCC..OOD',
      '.....OOOLLLLLLLLOOO..DOO',
      '....OOOLLLLLLLLLLOOO.ODO',
      '....OOOOLLLDDLLLOOOO.OOD',
      '.....OOOOO....OOOOO.ODO.',
      '....OOOOOO....OOOOOO....',
      '........................',
    ],
  },
  {
    id: 'marshmallow',
    name: 'Marshmallow',
    title: 'Innocent White Cat',
    blurb: 'Would never hurt a fly. Will absolutely vaporize your team.',
    colors: { O: '#f7f2e8', D: '#d8cfc0', S: '#b8ae9e', L: '#ffffff', K: '#2b2430', E: '#ffffff', P: '#2f9bff', W: '#bfe4ff', N: '#ff9fb5', M: '#ffc5d0', B: '#ffc2d1', G: '#1b1b26', H: '#8de1ff', Y: '#ffd23f' },
    grid: [
      '........................',
      '....OO............OO....',
      '...OOOO..........OOOO...',
      '...OMMO..........OMMO...',
      '..OOMMOO........OOMMOO..',
      '...OOOOOOOOOOOOOOOOOO...',
      '..OOOOOOOOOOOOOOOOOOOO..',
      '..OOOOOOOOOOOOOOOOOOOO..',
      '..OOOOOOOOOOOOOOOOOOOO..',
      '..OOOOOOOOOOOOOOOOOOOO..',
      '..OOEEEEEEOOOOEEEEEEOO..',
      '.OOOEWPPEEOOOOEEPPEEOOO.',
      '.OOOEEPPEEOOOOEEPWEEOOO.',
      '.OOBEEEEEEOOOOEEEEEEBOO.',
      '..OOOLLLLLLNNLLLLLLOOO..',
      '...OOLLLLMMMMMMLLLLOO...',
      '.....CCCCCCCCCCCCCC..DO.',
      '.....CCCCCCYYCCCCCC..OOD',
      '.....OOOLLLLLLLLOOO..DOO',
      '....OOOLLLLLLLLLLOOO.ODO',
      '....OOOOLLLDDLLLOOOO.OOD',
      '.....OOOOO....OOOOO.ODO.',
      '....OOOOOO....OOOOOO....',
      '........................',
    ],
  },
  {
    id: 'cool',
    name: 'Ziggy',
    title: 'Cool Ginger',
    blurb: 'Too cool for aiming. Wears sunglasses at night and underground.',
    colors: { O: '#f08a2c', D: '#c05a18', S: '#9a4210', L: '#ffd29a', K: '#1a1418', E: '#fff8e8', P: '#3fae5a', W: '#ffffff', N: '#ff7a9a', M: '#7a2b1f', B: '#ffb48a', G: '#17161f', H: '#8de1ff', Y: '#ffd23f' },
    grid: [
      '........................',
      '....OO............OO....',
      '...OOOO..........OOOO...',
      '...OMMO..........OMMO...',
      '..OOMMOO........OOMMOO..',
      '...OOOOOOOOOOOOOOOOOO...',
      '..OOOOOOOOOOOOOOOOOOOO..',
      '..OOOOOOOOOOOOOOOOOOOO..',
      '..OODDOOOOOOOOOOOODDOO..',
      '..OOOOOOOOOOOOOOOOOOOO..',
      '..OOKKKKKKOOOOKKKKKKOO..',
      '.OOOKGGGGKOOOOKGGGGKOOO.',
      '.OOOKGHGGKOOOOKGGHGKOOO.',
      '.OOOKGGGGKOOOOKGGGGKOOO.',
      '..OOKKKKKKNNNNKKKKKKOO..',
      '...OOLLLLLMMMMLLLLLOO...',
      '.....CCCCCCCCCCCCCC..DO.',
      '.....CCCCCCYYCCCCCC..OOD',
      '.....OOOLLLLLLLLOOO..DOO',
      '....OOOLLLLLLLLLLOOO.ODO',
      '....OOOOLLLDDLLLOOOO.OOD',
      '.....OOOOO....OOOOO.ODO.',
      '....OOOOOO....OOOOOO....',
      '........................',
    ],
  },
  {
    id: 'wrinkles',
    name: 'Wrinkles',
    title: 'Hairless Thinker',
    blurb: 'Not a single thought behind those eyes. Extremely dangerous.',
    colors: { O: '#f2b6a0', D: '#d98a76', S: '#b56a58', L: '#ffe0d2', K: '#3a1e24', E: '#ffffff', P: '#1e1e2e', W: '#ffffff', N: '#d96b7a', M: '#b25a66', B: '#f08f8f', G: '#1b1b26', H: '#8de1ff', Y: '#ffd23f' },
    grid: [
      '........................',
      '....OO............OO....',
      '...OOOO..........OOOO...',
      '...OMMO..........OMMO...',
      '..OOMMOO........OOMMOO..',
      '...OOOOOOOOOOOOOOOOOO...',
      '..OOOOOOOOOOOOOOOOOOOO..',
      '..OODDOOOOOOOOOOOODDOO..',
      '..OOOOODOOOOOOOODOOOOO..',
      '..OOOOOOOOOOOOOOOOOOOO..',
      '..OOKEEEEKOOOOKEEEEKOO..',
      '.OOOKPPEEKOOOOKEPPEKOOO.',
      '.OOOKPPEEKOOOOKEPPEKOOO.',
      '.OOOKEEEEKOOOOKEEEEKOOO.',
      '..OOOLLLLLLNNLLLLLLOOO..',
      '...OOLLLLLMMMMLLLLLO....',
      '.....CCCCCCCCCCCCCC...D.',
      '.....CCCCCCYYCCCCCC...O.',
      '.....OOOOLLLLLLOOOO...DO',
      '....OOOLLLLLLLLLLOOO.O..',
      '....OODOLLDOODLLODOO.O..',
      '.....OOOL......LOOO.O...',
      '....OOOO........OOOO....',
      '........................',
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
