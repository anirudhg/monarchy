import { execSync } from 'node:child_process';

export interface BuildInfo {
  version: string;
  commit: string;
  message: string;
  builtAt: string;
}

function git(command: string, fallback: string): string {
  try {
    return execSync(`git ${command}`, { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return fallback;
  }
}

export function readBuildInfo(packageVersion: string): BuildInfo {
  return {
    version: packageVersion,
    commit: (process.env['GITHUB_SHA'] ?? git('rev-parse HEAD', 'dev')).slice(0, 7),
    message: git('log -1 --format=%s', 'local build'),
    builtAt: new Date().toISOString(),
  };
}
