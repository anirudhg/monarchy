interface BuildInfo {
  version: string;
  commit: string;
  message: string;
  builtAt: string;
}

declare const __BUILD_INFO__: BuildInfo;
