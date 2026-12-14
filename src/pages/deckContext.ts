import { createContext, useContext } from "react";
import type { Track } from "./musicSource";
type Controls = {
  play: (t: Track, rows: Track[]) => void;
  add: (t: Track) => void;
  isPlaying: (t: Track) => boolean;
  premium: boolean;
  applePlayer: (t: Track) => void;
};
export const Player = createContext<Controls | null>(null);
export const useDeck = () => useContext(Player)!;
