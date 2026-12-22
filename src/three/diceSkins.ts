// Dice skin looks as plain data (no three.js here, so menus can read it without loading the 3D
// code). Painted onto die faces by dieFaceTexture in ./textures.

export type DiceSkinId = 'bone' | 'walrus' | 'iron' | 'amber' | 'crimson' | 'obsidian' | 'silver' | 'frost' | 'pearl' | 'gold' | 'polar';

export interface DiceSkin {
  /** Face gradient: highlight, body, edge. The body colour is what the glyph must stand out from. */
  base: [string, string, string];
  pattern: 'pores' | 'ivory' | 'brushed' | 'amber' | 'glass' | 'crackle' | 'nacre' | 'hammered' | 'stars';
  /** Glyph colour, and the offset edge drawn under it (light for engraved, dark for inlaid). */
  ink: string;
  inkEdge: string;
  /** Border of gilded faces (4 gradient stops) and its fine lines; must differ from the body. */
  gild: [string, string, string, string];
  gildLine: string;
  /**
   * Bold outline on both sides of the gilded border. Dark on light/warm faces, so a gold rim on a
   * pale or golden body (bone, amber, gold) still reads as a separate band.
   */
  gildEdge: string;
  roughness: number;
  metalness: number;
  /** Faint self-glow of the face (frost glass). */
  glow?: number;
  /** Northern lights drift inside the die (./aurora). */
  aurora?: boolean;
}

const GOLD_GILD: DiceSkin['gild'] = ['#fff0a8', '#d9a032', '#f4cf63', '#8a5d12'];

export const DICE_SKINS: Record<DiceSkinId, DiceSkin> = {
  bone: { base: ['#f6ecd4', '#e2d0a8', '#bfa77a'], pattern: 'pores', ink: '#2b1a0c', inkEdge: 'rgba(255,250,235,.6)', gild: GOLD_GILD, gildLine: '#5a3a08', gildEdge: '#2a1702', roughness: 0.5, metalness: 0 },
  walrus: { base: ['#fffbf0', '#efe6d2', '#cdbd98'], pattern: 'ivory', ink: '#231609', inkEdge: 'rgba(255,255,250,.7)', gild: GOLD_GILD, gildLine: '#5a3a08', gildEdge: '#2a1702', roughness: 0.35, metalness: 0 },
  iron: { base: ['#767c82', '#555b61', '#2c3034'], pattern: 'brushed', ink: '#f1e8d2', inkEdge: 'rgba(10,10,12,.7)', gild: GOLD_GILD, gildLine: '#3a2604', gildEdge: '#140d02', roughness: 0.45, metalness: 0.55 },
  amber: { base: ['#ffd27a', '#e0931f', '#8f4c08'], pattern: 'amber', ink: '#261003', inkEdge: 'rgba(255,236,190,.55)', gild: ['#fffbe0', '#ffe680', '#fff4b8', '#f0c040'], gildLine: '#5a3404', gildEdge: '#2e1402', roughness: 0.25, metalness: 0 },
  crimson: { base: ['#b8463a', '#7c2019', '#43100b'], pattern: 'pores', ink: '#f6e8cc', inkEdge: 'rgba(25,5,2,.75)', gild: GOLD_GILD, gildLine: '#3a0a04', gildEdge: '#1e0603', roughness: 0.5, metalness: 0 },
  obsidian: { base: ['#3a3542', '#17141b', '#050407'], pattern: 'glass', ink: '#efc252', inkEdge: 'rgba(0,0,0,.9)', gild: ['#fff4c0', '#e6b444', '#ffe08a', '#9a6a14'], gildLine: '#2a1c02', gildEdge: '#120c02', roughness: 0.12, metalness: 0.1 },
  silver: { base: ['#f4f6f8', '#c3c8cd', '#868c92'], pattern: 'brushed', ink: '#18202a', inkEdge: 'rgba(255,255,255,.65)', gild: ['#ffd98a', '#b8741a', '#e8b050', '#6a4006'], gildLine: '#3a2202', gildEdge: '#24160a', roughness: 0.3, metalness: 0.6 },
  frost: { base: ['#f4fbff', '#c5e2f2', '#7fb0cf'], pattern: 'crackle', ink: '#0e2a44', inkEdge: 'rgba(255,255,255,.8)', gild: ['#fff6c8', '#d9a032', '#f6d470', '#7a5010'], gildLine: '#3a2a08', gildEdge: '#1c1606', roughness: 0.15, metalness: 0.05, glow: 0.18 },
  pearl: { base: ['#fdfcff', '#e6e3ef', '#b9b4ca'], pattern: 'nacre', ink: '#2a2038', inkEdge: 'rgba(255,255,255,.7)', gild: GOLD_GILD, gildLine: '#5a3a08', gildEdge: '#2a1702', roughness: 0.3, metalness: 0.05 },
  gold: { base: ['#fff1a8', '#ddb040', '#8f6410'], pattern: 'hammered', ink: '#241402', inkEdge: 'rgba(255,248,210,.6)', gild: ['#d8483a', '#8c1e16', '#b8352a', '#420806'], gildLine: '#fff0a8', gildEdge: '#fff0a8', roughness: 0.32, metalness: 0.6 },
  polar: { base: ['#1d2a52', '#0d1530', '#04060f'], pattern: 'stars', ink: '#eafff6', inkEdge: 'rgba(1,3,12,.95)', gild: ['#fff4c0', '#e6b444', '#ffe08a', '#9a6a14'], gildLine: '#2a1c02', gildEdge: '#05070f', roughness: 0.1, metalness: 0.1, aurora: true },
};
