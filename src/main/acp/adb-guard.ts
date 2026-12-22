/** The pure adb/fastboot/scrcpy guard classifier, shared with the UI's permission copy. */
export {
  classifyAdbGuard,
  extractToolCommand,
  extractToolDetail,
  mergeAdbGuardResults,
  type AdbGuardResult,
  type AdbGuardTool,
} from "../../shared/acp.js";
