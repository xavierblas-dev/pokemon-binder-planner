// Seed data for the binder planner.
// Card entries are PokéAPI pokemon names ("gengar", "gengar-mega", "articuno-galar"),
// or objects { label, species } for cards that aren't a single Pokémon (e.g. Tag Team cards).

const TYPES = [
  { id: 'normal', name: 'Normal', color: '#A8A77A' },
  { id: 'fire', name: 'Fire', color: '#EE8130' },
  { id: 'water', name: 'Water', color: '#6390F0' },
  { id: 'grass', name: 'Grass', color: '#7AC74C' },
  { id: 'electric', name: 'Electric', color: '#F7D02C' },
  { id: 'ice', name: 'Ice', color: '#96D9D6' },
  { id: 'fighting', name: 'Fighting', color: '#C22E28' },
  { id: 'poison', name: 'Poison', color: '#A33EA1' },
  { id: 'ground', name: 'Ground', color: '#E2BF65' },
  { id: 'flying', name: 'Flying', color: '#A98FF3' },
  { id: 'psychic', name: 'Psychic', color: '#F95587' },
  { id: 'bug', name: 'Bug', color: '#A6B91A' },
  { id: 'rock', name: 'Rock', color: '#B6A136' },
  { id: 'ghost', name: 'Ghost', color: '#735797' },
  { id: 'dragon', name: 'Dragon', color: '#6F35FC' },
  { id: 'dark', name: 'Dark', color: '#705746' },
  { id: 'steel', name: 'Steel', color: '#B7B7CE' },
  { id: 'fairy', name: 'Fairy', color: '#D685AD' },
];

// Every Mega form listed by PokéAPI (includes Legends: Z-A + Mega Dimension), Nov 2026.
const KNOWN_MEGAS = new Set(`venusaur-mega charizard-mega-x charizard-mega-y blastoise-mega alakazam-mega gengar-mega
kangaskhan-mega pinsir-mega gyarados-mega aerodactyl-mega mewtwo-mega-x mewtwo-mega-y ampharos-mega scizor-mega
heracross-mega houndoom-mega tyranitar-mega blaziken-mega gardevoir-mega mawile-mega aggron-mega medicham-mega
manectric-mega banette-mega absol-mega garchomp-mega lucario-mega abomasnow-mega latias-mega latios-mega swampert-mega
sceptile-mega sableye-mega altaria-mega gallade-mega audino-mega sharpedo-mega slowbro-mega steelix-mega pidgeot-mega
glalie-mega diancie-mega metagross-mega rayquaza-mega camerupt-mega lopunny-mega salamence-mega beedrill-mega
clefable-mega victreebel-mega starmie-mega dragonite-mega meganium-mega feraligatr-mega skarmory-mega froslass-mega
emboar-mega excadrill-mega scolipede-mega scrafty-mega eelektross-mega chandelure-mega chesnaught-mega delphox-mega
greninja-mega pyroar-mega floette-mega malamar-mega barbaracle-mega dragalge-mega hawlucha-mega zygarde-mega drampa-mega
falinks-mega raichu-mega-x raichu-mega-y chimecho-mega absol-mega-z staraptor-mega garchomp-mega-z lucario-mega-z
heatran-mega darkrai-mega golurk-mega meowstic-male-mega crabominable-mega golisopod-mega magearna-mega
magearna-original-mega zeraora-mega scovillain-mega glimmora-mega tatsugiri-curly-mega tatsugiri-droopy-mega
tatsugiri-stretchy-mega baxcalibur-mega meowstic-female-mega`.split(/\s+/));

// Base species of every starter line (Gen 1–9).
const STARTER_BASES = new Set(`bulbasaur charmander squirtle chikorita cyndaquil totodile treecko torchic mudkip
turtwig chimchar piplup snivy tepig oshawott chespin fennekin froakie rowlet litten popplio grookey scorbunny sobble
sprigatito fuecoco quaxly`.split(/\s+/));

const F = (name, cards, note) => ({ name, cards: cards.trim().split(/\s+/), note: note || '' });

