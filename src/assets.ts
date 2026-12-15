// Central asset registry: original SVG artwork drawn for Mr. White (see src/assets/README.md).
import logo from './assets/logo.svg';
import mascot from './assets/mascot.svg';
import roleCivilian from './assets/role-civilian.svg';
import roleUndercover from './assets/role-undercover.svg';
import roleMrWhite from './assets/role-mrwhite.svg';
import podium from './assets/podium.svg';
import cardBack from './assets/card-back.svg';
import bgShapes from './assets/bg-shapes.svg';
import crown from './assets/crown.svg';
import burstStar from './assets/burst-star.svg';

export { logo, mascot, roleCivilian, roleUndercover, roleMrWhite, podium, cardBack, bgShapes, crown, burstStar };

import type { Role } from './logic/types';

export const ROLE_ICON: Record<Role, string> = {
  civilian: roleCivilian,
  undercover: roleUndercover,
  mrwhite: roleMrWhite,
};
