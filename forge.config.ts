import type { ForgeConfig } from "@electron-forge/shared-types";
import { MakerSquirrel } from "@electron-forge/maker-squirrel";
import { MakerZIP } from "@electron-forge/maker-zip";

const config: ForgeConfig = {
  packagerConfig: {
    asar: true,
    icon: "src/tutor/view/app",
    name: "Omni Tutor",
    executableName: "OmniTutor",
    ignore: [
      /^\/(?:assets|docs|scripts|tests|\.github)(?:\/|$)/,
      /^\/src\/(?!tutor(?:\/|$)).+/,
      /^\/src\/tutor\/(?!view(?:\/|$)).+/,
      /^\/vendor\/siwc-local\/(?:src|tsconfig\.json)(?:\/|$)/,
    ],
  },
  makers: [
    new MakerSquirrel({
      name: "OmniTutor",
      setupExe: "OmniTutor-Setup.exe",
      setupIcon: "src/tutor/view/app.ico",
      noMsi: true,
    }),
    new MakerZIP({}, ["win32"]),
  ],
};

export default config;
