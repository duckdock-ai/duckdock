const STABLE_RELEASE = /^v\d+\.\d+\.\d+$/;

export const stableReleases = (listed: string): string[] => listed.split('\n').map((line) => line.trim()).filter((tag) => STABLE_RELEASE.test(tag));
