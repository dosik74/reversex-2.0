import React from 'react';

export interface Bookmark {
  id: string;
  title: string;
  url: string;
  icon?: React.ReactNode; 
  initials?: string;
  customIconUrl?: string;
}

export interface AppItem {
  id: string;
  name: string;
  url: string;
  icon: string; // Changed to string for URL
}

export type BlockId = 'bar'|'clock'|'header'|'logo'|'search'|'grid'|'footer';
export type PageLayout = Partial<Record<BlockId,{ x?:number; y?:number; size?:number; transparency?:number; hidden?:boolean }>>;

export interface AppSettings {
  media?: {key:string;bytes:number;type:string};
  motionId?: string;
  wallpaperFavorites?: string[];
  folders?: {id:string;name:string;links:{id:string;title:string;url:string;icon?:string}[]}[];
  curtainTheme?: {gradient:string;font:string;animation:string};
  activeFolderId?: string;
  curtainView?: 'grid'|'list';
  pageLayout?: PageLayout;
  wallpaperRevision?: number;
  wallpaperScale?: number;
  wallpaperX?: number;
  wallpaperY?: number;
  wallpaperDim?: number;
  wallpaperFit?: 'cover'|'contain'|'fill';
  blurAmount: number; // px
  isAnimationEnabled: boolean;
  timeFormat: '12h' | '24h';
  showLauncherActions?: boolean;
  showSearchHint?: boolean;
  autoOpenUrls?: boolean;
  topLinkSearch?: boolean;
  searchEngine: 'google' | 'bing' | 'duckduckgo' | 'yahoo';
  lockBackground: boolean;
  customBackground: string | null; // Base64 string of uploaded image
  customVideo: boolean; // Flag to indicate if a video from IDB should be used
  customSvg: string | null; // ID of the SVG background
  themeColor: string; // Hex color
  language: 'en' | 'ru';
}

export interface BackgroundTheme {
  name: string;
  value: string; // CSS background value (color or gradient)
  textColor: string;
  svgId?: string; // Optional ID for SVG backgrounds
}
