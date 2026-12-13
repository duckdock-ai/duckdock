import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Selector } from '@astryxdesign/core/Selector';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Switch } from '@astryxdesign/core/Switch';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { PLUGIN_SDK_VERSION } from '../../../server/src/plugins/ui.shared';
import { api, onTaskEvent } from '../platform/api';
import { useT } from '../platform/i18n';
import { useDark } from '../platform/theme';
import { showTask, showView } from '../platform/route';
import { pluginRegistry, type PluginRegistry } from './registry';

const commandOutput = async (name: string, input: Record<string, unknown> = {}): Promise<unknown> => (await api<{ output: unknown }>(`/commands/${name}`, 'POST', input)).output;

export function pluginSdk(notify: (message: string) => void) {
  return {
    sdkVersion: PLUGIN_SDK_VERSION,
    React,
    hooks: { useState, useEffect, useCallback, useMemo, useRef, useContext, createContext, useLanguage: () => useT().lang, useDark },
    api,
    command: commandOutput,
    onTaskEvent,
    components: { Badge, Button, Dialog, DialogHeader, DropdownMenu, Selector, StatusDot, Switch, Tab, TabList, Text, TextArea, TextInput },
    notify,
    navigate: { view: showView, task: showTask },
  };
}
export type PluginSdk = ReturnType<typeof pluginSdk>;

declare global {
  interface Window { __DUCKDOCK_PLUGINS__?: PluginRegistry; __DUCKDOCK_PLUGIN_SDK__?: PluginSdk }
}

export function exposePluginSdk(notify: (message: string) => void): void {
  window.__DUCKDOCK_PLUGIN_SDK__ = pluginSdk(notify);
  window.__DUCKDOCK_PLUGINS__ = pluginRegistry;
}
