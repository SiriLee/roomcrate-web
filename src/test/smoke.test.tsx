import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { readRuntimeConfig } from '../app-config';
import type { RoomApi } from '../api/room-api';
import { createLocalRoomStorage } from '../platform/room-storage';
import type { AppServices } from '../services';
import { App } from '../App';

describe('app smoke', () => {
  it('renders the application main landmark', () => {
    const services: AppServices = {
      api: {} as RoomApi,
      storage: createLocalRoomStorage(null),
      browser: {
        copyText: async () => false,
        downloadBlob: () => {},
      },
      config: readRuntimeConfig(''),
    };

    render(<App services={services} />);

    expect(screen.getByRole('main')).toBeInTheDocument();
  });
});
