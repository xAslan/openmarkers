import { init, track as plausibleTrack } from "@plausible-analytics/tracker";

// Telemetry is disabled for private self-hosting, including production builds.
const isProd =
  import.meta.env.PROD &&
  import.meta.env.VITE_AUTH_MODE === "hosted" &&
  import.meta.env.VITE_ENABLE_TELEMETRY === "true";

if (isProd) {
  init({
    domain: "openmarkers.app",
    endpoint: "https://analytics.nezdemkovski.cloud/api/event",
    autoCapturePageviews: true,
  });
}

export const Event = {
  SignedUp: "Signed Up",
  SignedIn: "Signed In",
  SignedOut: "Signed Out",
  AccountDeleted: "Account Deleted",
  ProfileCreated: "Profile Created",
  ProfileDeleted: "Profile Deleted",
  ProfileMadePublic: "Profile Made Public",
  DataImported: "Data Imported",
  DataExported: "Data Exported",
  LabVisitAdded: "Lab Visit Added",
  DemoStarted: "Demo Started",
  AiPromptCopied: "AI Prompt Copied",
  LabReportExtracted: "Lab Report Extracted",
  LabReportImported: "Lab Report Imported",
  UnitSystemChanged: "Unit System Changed",
  ComparisonViewed: "Comparison Viewed",
  ThemeToggled: "Theme Toggled",
  LanguageChanged: "Language Changed",
} as const;

type Props = Record<string, string | number | boolean>;

export function track(
  event: (typeof Event)[keyof typeof Event],
  props?: Props,
) {
  if (!isProd) return;
  plausibleTrack(event, {
    props: props
      ? Object.fromEntries(
          Object.entries(props).map(([key, value]) => [key, String(value)]),
        )
      : undefined,
  });
}
