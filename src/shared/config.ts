// Server settings. Keys mirror the original game's Game.ini so server owners
// can configure the same things, plus a few extras for this game.

export interface ServerConfig {
  ServerName: string;
  ServerMOTD: string;
  MaxPlayers: number;
  Password: string;
  CommunityWebsite: string;
  ServerTag: string;
  CoopPlay: boolean;          // everyone spawns at CoopSpawn and is on one team
  CoopSpawn: number;          // index of the starting outpost used for coop
  PVP: boolean;
  TentDecay: boolean;         // tents vanish if not upgraded in TentUpgradeHours
  MaxTents: number;           // hard cap on tents/houses per player
  ChestRespawnTime: number;   // s, maximum loot chest respawn time
  DisableWanderingTraders: boolean;
  AdminIDs: string;           // space separated player ids
  SaveBackups: boolean;
  // Extras
  Hardcore: boolean;
  Cheats: boolean;            // test version: everyone may use the cheat menu          // lose 30% of mk on death
  DayLengthMinutes: number;   // full day/night cycle
  TentUpgradeHours: number;   // original: 24
  HouseDecayMinutesPerWood: number;
  AirdropIntervalMinutes: number;
  HeliCrashIntervalMinutes: number;
  WreckIntervalMinutes: number; // a shipwreck drifts ashore
  EventWarningMinutes: number; // airdrop announcement lead time (original: 10)
  Bots: number;               // AI researchers (offline / empty servers)
  Seed: number;
}

export const DEFAULT_CONFIG: ServerConfig = {
  ServerName: '노르빅 섬',
  ServerMOTD: '노르빅 제도에 오신 것을 환영합니다!',
  MaxPlayers: 32,
  Password: '',
  CommunityWebsite: '',
  ServerTag: 'none',
  CoopPlay: false,
  CoopSpawn: 0,
  PVP: true,
  TentDecay: true,
  MaxTents: 2,
  ChestRespawnTime: 600,
  DisableWanderingTraders: false,
  AdminIDs: '',
  SaveBackups: false,
  Hardcore: false,
  Cheats: false,
  DayLengthMinutes: 24,
  TentUpgradeHours: 24,
  HouseDecayMinutesPerWood: 6,
  AirdropIntervalMinutes: 30,
  HeliCrashIntervalMinutes: 45,
  WreckIntervalMinutes: 60,
  EventWarningMinutes: 10,
  Bots: 6,
  Seed: 20260214,
};

export function parseIni(text: string, base: ServerConfig = DEFAULT_CONFIG): ServerConfig {
  const cfg: ServerConfig = { ...base };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith(';') || line.startsWith('#') || line.startsWith('[')) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    let key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    if (key === 'AdminSteamID') key = 'AdminIDs';
    if (key === 'Tag') key = 'ServerTag';
    if (!(key in cfg)) continue;
    const cur = (cfg as unknown as Record<string, unknown>)[key];
    let parsed: unknown = value;
    if (typeof cur === 'boolean') parsed = /^(true|1|yes)$/i.test(value);
    else if (typeof cur === 'number') {
      const n = Number(value);
      if (!Number.isFinite(n)) continue;
      parsed = n;
    }
    (cfg as unknown as Record<string, unknown>)[key] = parsed;
  }
  return cfg;
}
