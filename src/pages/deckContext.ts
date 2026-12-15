import { createContext, useContext } from "react";
import type { Track } from "./musicSource";
type Controls = {
  play: (t: Track, rows: Track[]) => void;
  add: (t: Track) => void;
  isPlaying: (t: Track) => boolean;
  premium: boolean;
  openFiles: () => void;
  lyrics: (t: Track, rows: Track[]) => void;
  applePlayer: (t: Track) => void;
};
export const Player = createContext<Controls | null>(null);
export const useDeck = () => useContext(Player)!;
