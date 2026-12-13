import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSun, CloudSunRain, Moon, Snowflake, Sun, type LucideIcon } from 'lucide-react';
import type { WeatherDay } from '@shared/types';

/** WMO weather interpretation codes (as used by Open-Meteo) → a short label and an icon. */
export function weatherInfo(code: number | null | undefined, isDay = true): { label: string; icon: LucideIcon } {
  if (code == null) return { label: 'No data', icon: Cloud };
  if (code === 0) return { label: isDay ? 'Clear sky' : 'Clear night', icon: isDay ? Sun : Moon };
  if (code === 1) return { label: 'Mainly clear', icon: isDay ? CloudSun : Moon };
  if (code === 2) return { label: 'Partly cloudy', icon: CloudSun };
  if (code === 3) return { label: 'Overcast', icon: Cloud };
  if (code === 45 || code === 48) return { label: 'Fog', icon: CloudFog };
  if (code >= 51 && code <= 57) return { label: 'Drizzle', icon: CloudDrizzle };
  if (code === 61 || code === 66) return { label: 'Light rain', icon: CloudRain };
  if (code === 63) return { label: 'Rain', icon: CloudRain };
  if (code === 65 || code === 67) return { label: 'Heavy rain', icon: CloudRain };
  if (code >= 71 && code <= 77) return { label: 'Snow', icon: Snowflake };
  if (code === 80) return { label: 'Light showers', icon: CloudSunRain };
  if (code === 81) return { label: 'Showers', icon: CloudSunRain };
  if (code === 82) return { label: 'Violent showers', icon: CloudRain };
  if (code === 85 || code === 86) return { label: 'Snow showers', icon: Snowflake };
  if (code >= 95) return { label: code === 95 ? 'Thunderstorm' : 'Thunderstorm with hail', icon: CloudLightning };
  return { label: 'Cloudy', icon: Cloud };
}

/** A plain-language note for a traveller about the coming days, or null when nothing stands out. */
export function travelNote(days: readonly WeatherDay[]): { tone: 'warning' | 'info'; text: string } | null {
  const soon = days.slice(0, 3);
  if (soon.some((d) => (d.code ?? 0) >= 95)) {
    return { tone: 'warning', text: 'Thunderstorms are expected – boat trips, hikes and island hopping may be cancelled. Check local advisories.' };
  }
  if (soon.some((d) => (d.windKmh ?? 0) >= 45)) {
    return { tone: 'warning', text: 'Strong winds are expected – sea travel may be suspended by the Coast Guard.' };
  }
  if (soon.some((d) => (d.rainChance ?? 0) >= 70 || (d.rainMm ?? 0) >= 15)) {
    return { tone: 'info', text: 'Rain is likely – bring rain gear and plan indoor alternatives.' };
  }
  if (soon.some((d) => (d.tempMax ?? 0) >= 34)) {
    return { tone: 'info', text: 'Very hot days ahead – visit early in the morning, bring water and sun protection.' };
  }
  return null;
}
