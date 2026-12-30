/** React Native's URL types omit methods the runtime already provides. */
type CompatUrl = URL & {
  hostname: string;
  pathname: string;
  search: string;
};

type CompatSearchParams = URLSearchParams & {
  set: (key: string, value: string) => void;
  get: (key: string) => string | null;
};

export const parseUrl = (raw: string): CompatUrl => new URL(raw) as CompatUrl;

export const makeSearchParams = (
  init?: string[][] | Record<string, string> | string | URLSearchParams,
): CompatSearchParams => new URLSearchParams(init) as CompatSearchParams;
