import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LANGUAGE_SERVERS, installed } from '../models/lspReader.js';
import { MIN_JAVA, modelTool } from '../models/tool.js';
import { m } from '../platform/i18n.js';
import { runProgram } from '../platform/shell.js';
import { SETUP_STATE, type SetupStep } from './setup.shared.js';

const VERSION_TIMEOUT_MS = 10_000;
const VERSION_TAIL = 400;
type System = 'darwin' | 'linux' | 'win32';
const SYSTEMS: readonly string[] = ['darwin', 'linux', 'win32'];
const system = (): System => (SYSTEMS.includes(process.platform) ? (process.platform as System) : 'linux');

const INSTALL: Record<'git' | 'java' | 'browser' | 'ollama', Record<System, string>> = {
  git: { darwin: 'xcode-select --install', linux: 'sudo apt install git', win32: 'winget install Git.Git' },
  java: { darwin: 'brew install openjdk', linux: 'sudo apt install default-jre', win32: 'winget install EclipseAdoptium.Temurin.21.JRE' },
  browser: { darwin: 'brew install --cask google-chrome', linux: 'sudo apt install google-chrome-stable', win32: 'winget install Google.Chrome' },
  ollama: { darwin: 'brew install ollama', linux: 'curl -fsSL https://ollama.com/install.sh | sh', win32: 'winget install Ollama.Ollama' },
};
export const installCommand = (what: keyof typeof INSTALL): string => INSTALL[what][system()];
const SERVER_INSTALL: Record<string, string> = {
  'rust-analyzer': 'rustup component add rust-analyzer', gopls: 'go install golang.org/x/tools/gopls@latest', 'pyright-langserver': 'npm install -g pyright',
  clangd: 'brew install llvm', 'sourcekit-lsp': 'xcode-select --install', jdtls: 'brew install jdtls', 'kotlin-language-server': 'brew install kotlin-language-server',
  'csharp-ls': 'dotnet tool install --global csharp-ls', 'ruby-lsp': 'gem install ruby-lsp', intelephense: 'npm install -g intelephense',
};
const BROWSER_PLACES: Record<System, string[]> = {
  darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', join(process.env.HOME ?? '', 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome')],
  linux: ['/opt/google/chrome/chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'],
  win32: [join(process.env.PROGRAMFILES ?? '', 'Google/Chrome/Application/chrome.exe'), join(process.env['PROGRAMFILES(X86)'] ?? '', 'Google/Chrome/Application/chrome.exe'), join(process.env.LOCALAPPDATA ?? '', 'Google/Chrome/Application/chrome.exe')],
};

async function gitStep(): Promise<SetupStep> {
  const words = m().setup;
  const told = await runProgram('git', ['--version'], { cwd: tmpdir(), timeoutMs: VERSION_TIMEOUT_MS, tail: VERSION_TAIL });
  const base = { id: 'git' as const, required: true, title: words.git, checkable: false };
  return told.ok ? { ...base, state: SETUP_STATE.done, value: told.output.replace(/^git version\s*/i, ''), hint: '' }
    : { ...base, state: SETUP_STATE.todo, value: words.notFound, hint: words.gitHint(INSTALL.git[system()]) };
}

async function modelsStep(): Promise<SetupStep> {
  const words = m().setup;
  const tool = await modelTool();
  const base = { id: 'models' as const, required: false, title: words.models, checkable: false };
  const plain = { ...base, benefit: words.modelsBenefit };
  if (tool.ready || !tool.lacks.some((lack) => lack !== 'checker')) return { ...plain, state: SETUP_STATE.done, value: words.ready(words.javaFound(tool.javaVersion ?? MIN_JAVA)), hint: '', fix: null };
  return { ...plain, state: SETUP_STATE.optional, value: tool.javaVersion ? words.javaOld(tool.javaVersion) : words.notFound, hint: '', fix: { kind: 'command', command: INSTALL.java[system()], label: words.installJava(MIN_JAVA) } };
}

function browserStep(): SetupStep {
  const words = m().setup;
  const found = BROWSER_PLACES[system()].find((place) => existsSync(place));
  const base = { id: 'browser' as const, required: false, title: words.browser, checkable: false };
  const plain = { ...base, benefit: words.browserBenefit };
  return found ? { ...plain, state: SETUP_STATE.done, value: words.ready('Chrome'), hint: '', fix: null }
    : { ...plain, state: SETUP_STATE.optional, value: words.notFound, hint: '', fix: { kind: 'command', command: INSTALL.browser[system()], label: words.installChrome } };
}

function languagesStep(): SetupStep {
  const words = m().setup;
  const found = LANGUAGE_SERVERS.filter((server) => installed(server.command)).map((server) => server.language);
  const items = LANGUAGE_SERVERS.map((server) => ({ name: server.language, ready: installed(server.command), command: SERVER_INSTALL[server.command] ?? '' }));
  return { id: 'languages', required: false, title: words.languages, checkable: false, state: SETUP_STATE.done, value: words.languagesFound(found.join(', ')), hint: '', benefit: words.languagesBenefit, fix: null, items };
}

export const machineSteps = async (): Promise<SetupStep[]> => [...(await Promise.all([gitStep(), modelsStep()])), browserStep(), languagesStep()];
