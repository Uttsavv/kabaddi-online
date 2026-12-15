import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const SOFTWARE_GL = ['--mute-audio', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

export function launch() {
  const executablePath = process.env.CHROME_PATH || undefined;
  return chromium.launch({ executablePath, channel: executablePath ? undefined : process.env.CHROME_CHANNEL || 'chrome', args: SOFTWARE_GL });
}

export const fileUrl = (from, rel) => pathToFileURL(path.resolve(path.dirname(new URL(from).pathname), rel)).href;
