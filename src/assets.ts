// Central asset registry: original SVG artwork drawn for Mr. White plus PNG artwork for Civilian and Undercover (see src/assets/README.md).
import logo from './assets/logo.svg';
import mascot from './assets/mascot.svg';
import mascotShush from './assets/mascot-shush.svg';
import mascotWin from './assets/mascot-win.svg';
import mascotCaught from './assets/mascot-caught.svg';
import mascotLose from './assets/mascot-lose.svg';
import civilian from './assets/civilian.png';
import civilianShush from './assets/civilian-shush.png';
import civilianWin from './assets/civilian-win.png';
import civilianCaught from './assets/civilian-caught.png';
import civilianLose from './assets/civilian-lose.png';
import undercover from './assets/undercover.png';
import undercoverShush from './assets/undercover-shush.png';
import undercoverWin from './assets/undercover-win.png';
import undercoverCaught from './assets/undercover-caught.png';
import undercoverLose from './assets/undercover-lose.png';
import roleCivilian from './assets/role-civilian.png';
import roleUndercover from './assets/role-undercover.png';
import roleMrWhite from './assets/role-mrwhite.svg';
import podium from './assets/podium.svg';
import cardBack from './assets/card-back.svg';
import bgShapes from './assets/bg-shapes.svg';
import crown from './assets/crown.svg';
import burstStar from './assets/burst-star.svg';

export {
  logo,
  mascot,
  mascotShush,
  mascotWin,
  mascotCaught,
  mascotLose,
  civilian,
  civilianShush,
  civilianWin,
  civilianCaught,
  civilianLose,
  undercover,
  undercoverShush,
  undercoverWin,
  undercoverCaught,
  undercoverLose,
  roleCivilian,
  roleUndercover,
  roleMrWhite,
  podium,
  cardBack,
  bgShapes,
  crown,
  burstStar,
};

export type MascotMood = 'smug' | 'shush' | 'win' | 'caught' | 'lose';

export const MASCOT_MOOD: Record<MascotMood, string> = {
  smug: mascot,
  shush: mascotShush,
  win: mascotWin,
  caught: mascotCaught,
  lose: mascotLose,
};

export type CivilianMood = 'idle' | 'shush' | 'win' | 'caught' | 'lose';

export const CIVILIAN_MOOD: Record<CivilianMood, string> = {
  idle: civilian,
  shush: civilianShush,
  win: civilianWin,
  caught: civilianCaught,
  lose: civilianLose,
};

export type UndercoverMood = 'idle' | 'shush' | 'win' | 'caught' | 'lose';

export const UNDERCOVER_MOOD: Record<UndercoverMood, string> = {
  idle: undercover,
  shush: undercoverShush,
  win: undercoverWin,
  caught: undercoverCaught,
  lose: undercoverLose,
};

import type { Role } from './logic/types';

export const ROLE_ICON: Record<Role, string> = {
  civilian: roleCivilian,
  undercover: roleUndercover,
  mrwhite: roleMrWhite,
};
