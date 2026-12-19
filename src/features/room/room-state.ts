import {
  isRoomUnavailable,
  RoomCrateError,
} from '../../api/errors';
import {
  applyLocalMutation,
  applyMutations,
  sortEntries,
  type LocalMutation,
} from '../../domain/entries';
import type { Entry, RoomSnapshot, RoomTimes } from '../../domain/types';

export interface RoomState {
  room: RoomTimes;
  entries: Entry[];
  refreshing: boolean;
  refreshError: RoomCrateError | null;
  unavailable: boolean;
  hostInvalid: boolean;
  closed: boolean;
}

export type RoomAction =
  | { type: 'refresh-started' }
  | {
      type: 'snapshot-replaced';
      snapshot: RoomSnapshot;
      replay: LocalMutation[];
    }
  | { type: 'refresh-failed'; error: RoomCrateError }
  | { type: 'room-unavailable'; error: RoomCrateError }
  | { type: 'host-invalid' }
  | { type: 'local-mutation'; mutation: LocalMutation }
  | { type: 'room-closed' };

export function initialRoomState(snapshot: RoomSnapshot): RoomState {
  return {
    room: snapshot.room,
    entries: sortEntries(snapshot.entries),
    refreshing: false,
    refreshError: null,
    unavailable: false,
    hostInvalid: false,
    closed: false,
  };
}

export function roomReducer(state: RoomState, action: RoomAction): RoomState {
  if (state.closed || state.unavailable) {
    return state;
  }

  switch (action.type) {
    case 'refresh-started':
      return { ...state, refreshing: true };

    case 'snapshot-replaced':
      return {
        ...state,
        room: action.snapshot.room,
        entries: applyMutations(
          sortEntries(action.snapshot.entries),
          action.replay,
        ),
        refreshing: false,
        refreshError: null,
      };

    case 'refresh-failed':
      return {
        ...state,
        refreshing: false,
        refreshError: action.error,
        unavailable: state.unavailable || isRoomUnavailable(action.error),
      };

    case 'room-unavailable':
      return {
        ...state,
        unavailable: true,
        refreshError: action.error,
        refreshing: false,
      };

    case 'host-invalid':
      return { ...state, hostInvalid: true };

    case 'local-mutation':
      if (state.unavailable) {
        return state;
      }
      return {
        ...state,
        entries: applyLocalMutation(state.entries, action.mutation),
      };

    case 'room-closed':
      return {
        ...state,
        closed: true,
        unavailable: true,
        refreshing: false,
      };
  }
}
