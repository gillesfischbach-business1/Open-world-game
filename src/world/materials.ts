import { PBRMaterial, Texture, Color3, type Scene } from '@babylonjs/core';

/**
 * Physikalisch basierte Materialien aus CC0-Texturen (Poly Haven).
 * UV-Koordinaten der Geometrie sind in Metern; `size` = wie viele Meter eine Textur-Kachel abdeckt.
 */
export interface MatDef { tex: string; size: number; tint?: Color3; rough?: number; metal?: number; bump?: number }
const DEFS: Record<string, MatDef> = {
  asphalt: { tex: 'asphalt_02', size: 6, rough: 0.9 },
  paving: { tex: 'rectangular_paving', size: 3, rough: 0.85 },
  grass: { tex: 'leafy_grass', size: 5, rough: 1 },
  plaster: { tex: 'grey_plaster', size: 4, rough: 0.9 },
  concrete: { tex: 'concrete_block_wall', size: 4, rough: 0.9 },
  hall: { tex: 'grey_plaster', size: 4, tint: new Color3(0.86, 0.88, 0.89), rough: 0.85, bump: 0.4 }, // Rockhal: hellgrauer Beton (Fotos)
  facade: { tex: 'rectangular_facade_tiles', size: 3, rough: 0.6 },
  brick: { tex: 'red_brick_03', size: 3, rough: 0.9 },
  rust: { tex: 'rusty_metal_02', size: 4, rough: 0.7, metal: 0.4 },
  // nach Straßenfotos von Belval (Panoramax, CC-BY-SA – nur als Vorlage): helle Steinfassaden der Büros, rote „Terres Rouges“
  office: { tex: 'grey_plaster', size: 3, tint: new Color3(0.93, 0.88, 0.8), rough: 0.7, bump: 0.5 },
  plaza: { tex: 'rectangular_paving', size: 2.2, tint: new Color3(0.5, 0.5, 0.52), rough: 0.8 }, // dunkles Platzpflaster
  red: { tex: 'grey_plaster', size: 3, tint: new Color3(0.78, 0.1, 0.08), rough: 0.45, bump: 0.3 },
  house: { tex: 'painted_plaster_wall', size: 3, rough: 0.92, bump: 0.6 },                         // Putz der Wohnhäuser (Tönung je Haus)
  roofTile: { tex: 'grey_roof_tiles', size: 2.5, tint: new Color3(0.55, 0.56, 0.6), rough: 0.7 },   // dunkle Ziegel/Schiefer wie in Luxemburg üblich
  metal: { tex: 'corrugated_iron_02', size: 2.5, tint: new Color3(0.72, 0.74, 0.76), rough: 0.55, metal: 0.45 }, // Wellblech der Hallen
  gravel: { tex: 'gravel_floor', size: 2.5, tint: new Color3(0.72, 0.72, 0.76), rough: 0.95 },                                         // Schotter (Gleise, Feldwege)
  mud: { tex: 'brown_mud_dry', size: 6, tint: new Color3(0.62, 0.58, 0.53), rough: 1 },                                             // Baustellen-Erde
  turf: { tex: 'leafy_grass', size: 3, tint: new Color3(0.72, 0.95, 0.62), rough: 0.95 },          // Sportrasen
};

export class Materials {
  private cache = new Map<string, PBRMaterial>();
  /** lowRes: kleine Texturen (512 px) für schwache Geräte */
  constructor(private scene: Scene, private lowRes = false) {}
  get(key: keyof typeof DEFS | string, variant?: { tint?: Color3; name?: string }): PBRMaterial {
    const id = key + (variant?.name || '');
    const hit = this.cache.get(id); if (hit) return hit;
    const d = DEFS[key]; const m = new PBRMaterial(id, this.scene);
    const t = (s: string) => { const tx = new Texture(`./assets/tex/${this.lowRes ? 'lo/' : ''}${d.tex}_${s}.webp`, this.scene, false, true, Texture.TRILINEAR_SAMPLINGMODE); tx.uScale = tx.vScale = 1 / d.size; tx.anisotropicFilteringLevel = this.lowRes ? 2 : 8; return tx; };
    m.albedoTexture = t('diff');
    m.bumpTexture = t('nor'); m.invertNormalMapY = true; m.bumpTexture.level = d.bump ?? 1;
    m.metallicTexture = null; m.metallic = d.metal ?? 0; m.roughness = d.rough ?? 0.9;
    m.useRoughnessFromMetallicTextureAlpha = false;
    if (variant?.tint) m.albedoColor = variant.tint; else if (d.tint) m.albedoColor = d.tint;
    m.environmentIntensity = 0.9;
    this.cache.set(id, m); return m;
  }
}
