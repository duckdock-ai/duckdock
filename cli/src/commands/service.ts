import type { Command } from 'commander';
import { installService, placing, serverStatus, uninstallService } from './server.js';

export function registerService(program: Command) {
  const service = program.command('service').description('Start DuckDock when you log in: launchd on macOS, systemd on Linux, Task Scheduler on Windows');
  placing(service.command('install').description('Start DuckDock at every login, and now'))
    .option('--force', 'Replace an installed service; also: listen beyond this machine when DuckDock is not open to people').option('--json', 'Print JSON')
    .action(installService);
  service.command('uninstall').description('Stop DuckDock and no longer start it at login; the data stays').option('--json', 'Print JSON').action(uninstallService);
  service.command('status').description('Whether DuckDock starts at login, and whether it runs').option('--json', 'Print JSON').option('--no-probe', 'Do not ask the server')
    .action(serverStatus);
}
