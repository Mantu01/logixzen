export const SUPPORTED_ADDON_API = 1 as const;

export const ADDON_ARCHIVE_EXTENSION = ".lzxaddon";

export const TRUSTED_ADDON_PUBLIC_KEYS: readonly string[] = [
  [
    "-----BEGIN PUBLIC KEY-----",
    "MCowBQYDK2VwAyEA0A8JiB1NQe6IB6vFqcYGaTiQw95dG5oQviOB6/V/c8Q=",
    "-----END PUBLIC KEY-----",
  ].join("\n"),
];
