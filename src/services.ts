import { readRuntimeConfig, type RuntimeConfig } from './app-config';
import { createHttpRoomApi, type RoomApi } from './api/room-api';
import {
  createBrowserActions,
  type BrowserActions,
} from './platform/browser-actions';
import {
  createLocalRoomStorage,
  type RoomStorage,
} from './platform/room-storage';

export interface AppServices {
  api: RoomApi;
  storage: RoomStorage;
  browser: BrowserActions;
  config: RuntimeConfig;
}

export function createAppServices(): AppServices {
  const config = readRuntimeConfig();
  return {
    api: createHttpRoomApi(config),
    storage: createLocalRoomStorage(),
    browser: createBrowserActions(),
    config,
  };
}
