'use client';

import Image from 'next/image';
import { cn } from "@/lib/utils/ui";
import { brandConfig } from '@/config/brand';
import { useTeamTheme } from '@/providers/TeamThemeProvider';
import { getTeam } from '@/lib/team-themes/teams';

const IMAGE_CLASS = "w-auto h-full max-w-full object-contain transition-[filter] duration-300";
const SIZES = "(max-width: 767px) 160px, 200px";

/** Converts a #RRGGBB hex string to CSS filter shifting the crimson logo (hue ~0°) to the team's primary color. */
function teamLogoFilter(hex?: string | null): string | undefined {
    if (!hex) return undefined;
    const clean = hex.replace('#', '').trim();
    if (clean.length !== 6) return undefined;
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    if ([r, g, b].some(Number.isNaN)) return undefined;

    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    const l = (max + min) / 2;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));

    // Monochrome teams (e.g. Nets / Spurs black & silver)
    if (s < 0.12) {
        return 'saturate(0) brightness(0.85) contrast(1.15)';
    }

    let h = 0;
    if (d !== 0) {
        if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
        else if (max === g) h = ((b - r) / d + 2) * 60;
        else h = ((r - g) / d + 4) * 60;
    }

    const sat = Math.max(0.85, Math.min(1.35, s * 1.15)).toFixed(2);
    return `hue-rotate(${Math.round(h)}deg) saturate(${sat})`;
}

export function Logo({ className, priority = false }: { className?: string; priority?: boolean }) {
    const { team } = useTeamTheme();
    const teamData = getTeam(team);
    const filter = teamData ? teamLogoFilter(teamData.primary) : undefined;

    return (
        <div className={cn("flex items-center", className)}>
            <Image
                src="/brand/benched-wordmark.webp"
                alt={`${brandConfig.company.name} Logo`}
                width={922}
                height={434}
                style={filter ? { filter } : undefined}
                className={IMAGE_CLASS}
                sizes={SIZES}
                priority={priority}
            />
        </div>
    );
}
