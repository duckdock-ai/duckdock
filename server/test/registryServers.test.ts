import { expect, test } from 'bun:test';
import { launchOf, offerOf, RegistryEntry } from '../src/agents/registryServers.js';
import { fieldsOf } from '../src/platform/fields.shared.js';

const entry = RegistryEntry.parse({
  server: {
    name: 'io.github.example/weather', description: 'Weather', version: '1.2.0',
    remotes: [{ type: 'streamable-http', url: 'https://{region}.weather.example/mcp', variables: { region: { choices: ['eu', 'us'] } }, headers: [{ name: 'X-API-Key', isRequired: true, isSecret: true }] }],
    packages: [
      { registryType: 'npm', identifier: '@example/weather', version: '1.2.0', transport: { type: 'stdio' }, packageArguments: [{ type: 'named', name: '--units', value: 'metric' }, { type: 'positional', valueHint: 'city', isRequired: true }], environmentVariables: [{ name: 'WEATHER_KEY', isRequired: true, isSecret: true }] },
      { registryType: 'oci', identifier: 'ghcr.io/example/weather', version: '1.2.0', transport: { type: 'stdio' }, environmentVariables: [{ name: 'WEATHER_KEY', isSecret: true }] },
      { registryType: 'cargo', identifier: 'weather', transport: { type: 'stdio' } },
    ],
  },
  _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: true } },
});

test('a registry server offers each way to run it with the settings it asks for', () => {
  const offer = offerOf(entry);
  expect(offer.title).toBe('weather');
  expect(offer.ways.map((way) => [way.id, way.kind, way.target])).toEqual([
    ['remote:0', 'http', 'https://{region}.weather.example/mcp'],
    ['package:0', 'stdio', 'npx -y @example/weather@1.2.0 --units metric <city>'],
    ['package:1', 'stdio', 'docker run -i --rm -e WEATHER_KEY ghcr.io/example/weather:1.2.0'],
  ]);
  const remote = offer.ways[0]?.settings ?? {};
  expect(fieldsOf(remote, 'en').map((field) => [field.id, field.kind, field.required])).toEqual([['url_region', 'choice', true], ['X-API-Key', 'secret', true]]);
});

test('launching fills the command, the address and the secrets', () => {
  expect(launchOf(entry.server, 'package:0', { arg_city: 'New York', WEATHER_KEY: 'k1' })).toMatchObject({ kind: 'stdio', target: 'npx -y @example/weather@1.2.0 --units metric "New York"', secrets: 'WEATHER_KEY=k1' });
  expect(launchOf(entry.server, 'remote:0', { url_region: 'eu', 'X-API-Key': 'k2' })).toMatchObject({ kind: 'http', target: 'https://eu.weather.example/mcp', secrets: 'X-API-Key=k2' });
  expect(launchOf(entry.server, 'package:9', {})).toBeNull();
});
