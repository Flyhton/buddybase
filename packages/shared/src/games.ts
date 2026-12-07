export interface GameCatalogEntry {
  id: string;
  name: string;
  /** Ausführbare Dateien (klein geschrieben, ohne Pfad). */
  exe: string[];
  /**
   * Optional: Der Fenstertitel muss einen dieser Begriffe enthalten. Wird nur
   * lokal zum Zuordnen genutzt und niemals gespeichert oder übertragen.
   */
  titleIncludes?: string[];
}

/**
 * Kuratierte Liste bekannter Spiele. Die Erkennung läuft ausschließlich lokal
 * im Client; an den Server geht nur die Spiel-ID und die aggregierte Dauer.
 */
export const GAME_CATALOG: readonly GameCatalogEntry[] = [
  { id: 'minecraft-java', name: 'Minecraft', exe: ['javaw.exe', 'java.exe'], titleIncludes: ['minecraft'] },
  { id: 'minecraft-bedrock', name: 'Minecraft', exe: ['minecraft.windows.exe'] },
  { id: 'roblox', name: 'Roblox', exe: ['robloxplayerbeta.exe'] },
  { id: 'fortnite', name: 'Fortnite', exe: ['fortniteclient-win64-shipping.exe'] },
  { id: 'among-us', name: 'Among Us', exe: ['among us.exe'] },
  { id: 'brawlhalla', name: 'Brawlhalla', exe: ['brawlhalla.exe'] },
  { id: 'rocket-league', name: 'Rocket League', exe: ['rocketleague.exe'] },
  { id: 'fall-guys', name: 'Fall Guys', exe: ['fallguys_client_game.exe', 'fallguys_client.exe'] },
  { id: 'geometry-dash', name: 'Geometry Dash', exe: ['geometrydash.exe'] },
  { id: 'terraria', name: 'Terraria', exe: ['terraria.exe'] },
  { id: 'stardew-valley', name: 'Stardew Valley', exe: ['stardew valley.exe'] },
  { id: 'the-sims-4', name: 'Die Sims 4', exe: ['ts4_x64.exe', 'ts4.exe'] },
  { id: 'gta-v', name: 'GTA V', exe: ['gta5.exe', 'gta5_enhanced.exe'] },
  { id: 'gta-iv', name: 'GTA IV', exe: ['gtaiv.exe'] },
  { id: 'valorant', name: 'VALORANT', exe: ['valorant-win64-shipping.exe'] },
  { id: 'league-of-legends', name: 'League of Legends', exe: ['league of legends.exe'] },
  { id: 'cs2', name: 'Counter-Strike 2', exe: ['cs2.exe'] },
  { id: 'csgo', name: 'Counter-Strike', exe: ['csgo.exe'] },
  { id: 'overwatch-2', name: 'Overwatch 2', exe: ['overwatch.exe'] },
  { id: 'apex-legends', name: 'Apex Legends', exe: ['r5apex.exe'] },
  { id: 'ea-fc', name: 'EA Sports FC', exe: ['fc24.exe', 'fc25.exe', 'fc26.exe', 'fifa23.exe', 'fifa22.exe'] },
  { id: 'nba-2k', name: 'NBA 2K', exe: ['nba2k24.exe', 'nba2k25.exe', 'nba2k26.exe'] },
  { id: 'forza-horizon-5', name: 'Forza Horizon 5', exe: ['forzahorizon5.exe'] },
  { id: 'forza-motorsport', name: 'Forza Motorsport', exe: ['forzamotorsport.exe'] },
  { id: 'need-for-speed', name: 'Need for Speed', exe: ['needforspeedheat.exe', 'needforspeedunbound.exe'] },
  { id: 'assassins-creed', name: "Assassin's Creed", exe: ['acvalhalla.exe', 'acodyssey.exe', 'acorigins.exe', 'acmirage.exe'] },
  { id: 'spider-man', name: 'Spider-Man', exe: ['spiderman.exe', 'spiderman2.exe', 'spidermanmilesmorales.exe'] },
  { id: 'hogwarts-legacy', name: 'Hogwarts Legacy', exe: ['hogwartslegacy.exe'] },
  { id: 'elden-ring', name: 'Elden Ring', exe: ['eldenring.exe'] },
  { id: 'baldurs-gate-3', name: "Baldur's Gate 3", exe: ['bg3.exe', 'bg3_dx11.exe'] },
  { id: 'palworld', name: 'Palworld', exe: ['palworld-win64-shipping.exe'] },
  { id: 'lethal-company', name: 'Lethal Company', exe: ['lethal company.exe'] },
  { id: 'phasmophobia', name: 'Phasmophobia', exe: ['phasmophobia.exe'] },
  { id: 'garrys-mod', name: "Garry's Mod", exe: ['gmod.exe'] },
  { id: 'team-fortress-2', name: 'Team Fortress 2', exe: ['hl2.exe'], titleIncludes: ['team fortress'] },
  { id: 'half-life-2', name: 'Half-Life 2', exe: ['hl2.exe'], titleIncludes: ['half-life'] },
  { id: 'portal-2', name: 'Portal 2', exe: ['portal2.exe'] },
  { id: 'left-4-dead-2', name: 'Left 4 Dead 2', exe: ['left4dead2.exe'] },
  { id: 'civilization-vi', name: 'Civilization VI', exe: ['civilizationvi.exe', 'civilizationvi_dx12.exe'] },
  { id: 'anno-1800', name: 'Anno 1800', exe: ['anno1800.exe'] },
  { id: 'cities-skylines-2', name: 'Cities: Skylines II', exe: ['cities2.exe'] },
  { id: 'planet-coaster', name: 'Planet Coaster', exe: ['planetcoaster.exe'] },
  { id: 'sea-of-thieves', name: 'Sea of Thieves', exe: ['sotgame.exe'] },
  { id: 'halo-infinite', name: 'Halo Infinite', exe: ['haloinfinite.exe'] },
  { id: 'diablo-iv', name: 'Diablo IV', exe: ['diablo iv.exe'] },
  { id: 'world-of-warcraft', name: 'World of Warcraft', exe: ['wow.exe', 'wowclassic.exe'] },
  { id: 'destiny-2', name: 'Destiny 2', exe: ['destiny2.exe'] },
  { id: 'warframe', name: 'Warframe', exe: ['warframe.x64.exe'] },
  { id: 'path-of-exile', name: 'Path of Exile', exe: ['pathofexile.exe', 'pathofexile_x64.exe', 'pathofexilesteam.exe'] },
  { id: 'dota-2', name: 'Dota 2', exe: ['dota2.exe'] },
  { id: 'rainbow-six-siege', name: 'Rainbow Six Siege', exe: ['rainbowsix.exe', 'rainbowsix_dx11.exe', 'rainbowsix_vulkan.exe'] },
  { id: 'dead-by-daylight', name: 'Dead by Daylight', exe: ['deadbydaylight-win64-shipping.exe'] },
  { id: 'ark', name: 'ARK', exe: ['shootergame.exe'] },
  { id: 'rust', name: 'Rust', exe: ['rustclient.exe'] },
  { id: 'dayz', name: 'DayZ', exe: ['dayz_x64.exe'] },
  { id: 'escape-from-tarkov', name: 'Escape from Tarkov', exe: ['escapefromtarkov.exe'] },
  { id: 'farming-simulator', name: 'Farming Simulator', exe: ['farmingsimulator2022.exe', 'farmingsimulator25.exe'] },
  { id: 'euro-truck-simulator-2', name: 'Euro Truck Simulator 2', exe: ['eurotrucks2.exe'] },
  { id: 'american-truck-simulator', name: 'American Truck Simulator', exe: ['amtrucks.exe'] },
  { id: 'microsoft-flight-simulator', name: 'Microsoft Flight Simulator', exe: ['flightsimulator.exe'] },
  { id: 'beamng-drive', name: 'BeamNG.drive', exe: ['beamng.drive.exe'] },
  { id: 'kerbal-space-program', name: 'Kerbal Space Program', exe: ['ksp_x64.exe', 'ksp2.exe'] },
  { id: 'factorio', name: 'Factorio', exe: ['factorio.exe'] },
  { id: 'rimworld', name: 'RimWorld', exe: ['rimworldwin64.exe'] },
  { id: 'oxygen-not-included', name: 'Oxygen Not Included', exe: ['oxygennotincluded.exe'] },
  { id: 'dont-starve-together', name: "Don't Starve Together", exe: ['dontstarve_steam.exe'] },
  { id: 'human-fall-flat', name: 'Human: Fall Flat', exe: ['humanfallflat.exe'] },
  { id: 'gang-beasts', name: 'Gang Beasts', exe: ['gangbeasts.exe'] },
  { id: 'overcooked-2', name: 'Overcooked! 2', exe: ['overcooked2.exe'] },
  { id: 'it-takes-two', name: 'It Takes Two', exe: ['ittakestwo.exe'] },
  { id: 'unravel-two', name: 'Unravel Two', exe: ['unraveltwo.exe'] },
  { id: 'rayman-legends', name: 'Rayman Legends', exe: ['raymanlegends.exe'] },
  { id: 'trackmania', name: 'Trackmania', exe: ['trackmaniastadium.exe', 'trackmania.exe'] },
];

export interface ForegroundApp {
  exe: string;
  /** Nur lokal für die Zuordnung; wird nie gespeichert oder übertragen. */
  title?: string;
}

export function matchGame(app: ForegroundApp): GameCatalogEntry | null {
  const exe = app.exe.toLowerCase();
  const title = (app.title ?? '').toLowerCase();
  for (const game of GAME_CATALOG) {
    if (!game.exe.includes(exe)) continue;
    if (game.titleIncludes?.length && !game.titleIncludes.some((needle) => title.includes(needle))) continue;
    return game;
  }
  return null;
}