const TYPE_SEED = {
  normal: {
    families: [
      F('Whismur line', 'whismur loudred exploud'),
      F('Slakoth line', 'slakoth vigoroth slaking'),
      F('Lillipup line', 'lillipup herdier stoutland'),
      F('Buneary line', 'buneary lopunny lopunny-mega'),
      F('Igglybuff line', 'igglybuff jigglypuff wigglytuff', 'Igglybuff makes this 3-stage, so it qualifies.'),
      F('Happiny line', 'happiny chansey blissey'),
    ],
    bench: [F('Porygon line', 'porygon porygon2 porygon-z')],
  },
  fire: {
    families: [
      F('Houndour line', 'houndour houndoom houndoom-mega', 'Saved selection.'),
      F('Numel line', 'numel camerupt camerupt-mega', 'Saved selection.'),
      F('Litwick line', 'litwick lampent chandelure chandelure-mega', 'Saved selection. Mega Chandelure confirmed (Legends: Z-A).'),
      F('Litleo line', 'litleo pyroar pyroar-mega', 'Saved selection. Mega Pyroar confirmed (Legends: Z-A).'),
      F('Fletchling line', 'fletchling fletchinder talonflame', 'Fire/Flying. Fills the thin Fire page.'),
    ],
    bench: [F('Magby line', 'magby magmar magmortar', 'Overlaps the Rivalry page (Magmar/Magmortar).')],
  },
  water: {
    families: [
      F('Magikarp line', 'magikarp gyarados gyarados-mega', 'Saved selection.'),
      F('Carvanha line', 'carvanha sharpedo sharpedo-mega', 'Saved selection.'),
      F('Staryu line', 'staryu starmie starmie-mega', 'Saved selection. Mega Starmie confirmed (Legends: Z-A).'),
      F('Poliwag line', 'poliwag poliwhirl poliwrath politoed'),
      F('Horsea line', 'horsea seadra kingdra'),
    ],
    bench: [
      F('Tympole line', 'tympole palpitoad seismitoad'),
      F('Lotad line', 'lotad lombre ludicolo'),
    ],
  },
  grass: {
    families: [
      F('Snover line', 'snover abomasnow abomasnow-mega', 'Saved selection.'),
      F('Budew line', 'budew roselia roserade', 'Saved selection.'),
      F('Cacnea line', 'cacnea cacturne', 'Saved selection, but breaks the rule: 2-stage with no Mega.'),
      F('Bellsprout line', 'bellsprout weepinbell victreebel victreebel-mega', 'Mega Victreebel confirmed (Legends: Z-A).'),
      F('Hoppip line', 'hoppip skiploom jumpluff'),
    ],
    bench: [
      F('Seedot line', 'seedot nuzleaf shiftry'),
      F('Capsakid line', 'capsakid scovillain scovillain-mega', 'Grass/Fire. Mega Scovillain confirmed (Mega Dimension).'),
    ],
  },
  electric: {
    families: [
      F('Mareep line', 'mareep flaaffy ampharos ampharos-mega', 'Saved selection.'),
      F('Shinx line', 'shinx luxio luxray', 'Saved selection.'),
      F('Electrike line', 'electrike manectric manectric-mega', 'Saved selection.'),
      F('Tynamo line', 'tynamo eelektrik eelektross eelektross-mega', 'Mega Eelektross confirmed (Legends: Z-A).'),
    ],
    bench: [
      F('Pichu line', 'pichu pikachu raichu raichu-mega-x raichu-mega-y', 'Overlaps the Rivalry page (Pikachu).'),
      F('Elekid line', 'elekid electabuzz electivire', 'Overlaps the Rivalry page (Electabuzz/Electivire).'),
    ],
  },
  ice: {
    families: [
      F('Swinub line', 'swinub piloswine mamoswine'),
      F('Snorunt line', 'snorunt glalie glalie-mega froslass froslass-mega', 'Both Megas confirmed.'),
      F('Vanillite line', 'vanillite vanillish vanilluxe'),
      F('Spheal line', 'spheal sealeo walrein'),
      F('Crabrawler line', 'crabrawler crabominable crabominable-mega', 'Fighting → Fighting/Ice. Mega Crabominable (Mega Dimension).'),
    ],
    bench: [F('Frigibax line', 'frigibax arctibax baxcalibur baxcalibur-mega', 'Dragon/Ice. Mega Baxcalibur (Mega Dimension).')],
  },
  fighting: {
    families: [
      F('Machop line', 'machop machoke machamp'),
      F('Riolu line', 'riolu lucario lucario-mega lucario-mega-z'),
      F('Timburr line', 'timburr gurdurr conkeldurr'),
      F('Mankey line', 'mankey primeape annihilape'),
      F('Scraggy line', 'scraggy scrafty scrafty-mega', 'Dark/Fighting. Mega Scrafty confirmed (Legends: Z-A).'),
    ],
    bench: [F('Tyrogue line', 'tyrogue hitmonlee hitmonchan hitmontop', '2-stage, no Mega: fails the rule.')],
  },
  poison: {
    families: [
      F('Nidoran♀ line', 'nidoran-f nidorina nidoqueen'),
      F('Nidoran♂ line', 'nidoran-m nidorino nidoking'),
      F('Zubat line', 'zubat golbat crobat'),
      F('Oddish line', 'oddish gloom vileplume bellossom'),
      F('Skrelp line', 'skrelp dragalge dragalge-mega', 'Mega Dragalge confirmed (Legends: Z-A).'),
    ],
    bench: [
      F('Skorupi line', 'skorupi drapion', 'From the old shortlist. 2-stage, no Mega.'),
      F('Mareanie line', 'mareanie toxapex', 'From the old shortlist. 2-stage, no Mega.'),
    ],
  },
  ground: {
    families: [
      F('Geodude line', 'geodude graveler golem'),
      F('Rhyhorn line', 'rhyhorn rhydon rhyperior'),
      F('Trapinch line', 'trapinch vibrava flygon'),
      F('Gible line', 'gible gabite garchomp garchomp-mega garchomp-mega-z'),
      F('Drilbur line', 'drilbur excadrill excadrill-mega', 'Mega Excadrill confirmed (Legends: Z-A).'),
    ],
    bench: [],
  },
  flying: {
    families: [
      F('Pidgey line', 'pidgey pidgeotto pidgeot pidgeot-mega'),
      F('Starly line', 'starly staravia staraptor staraptor-mega', 'Mega Staraptor confirmed (Mega Dimension).'),
      F('Rookidee line', 'rookidee corvisquire corviknight'),
      F('Pidove line', 'pidove tranquill unfezant'),
    ],
    bench: [],
  },
  psychic: {
    families: [
      F('Ralts line', 'ralts kirlia gardevoir gardevoir-mega gallade gallade-mega', 'Saved selection.'),
      F('Slowpoke line', 'slowpoke slowbro slowbro-mega slowking', 'Saved selection.'),
      F('Abra line', 'abra kadabra alakazam alakazam-mega', 'Saved selection.'),
      F('Gastly line', 'gastly haunter gengar gengar-mega', 'Saved selection (Ghost/Poison, placed on Psychic).'),
      F('Beldum line', 'beldum metang metagross metagross-mega', 'Saved selection.'),
      F('Meditite line', 'meditite medicham medicham-mega', 'Saved selection.'),
      F('Chingling line', 'chingling chimecho chimecho-mega', 'Mega Chimecho (Mega Dimension). Fills the 2nd spread.'),
    ],
    bench: [
      F('Espurr line', 'espurr meowstic-male meowstic-male-mega meowstic-female meowstic-female-mega'),
      F('Hatenna line', 'hatenna hattrem hatterene'),
      F('Gothita line', 'gothita gothorita gothitelle'),
      F('Solosis line', 'solosis duosion reuniclus'),
    ],
  },
  bug: {
    families: [
      F('Weedle line', 'weedle kakuna beedrill beedrill-mega'),
      F('Caterpie line', 'caterpie metapod butterfree'),
      F('Venipede line', 'venipede whirlipede scolipede scolipede-mega', 'Mega Scolipede confirmed (Legends: Z-A).'),
      F('Sewaddle line', 'sewaddle swadloon leavanny'),
    ],
    bench: [
      F('Wimpod line', 'wimpod golisopod golisopod-mega', 'Mega Golisopod (Mega Dimension).'),
      F('Grubbin line', 'grubbin charjabug vikavolt'),
      F('Blipbug line', 'blipbug dottler orbeetle'),
      F('Wurmple line', 'wurmple silcoon beautifly cascoon dustox'),
    ],
  },
  rock: {
    families: [
      F('Larvitar line', 'larvitar pupitar tyranitar tyranitar-mega'),
      F('Roggenrola line', 'roggenrola boldore gigalith'),
      F('Rolycoly line', 'rolycoly carkol coalossal'),
      F('Nacli line', 'nacli naclstack garganacl'),
      F('Binacle line', 'binacle barbaracle barbaracle-mega', 'Mega Barbaracle confirmed (Legends: Z-A).'),
    ],
    bench: [F('Glimmet line', 'glimmet glimmora glimmora-mega', 'Mega Glimmora (Mega Dimension).')],
  },
  ghost: {
    families: [
      F('Duskull line', 'duskull dusclops dusknoir'),
      F('Shuppet line', 'shuppet banette banette-mega'),
      F('Honedge line', 'honedge doublade aegislash'),
      F('Dreepy line', 'dreepy drakloak dragapult'),
      F('Golett line', 'golett golurk golurk-mega', 'Mega Golurk (Mega Dimension).'),
    ],
    bench: [],
  },
  dragon: {
    families: [
      F('Dratini line', 'dratini dragonair dragonite dragonite-mega', 'Mega Dragonite confirmed (Legends: Z-A).'),
      F('Bagon line', 'bagon shelgon salamence salamence-mega'),
      F('Axew line', 'axew fraxure haxorus'),
      F('Goomy line', 'goomy sliggoo goodra'),
    ],
    bench: [F('Jangmo-o line', 'jangmo-o hakamo-o kommo-o')],
  },
  dark: {
    families: [
      F('Deino line', 'deino zweilous hydreigon'),
      F('Sandile line', 'sandile krokorok krookodile'),
      F('Inkay line', 'inkay malamar malamar-mega', 'Mega Malamar confirmed (Legends: Z-A).'),
      F('Pawniard line', 'pawniard bisharp kingambit'),
      F('Impidimp line', 'impidimp morgrem grimmsnarl'),
    ],
    bench: [],
  },
  steel: {
    families: [
      F('Magnemite line', 'magnemite magneton magnezone'),
      F('Onix line', 'onix steelix steelix-mega'),
      F('Scyther line', 'scyther scizor scizor-mega'),
      F('Aron line', 'aron lairon aggron aggron-mega'),
      F('Klink line', 'klink klang klinklang'),
    ],
    bench: [],
  },
  fairy: {
    families: [
      F('Cleffa line', 'cleffa clefairy clefable clefable-mega', 'Mega Clefable confirmed (Legends: Z-A).'),
      F('Togepi line', 'togepi togetic togekiss'),
      F('Azurill line', 'azurill marill azumarill'),
      F('Flabébé line', 'flabebe floette florges floette-mega', 'The Mega belongs to Eternal Flower Floette.'),
    ],
    bench: [F('Tinkatink line', 'tinkatink tinkatuff tinkaton')],
  },
};

