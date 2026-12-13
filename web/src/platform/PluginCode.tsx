import type { ComponentType } from 'react';
import { CodeBlock } from '@astryxdesign/core/CodeBlock';
import { PluginSlot, useSlot } from './slots';

export const renderSlot = (language: string) => `render:${language}`;
interface CodeProps { code: string; language?: string }
const PlainCode = ({ code, language = 'plaintext' }: CodeProps) => <div className="plugin-code"><CodeBlock code={code} language={language} isCollapsible /></div>;

export function pluginCode(Fallback: ComponentType<CodeProps> = PlainCode) {
  return function PluginCode({ code, language }: CodeProps) {
    const claimed = useSlot(renderSlot(language ?? '')).length > 0;
    if (claimed && language) return <div className="plugin-render"><PluginSlot name={renderSlot(language)} props={{ code, language }} /></div>;
    return <Fallback code={code} {...(language ? { language } : {})} />;
  };
}
