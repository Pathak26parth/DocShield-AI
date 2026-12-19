// src/services/watchlistRegistry.adapter.js
/**
 * External registry adapter interface for future border/sanctions registry integration.
 * Local deployments operate strictly against the local `watchlists` table; this mock
 * interface makes external lookup integration points explicit without making live network calls.
 */
export class MockExternalRegistryAdapter {
  constructor() {
    this.providerName = 'mock_external_registry';
    this.configured = false;
  }

  getStatus() {
    return {
      provider: this.providerName,
      configured: this.configured,
      mode: 'MOCK_STUB',
      label: 'Mock registry interface (not connected to external agencies)',
    };
  }

  async lookup(_query) {
    return {
      source: this.providerName,
      configured: this.configured,
      matches: [],
    };
  }
}

export const mockExternalRegistryAdapter = new MockExternalRegistryAdapter();