const LEGEND_MAIN = [
  F('Mewtwo', 'mewtwo mewtwo-mega-x mewtwo-mega-y'),
  F('Tower duo', 'lugia ho-oh'),
  F('Eon duo', 'latias latias-mega latios latios-mega'),
  F('Sinnoh', 'heatran heatran-mega cresselia'),
  F('Type: Null', 'type-null silvally'),
  F('Galar heroes', 'zacian zamazenta eternatus'),
  F('Kubfu', 'kubfu urshifu-single-strike urshifu-rapid-strike'),
  F('Calyrex & steeds', 'calyrex glastrier spectrier calyrex-ice calyrex-shadow'),
  F('Paldea', 'koraidon miraidon ogerpon terapagos'),
];

const LEGEND_GROUPS = [
  F('Legendary birds', 'articuno zapdos moltres articuno-galar zapdos-galar moltres-galar'),
  F('Legendary beasts', 'raikou entei suicune'),
  F('Legendary giants', 'regirock regice registeel regieleki regidrago regigigas'),
  F('Lake guardians', 'uxie mesprit azelf'),
  F('Swords of Justice', 'cobalion terrakion virizion keldeo', 'Keldeo is Mythical but kept with its group.'),
  F('Forces of Nature', 'tornadus thundurus landorus enamorus'),
  F('Guardian deities', 'tapu-koko tapu-lele tapu-bulu tapu-fini'),
  F('Treasures of Ruin', 'wo-chien chien-pao ting-lu chi-yu'),
  F('Loyal Three', 'okidogi munkidori fezandipiti'),
  F('Weather trio', 'kyogre kyogre-primal groudon groudon-primal rayquaza rayquaza-mega'),
  F('Creation trio', 'dialga dialga-origin palkia palkia-origin giratina giratina-origin'),
  F('Tao trio', 'reshiram zekrom kyurem kyurem-black kyurem-white'),
  F('Aura trio', 'xerneas yveltal zygarde zygarde-mega'),
  F('Light trio', 'cosmog cosmoem solgaleo lunala necrozma'),
];

