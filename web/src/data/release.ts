import { repoUrl } from '@/lib/shared';

/** The version offered on the download page. Change it after the files of a new release are on GitHub. */
export const version = '0.1.0-alpha.6';

const file = (name: string) => `${repoUrl}/releases/download/v${version}/${name}`;

export const releasePage = `${repoUrl}/releases/tag/v${version}`;

export const windowsFiles = [
  { label: 'Installer', size: '135 MB', href: file(`Ghosthands-${version}-win-x64.exe`) },
  { label: 'Portable zip', size: '172 MB', href: file(`Ghosthands-${version}-win-x64.zip`) },
];

export const linuxFiles = [
  { label: 'AppImage', size: '152 MB', href: file(`Ghosthands-${version}-linux-x86_64.AppImage`) },
  { label: 'deb', size: '121 MB', href: file(`Ghosthands-${version}-linux-amd64.deb`) },
  { label: 'rpm', size: '107 MB', href: file(`Ghosthands-${version}-linux-x86_64.rpm`) },
];

export const checksums = {
  windows: file('SHA256SUMS-windows.txt'),
  linux: file('SHA256SUMS-linux.txt'),
};
