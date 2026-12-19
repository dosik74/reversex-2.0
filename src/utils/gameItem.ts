import type { ContentStatus } from "@/types/anime";

export interface GameItem {
  id: number;
  name: string;
  background_image?: string;
  rating?: number;
  ratings_count?: number;
  released?: string;
  genres?: { name: string }[];
  parent_platforms?: { platform: {name:string} }[];
}

export const gameStatuses: Record<ContentStatus,string> = {
  planned:"В планах", watching:"Играю", watched:"Пройдено", favorite:"Избранное", postponed:"Отложено", dropped:"Брошено",
};
