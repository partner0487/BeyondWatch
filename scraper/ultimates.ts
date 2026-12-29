/**
 * 英雄 ID → 大招英文名稱（官網技能分頁上的名字）。官網沒有標哪個技能是大招，出新英雄時在這裡加一行。
 * ult-icons.ts（開場大招圖）和 abilities.ts（英雄技能）共用。
 */
export const ULTIMATES: Record<string, string> = {
  ana: 'Nano Boost', anran: 'Vermillion Ascent', ashe: 'B.O.B.', baptiste: 'Amplification Matrix',
  bastion: 'Configuration: Artillery', brigitte: 'Rally', cassidy: 'Deadeye', dmon: 'Limit Break',
  dva: 'Self-Destruct', doctrine: 'Deliverance', domina: 'Panopticon', doomfist: 'Meteor Strike',
  echo: 'Duplicate', emre: 'Override Protocol', freja: 'Bola Shot', genji: 'Dragonblade',
  hanzo: 'Dragonstrike', hazard: 'Downpour', hudson: 'Lights Out', illari: 'Captive Sun',
  'jetpack-cat': 'Catnapper', 'junker-queen': 'Rampage', junkrat: 'RIP-Tire', juno: 'Orbital Ray',
  kiriko: 'Kitsune Rush', lifeweaver: 'Tree of Life', lucio: 'Sound Barrier', mauga: 'Cage Fight',
  mei: 'Blizzard', mercy: 'Valkyrie', mizuki: 'Kekkai Sanctuary', moira: 'Coalescence',
  orisa: 'Terra Surge', pharah: 'Barrage', ramattra: 'Annihilation', reaper: 'Death Blossom',
  reinhardt: 'Earthshatter', roadhog: 'Whole Hog', shion: 'Satsuriku Spree', sierra: 'Trailblazer',
  sigma: 'Gravitic Flux', sojourn: 'Overclock', 'soldier-76': 'Tactical Visor', sombra: 'EMP',
  symmetra: 'Photon Barrier', torbjorn: 'Molten Core', tracer: 'Pulse Bomb', vendetta: 'Sundering Blade',
  venture: 'Tectonic Shock', widowmaker: 'Infra-Sight', winston: 'Primal Rage', 'wrecking-ball': 'Minefield',
  wuyang: 'Tidal Blast', zarya: 'Graviton Surge', zenyatta: 'Transcendence',
}
