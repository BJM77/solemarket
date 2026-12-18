/**
 * Named Setup Profiles + "Same as last card" listing defaults for List Test.
 * Persisted in localStorage so sellers configure their desk/show setup once.
 */
import type { Background } from '@/lib/autocard/detect';
import type { Sleeve } from '@/lib/autocard/sleeve';

export type BackdropStyle = 'original' | 'studio-grey' | 'studio-white';
export type BundleTierChoice = 'none' | 'bronze' | 'silver';

export interface SetupProfile {
  id: string;
  name: string;
  background: Background;
  sleeve: Sleeve;
  autoSleeve: boolean;
  torch: boolean;
  holoDualLight: boolean;
  backdrop: BackdropStyle;
  autoSharpen: boolean;
  includeCornerCrops: boolean;
  minBqi: number;
  rapidHandsFree: boolean;
  matHex?: string;
}

export interface LastCardDefaults {
  price: string;
  tier: BundleTierChoice;
  condition: string;
  setName: string;
}

export const BUILTIN_PROFILES: SetupProfile[] = [
  {
    id: 'home-black-mat',
    name: 'Home desk (black mat)',
    background: 'black',
    sleeve: 'none',
    autoSleeve: true,
    torch: false,
    holoDualLight: false,
    backdrop: 'studio-grey',
    autoSharpen: true,
    includeCornerCrops: true,
    minBqi: 70,
    rapidHandsFree: true,
  },
  {
    id: 'card-show',
    name: 'Card show (no mat)',
    background: 'auto',
    sleeve: 'soft',
    autoSleeve: true,
    torch: false,
    holoDualLight: true,
    backdrop: 'studio-white',
    autoSharpen: true,
    includeCornerCrops: false,
    minBqi: 68,
    rapidHandsFree: false,
  },
  {
    id: 'toploaders',
    name: 'Toploaders / Slabs',
    background: 'black',
    sleeve: 'hard',
    autoSleeve: false,
    torch: false,
    holoDualLight: true,
    backdrop: 'original',
    autoSharpen: false,
    includeCornerCrops: true,
    minBqi: 70,
    rapidHandsFree: false,
  },
];

const PROFILES_KEY = 'benched:list-test:profiles:v1';
const ACTIVE_PROFILE_KEY = 'benched:list-test:active-profile:v1';
const LAST_DEFAULTS_KEY = 'benched:list-test:last-defaults:v1';

export const DEFAULT_LAST_CARD: LastCardDefaults = {
  price: '10',
  tier: 'none',
  condition: 'Near Mint',
  setName: '',
};

export function loadProfiles(storage?: Storage | null): SetupProfile[] {
  try {
    const raw = storage?.getItem(PROFILES_KEY);
    if (!raw) return BUILTIN_PROFILES;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed as SetupProfile[];
  } catch {
    // ignore
  }
  return BUILTIN_PROFILES;
}

export function saveProfiles(storage: Storage | null | undefined, profiles: SetupProfile[]): void {
  try {
    storage?.setItem(PROFILES_KEY, JSON.stringify(profiles));
  } catch {
    // ignore
  }
}

export function loadActiveProfileId(storage?: Storage | null): string {
  try {
    return storage?.getItem(ACTIVE_PROFILE_KEY) || BUILTIN_PROFILES[0].id;
  } catch {
    return BUILTIN_PROFILES[0].id;
  }
}

export function saveActiveProfileId(storage: Storage | null | undefined, id: string): void {
  try {
    storage?.setItem(ACTIVE_PROFILE_KEY, id);
  } catch {
    // ignore
  }
}

export function loadLastCardDefaults(storage?: Storage | null): LastCardDefaults {
  try {
    const raw = storage?.getItem(LAST_DEFAULTS_KEY);
    if (!raw) return DEFAULT_LAST_CARD;
    return { ...DEFAULT_LAST_CARD, ...(JSON.parse(raw) as Partial<LastCardDefaults>) };
  } catch {
    return DEFAULT_LAST_CARD;
  }
}

export function saveLastCardDefaults(
  storage: Storage | null | undefined,
  defaults: LastCardDefaults
): void {
  try {
    storage?.setItem(LAST_DEFAULTS_KEY, JSON.stringify(defaults));
  } catch {
    // ignore
  }
}
