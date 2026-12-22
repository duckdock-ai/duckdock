import { mock } from 'bun:test';
import dns from 'node:dns';
import * as resolver from 'node:dns/promises';
import http from 'node:http';
import net from 'node:net';
import { noteBreach } from './breaches.js';

const LOOPBACK_NAMES = new Set(['', 'localhost', '0.0.0.0', '::', '::1']);
const LOOPBACK_V4 = '127.';
const MAPPED_LOOPBACK_V4 = '::ffff:127.';
const LOCAL_SUFFIX = '.localhost';
const OFF_MACHINE = 'ENETUNREACH';
const NETWORKED = new Set(['http:', 'https:', 'ws:', 'wss:']);
let open = false;
const USE = 'serve it from fakeServer or scriptedModel in server/test/kit, on 127.0.0.1';
const NO_SUCH_NAME = 'ENOTFOUND';

export function onThisMachine(host: string): boolean {
  const name = host.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '').split('%')[0] ?? '';
  if (LOOPBACK_NAMES.has(name) || name.endsWith(LOCAL_SUFFIX)) return true;
  if (net.isIPv4(name)) return name.startsWith(LOOPBACK_V4);
  return net.isIPv6(name) && name.startsWith(MAPPED_LOOPBACK_V4);
}

function refused(how: string, where: string): Error {
  const text = `the test reached the network: ${how} ${where}: ${USE}`;
  noteBreach(text);
  return Object.assign(new Error(text), { code: OFF_MACHINE });
}

const urlOf = (input: string | URL | Request): URL => new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
const offMachine = (url: URL): boolean => !open && NETWORKED.has(url.protocol) && !onThisMachine(url.hostname);
const refusedHost = (host: string): boolean => !open && !onThisMachine(host);

function fenceFetch(): void {
  const real = globalThis.fetch;
  const fenced = (input: string | URL | Request, init?: BunFetchRequestInit) => {
    const url = urlOf(input);
    const proxy = init?.proxy;
    const target = typeof proxy === 'object' && !(proxy instanceof URL) ? proxy.url : proxy;
    const via = target === undefined || target === false ? url : new URL(target);
    if (init?.unix || !offMachine(via)) return real(input, init);
    return Promise.reject(refused(init?.method ?? (input instanceof Request ? input.method : 'GET'), url.href));
  };
  globalThis.fetch = Object.assign(fenced, { preconnect: real.preconnect });
}

function fenceWebSocket(): void {
  globalThis.WebSocket = new Proxy(globalThis.WebSocket, {
    construct(target, args: ConstructorParameters<typeof WebSocket>, made) {
      const url = new URL(String(args[0]));
      if (offMachine(url)) throw refused('WebSocket', url.href);
      return Reflect.construct(target, args, made);
    },
  });
}

function fenceBunConnect(): void {
  const real = Bun.connect;
  Bun.connect = ((options: Parameters<typeof Bun.connect>[0]) => {
    const hostname = 'hostname' in options && typeof options.hostname === 'string' ? options.hostname : null;
    if (hostname === null || !refusedHost(hostname)) return real(options);
    return Promise.reject(refused('connect', `${hostname}:${'port' in options ? String(options.port) : ''}`));
  }) as typeof Bun.connect;
}

function hostOfConnect(args: unknown[]): string | null {
  const [first, second] = args;
  if (Array.isArray(first)) return hostOfConnect(first);
  if (typeof first === 'object' && first !== null) {
    const options = first as { host?: unknown; path?: unknown };
    return options.path === undefined ? String(options.host ?? 'localhost') : null;
  }
  if (typeof first === 'string' && !/^\d+$/.test(first)) return null;
  return typeof second === 'string' ? second : 'localhost';
}

function fenceSockets(): void {
  const real = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function connect(this: net.Socket, ...args: unknown[]) {
    const host = hostOfConnect(args);
    if (host === null || !refusedHost(host)) return Reflect.apply(real, this, args);
    const error = refused('connect', host);
    process.nextTick(() => this.destroy(error));
    return this;
  } as typeof real;
}

function fenceRequests(): void {
  const stopped = new WeakSet<http.ClientRequest>();
  const prototype = http.ClientRequest.prototype;
  for (const method of ['write', 'end', 'flushHeaders'] as const) {
    const real: unknown = prototype[method];
    if (typeof real !== 'function') continue;
    Object.defineProperty(prototype, method, {
      configurable: true,
      writable: true,
      value: function sent(this: http.ClientRequest & { socketPath?: string }, ...args: unknown[]) {
        if (this.socketPath || !refusedHost(this.host)) return Reflect.apply(real, this, args);
        if (stopped.has(this)) return this;
        stopped.add(this);
        const error = refused(this.method, `${this.protocol}//${this.host}${this.path}`);
        process.nextTick(() => { this.emit('error', error); this.destroy(); });
        return this;
      },
    });
  }
}

const unknownName = (name: string): Error =>
  Object.assign(new Error(`getaddrinfo ${NO_SUCH_NAME} ${name}: a test has no names off this machine, so no name server is asked`), { code: NO_SUCH_NAME, hostname: name });
const askedOffMachine = (name: unknown): name is string => typeof name === 'string' && !open && net.isIP(name) === 0 && !onThisMachine(name);

function fenceNames(): void {
  const realLookup = resolver.lookup;
  const lookup = ((name: string, ...rest: unknown[]) =>
    askedOffMachine(name) ? Promise.reject(unknownName(name)) : Reflect.apply(realLookup, resolver, [name, ...rest])) as typeof realLookup;
  const promises = { ...resolver, lookup };
  const realCallback = dns.lookup;
  const callbackLookup = ((name: string, ...rest: unknown[]) => {
    const done = rest.at(-1);
    if (!askedOffMachine(name) || typeof done !== 'function') return Reflect.apply(realCallback, dns, [name, ...rest]);
    process.nextTick(() => { done(unknownName(name)); });
    return undefined;
  }) as typeof realCallback;
  void mock.module('node:dns/promises', () => ({ ...promises, default: promises }));
  const callbacks = { ...dns, lookup: callbackLookup, promises };
  void mock.module('node:dns', () => ({ ...callbacks, default: callbacks }));
}

export function fenceNetwork(): void {
  fenceNames();
  fenceFetch();
  fenceWebSocket();
  fenceBunConnect();
  fenceSockets();
  fenceRequests();
}

export const openNetwork = (): void => { open = true; };
