import { PBRMaterial, Texture, Color3, type Scene } from '@babylonjs/core';
import type { LookPreset } from '../core/perf';
import { SurfacePlugin, type SurfaceKind } from '../fx/surface';

/**
 * Physikalisch basierte Materialien aus CC0-Texturen (Poly Haven, ambientCG).
 * UV-Koordinaten der Geometrie sind in Metern; `size` = wie viele Meter eine Textur-Kachel abdeckt.
 * Farben nach dem offiziellen Orthofoto 2025 (geoportail.lu, CC0) abgestimmt: Belval ist hellgrau, ruhig und aufgeräumt –
 * heller Betonstein auf Gehwegen, mittelgraues Asphaltband, dunkle Platten auf den Plätzen, sattgrüne Rasenflächen.
 * Jedes Material bekommt die Oberflächen-Erweiterung (fx/surface.ts): Makro-Variation gegen Kachelmuster, Nässe, Pfützen.
 */
export interface MatDef {
  tex: string; size: number; tint?: Color3; rough?: number; metal?: number; bump?: number;
  /** eigene Rauheitskarte vorhanden (`_rough.webp`) */ roughMap?: boolean;
  /** Oberflächenart für Nässe/Pfützen: 0 hart, 1 Rasen/Erde, 2 Wand */ kind?: SurfaceKind;
  /** Stärke der großflächigen Helligkeitsschwankung (Standard 0.14) */ macro?: number;
}
const DEFS: Record<string, MatDef> = {
  asphalt: { tex: 'asphalt025a', size: 5, tint: new Color3(1.75, 1.75, 1.8), rough: 1, roughMap: true, kind: 0, macro: 0.12 },           // sauberer, feiner Asphalt (ambientCG Asphalt025A)
  paving: { tex: 'pavers108', size: 2.4, tint: new Color3(0.93, 0.93, 0.92), rough: 1, roughMap: true, kind: 0, macro: 0.08 },         // heller Betonstein der Gehwege
  grass: { tex: 'grass004', size: 3.2, tint: new Color3(0.86, 0.95, 0.8), rough: 1, kind: 1, macro: 0.2 },             // Rasen (ambientCG Grass004)
  plaster: { tex: 'grey_plaster', size: 4, rough: 0.9, kind: 2 },
  concrete: { tex: 'concrete034', size: 4, tint: new Color3(0.82, 0.82, 0.81), rough: 1, roughMap: true, kind: 0, macro: 0.1 },       // glatter Sichtbeton (ambientCG Concrete034)
  hall: { tex: 'grey_plaster', size: 4, tint: new Color3(0.86, 0.88, 0.89), rough: 0.85, bump: 0.4, kind: 2 }, // Rockhal: hellgrauer Beton (Fotos)
  facade: { tex: 'rectangular_facade_tiles', size: 3, rough: 0.6, kind: 2 },
  brick: { tex: 'red_brick_03', size: 3, rough: 0.9, kind: 2, macro: 0.08 },
  rust: { tex: 'rusty_metal_02', size: 4, rough: 0.7, metal: 0.4, kind: 2 },
  // nach Straßenfotos von Belval (Panoramax, CC-BY-SA – nur als Vorlage): helle Steinfassaden der Büros, rote „Terres Rouges“
  office: { tex: 'grey_plaster', size: 3, tint: new Color3(0.93, 0.88, 0.8), rough: 0.7, bump: 0.5, kind: 2, macro: 0.06 },
  plaza: { tex: 'pavers108', size: 3.6, tint: new Color3(0.5, 0.5, 0.52), rough: 1, roughMap: true, kind: 0, macro: 0.06 },            // dunkles, ruhiges Platzpflaster (Orthofoto)
  red: { tex: 'grey_plaster', size: 3, tint: new Color3(0.78, 0.1, 0.08), rough: 0.45, bump: 0.3, kind: 2, macro: 0.05 },
  house: { tex: 'painted_plaster_wall', size: 3, rough: 0.92, bump: 0.6, kind: 2, macro: 0.06 },                         // Putz der Wohnhäuser (Tönung je Haus)
  roofTile: { tex: 'grey_roof_tiles', size: 2.5, tint: new Color3(0.55, 0.56, 0.6), rough: 0.7, kind: 0 },   // dunkle Ziegel/Schiefer wie in Luxemburg üblich
  metal: { tex: 'corrugated_iron_02', size: 2.5, tint: new Color3(0.72, 0.74, 0.76), rough: 0.55, metal: 0.45, kind: 2 }, // Wellblech der Hallen
  gravel: { tex: 'gravel_floor', size: 2.5, tint: new Color3(0.72, 0.72, 0.76), rough: 0.95, kind: 1 },                                         // Schotter (Gleise, Feldwege)
  mud: { tex: 'brown_mud_dry', size: 6, tint: new Color3(0.62, 0.58, 0.53), rough: 1, kind: 1 },                                             // Baustellen-Erde
  turf: { tex: 'grass004', size: 2.5, tint: new Color3(0.78, 1, 0.72), rough: 1, kind: 1, macro: 0.08 },          // Sportrasen
};

export class Materials {
  private cache = new Map<string, PBRMaterial>();
  /** lowRes: kleine Texturen (512 px) für schwache Geräte; look: Optik-Schalter der Stufe */
  constructor(private scene: Scene, private lowRes = false, private look?: LookPreset) {}
  get(key: keyof typeof DEFS | string, variant?: { tint?: Color3; name?: string }): PBRMaterial {
    const id = key + (variant?.name || '');
    const hit = this.cache.get(id); if (hit) return hit;
    const d = DEFS[key]; const m = new PBRMaterial(id, this.scene);
    const t = (s: string) => { const tx = new Texture(`./assets/tex/${this.lowRes ? 'lo/' : ''}${d.tex}_${s}.webp`, this.scene, false, true, Texture.TRILINEAR_SAMPLINGMODE); tx.uScale = tx.vScale = 1 / d.size; tx.anisotropicFilteringLevel = this.lowRes ? 2 : 8; return tx; };
    m.albedoTexture = t('diff');
    m.bumpTexture = t('nor'); m.invertNormalMapY = true; m.bumpTexture.level = d.bump ?? 1;
    m.metallic = d.metal ?? 0; m.roughness = d.rough ?? 0.9;
    if (d.roughMap) { m.metallicTexture = t('rough'); m.useRoughnessFromMetallicTextureGreen = true; m.useMetallnessFromMetallicTextureBlue = false; m.useRoughnessFromMetallicTextureAlpha = false; m.useAmbientOcclusionFromMetallicTextureRed = false; }
    else { m.metallicTexture = null; m.useRoughnessFromMetallicTextureAlpha = false; }
    if (variant?.tint) m.albedoColor = variant.tint; else if (d.tint) m.albedoColor = d.tint;
    m.environmentIntensity = 0.9;
    // Oberflächen-Erweiterung (Makro-Variation, Nässe, Pfützen) – Pfützen erst ab Stufe mid
    const look = this.look ?? { macro: true, puddles: false };
    const sp = new SurfacePlugin(m, d.kind ?? 0, look.macro, look.puddles);
    sp.macro = d.macro ?? 0.14; if (d.kind === 2) sp.porosity = 0.7;
    this.cache.set(id, m); return m;
  }
}
