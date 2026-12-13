import type { PlayerSource } from './playerService';

export const playerNames = { collaps: 'Collaps', alloha: 'Alloha' } as const;
export type PreferredPlayer = keyof typeof playerNames;
type Embed = PlayerSource & { provider: PreferredPlayer };

export function manifestHeight(source: PlayerSource) {
  return Math.max(source.hlsMaxHeight || 0, source.dashMaxHeight || 0) || source.maxHeight || 0;
}

function confirmed(source: PlayerSource) {
  return source.verifiedByManifest && manifestHeight(source) >= 1080 &&
    (!source.videoBitrateMbps || source.videoBitrateMbps >= 5);
}

// Separate manual choices from autoplay: an embed alone says nothing about resolution.
export function preferredPlayers(sources: PlayerSource[]) {
  const choices: Partial<Record<PreferredPlayer, Embed>> = {};
  for (const source of sources) {
    const { provider } = source;
    if ((provider !== 'collaps' && provider !== 'alloha') || source.kind !== 'iframe' ||
      source.language !== 'ru' || source.hasRussianAudio === false || !/^https:\/\//i.test(source.url)) continue;
    const previous = choices[provider];
    if (!previous || (!confirmed(previous) && confirmed(source))) choices[provider] = source as Embed;
  }
  const automatic = [choices.collaps, choices.alloha].find(source => source && confirmed(source));
  return { choices, automatic };
}
