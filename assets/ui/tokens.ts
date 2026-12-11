import { RESULT_CSS_VARIABLES } from './tokens/dive-result.ts';
export { RESULT_LAYOUT, RESULT_MOTION, RESULT_QUALITY } from './tokens/dive-result.ts';
import { DIVE_HUD_CSS_VARIABLES } from './tokens/dive-hud.ts';
import { DIVE_MAP_CSS_VARIABLES } from './tokens/dive-map.ts';
// Public entry point for UI design tokens and their CSS custom properties.
import { BASE_CSS_VARIABLES, BASE_MOTION } from './tokens/base.ts';
import { HUB_CSS_VARIABLES, HUB_MOTION } from './tokens/hub.ts';
import { CONTRACT_CSS_VARIABLES, CONTRACT_MOTION } from './tokens/contracts.ts';
import { EQUIPMENT_CSS_VARIABLES, EQUIPMENT_MOTION } from './tokens/equipment.ts';
import { PROFILE_CSS_VARIABLES, PROFILE_MOTION } from './tokens/profile.ts';
import { PROFILE_DETAILS_CSS_VARIABLES, PROFILE_DETAILS_MOTION } from './tokens/profile-details.ts';
import { POTENTIAL_CSS_VARIABLES } from './tokens/potential.ts';
import { TREASURE_CSS_VARIABLES } from './tokens/treasure.ts';
import { TUTORIAL_CSS_VARS } from './tokens/tutorial.ts';

export {
  STAGE, COLORS, LOADING_THEMES, STROKES, OFFSETS,
  SIZES, CHAMFERS, FONT_SIZES, SPACING, FONTS, UI_TIERS, SETTINGS_SLIDER,
  innerChamfer, chamferPolygonPath, computeStageScale,
  type LoadingThemeId, type UiTier,
} from './tokens/base.ts';
export { LOADING_LAYOUT } from './tokens/hub.ts';
export { CONTRACT_LAYOUT, CONTRACT_ART, CONTRACT_GRADE_COLORS } from './tokens/contracts.ts';
export { EQUIPMENT_LAYOUT, EQUIPMENT_COLORS, EQUIPMENT_BAG_MIN_SLOTS, EQUIPMENT_DRAG_THRESHOLD } from './tokens/equipment.ts';
export { PROFILE_LAYOUT, PROFILE_COLORS } from './tokens/profile.ts';
export { PROFILE_DETAILS_LAYOUT, PROFILE_DETAILS_QUALITY } from './tokens/profile-details.ts';
export { POTENTIAL_ART, POTENTIAL_LAYOUT } from './tokens/potential.ts';
export { TREASURE_LAYOUT, TREASURE_MOTION, TREASURE_PIXELS } from './tokens/treasure.ts';
export { TUTORIAL_POSITIONS, TUTORIAL_TOKENS, type TutorialPositionPreset } from './tokens/tutorial.ts';

export { DIVE_HUD, DIVE_COLORS, DIVE_PICKUP_QUALITY } from './tokens/dive-hud.ts';
export { DIVE_MAP, DIVE_MAP_VIEW } from './tokens/dive-map.ts';

export const MOTION = {
  ...BASE_MOTION,
  ...HUB_MOTION,
  ...CONTRACT_MOTION,
  ...EQUIPMENT_MOTION,
  ...PROFILE_MOTION,
  ...PROFILE_DETAILS_MOTION,
} as const;

function mergeCssVariables(...groups: Readonly<Record<string, string>>[]): Readonly<Record<string, string>> {
  const variables: Record<string, string> = {};
  for (const group of groups) {
    for (const [key, value] of Object.entries(group)) {
      if (Object.hasOwn(variables, key)) throw new Error('Duplicate UI CSS variable: ' + key);
      variables[key] = value;
    }
  }
  return variables;
}

export const UI_CSS_VARIABLES = mergeCssVariables(
  BASE_CSS_VARIABLES, HUB_CSS_VARIABLES, CONTRACT_CSS_VARIABLES, EQUIPMENT_CSS_VARIABLES, PROFILE_CSS_VARIABLES,
  PROFILE_DETAILS_CSS_VARIABLES, TREASURE_CSS_VARIABLES, POTENTIAL_CSS_VARIABLES, DIVE_HUD_CSS_VARIABLES, DIVE_MAP_CSS_VARIABLES, RESULT_CSS_VARIABLES,
  TUTORIAL_CSS_VARS,
);

/** 注入单点 CSS 变量到 UI host（确保 TS Token 与 CSS 运行时严格同源）。 */
export function applyDesignTokens(target: HTMLElement): void {
  for (const [key, value] of Object.entries(UI_CSS_VARIABLES)) {
    target.style.setProperty(key, value);
  }
}
