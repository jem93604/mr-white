import type { OnlineCommand, OnlinePlayerView } from '../../online/onlineTypes';

/** Fire-and-forget command sender supplied by OnlineGameScreen. */
export type OnlineSend = (action: OnlineCommand, body?: unknown) => void;

export interface OnlinePhaseProps {
  view: OnlinePlayerView;
  pending: boolean;
  send: OnlineSend;
}
