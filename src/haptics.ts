import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

/**
 * Haptics wrappers. In a normal browser (or on devices without a vibrator)
 * these calls reject; every call is caught so they silently do nothing.
 */

/** Light tap on button presses. */
export async function tapLight(): Promise<void> {
  try {
    await Haptics.impact({ style: ImpactStyle.Light });
  } catch {
    /* no haptics available — ignore */
  }
}

/** Medium impact when the card flips. */
export async function flipImpact(): Promise<void> {
  try {
    await Haptics.impact({ style: ImpactStyle.Medium });
  } catch {
    /* no haptics available — ignore */
  }
}

/** Success notification when a round is saved. */
export async function saveSuccess(): Promise<void> {
  try {
    await Haptics.notification({ type: NotificationType.Success });
  } catch {
    /* no haptics available — ignore */
  }
}

/** Medium impact when casting or locking in a vote. */
export async function voteHaptic(): Promise<void> {
  try {
    await Haptics.impact({ style: ImpactStyle.Medium });
  } catch {
    /* no haptics available — ignore */
  }
}

/** Warning notification when a player is eliminated. */
export async function eliminateHaptic(): Promise<void> {
  try {
    await Haptics.notification({ type: NotificationType.Warning });
  } catch {
    /* no haptics available — ignore */
  }
}

/** Success notification when a round or game is won. */
export async function winHaptic(): Promise<void> {
  try {
    await Haptics.notification({ type: NotificationType.Success });
  } catch {
    /* no haptics available — ignore */
  }
}

/** Heavy impact when kicking a player. */
export async function kickHaptic(): Promise<void> {
  try {
    await Haptics.impact({ style: ImpactStyle.Heavy });
  } catch {
    /* no haptics available — ignore */
  }
}