const MYTHICALS = [
  F('Gen I–II', 'mew celebi'),
  F('Gen III', 'jirachi deoxys'),
  F('Gen IV', 'phione manaphy darkrai darkrai-mega shaymin arceus'),
  F('Gen V', 'victini meloetta genesect', 'Keldeo is with the Swords of Justice.'),
  F('Gen VI', 'diancie diancie-mega hoopa volcanion'),
  F('Gen VII (a)', 'magearna magearna-mega marshadow'),
  F('Gen VII (b)', 'zeraora zeraora-mega meltan melmetal'),
  F('Gen VIII–IX', 'zarude pecharunt'),
];

const RIVALRY = [
  { name: 'Reshiram × Charizard', note: '', cards: ['reshiram', { label: 'Reshiram & Charizard GX', species: 'reshiram' }, 'charizard', 'charizard-mega-x', 'charizard-mega-y'] },
  { name: 'Zekrom × Pikachu', note: '', cards: ['zekrom', { label: 'Pikachu & Zekrom GX', species: 'zekrom' }, 'pikachu'] },
  F('Magmar vs Electabuzz', 'magmar magmortar electabuzz electivire'),
];

function buildSeed() {
  let n = 0;
  const withIds = (list, prefix) => list.map(f => ({ ...f, id: `${prefix}-${++n}` }));
  return {
    version: 1,
    settings: { binderPockets: 360, requireMega: true },
    pockets: {},
    sections: [
      {
        id: 'types', title: 'Type spreads', kind: 'type',
        pages: TYPES.map(t => ({
          id: t.id, title: t.name, type: t.id,
          families: withIds(TYPE_SEED[t.id].families, t.id),
          bench: withIds(TYPE_SEED[t.id].bench, t.id),
        })),
      },
      {
        id: 'legendary', title: 'Legendaries', kind: 'group',
        pages: [
          { id: 'legend-main', title: 'Main Legendaries', families: withIds(LEGEND_MAIN, 'lm'), bench: [] },
          { id: 'legend-groups', title: 'Trios & groups', families: withIds(LEGEND_GROUPS, 'lg'), bench: [] },
        ],
      },
      {
        id: 'mythical', title: 'Mythicals', kind: 'group',
        pages: [{ id: 'mythicals', title: 'Mythicals', families: withIds(MYTHICALS, 'my'), bench: [] }],
      },
      {
        id: 'special', title: 'Special pages', kind: 'special',
        pages: [{ id: 'rivalry', title: 'Rivalry', families: withIds(RIVALRY, 'rv'), bench: [] }],
      },
    ],
  };
}
